//! On-device storage for the side panel (spec/spec.md, "Storage on the device"
//! and the storage commands under "Tauri commands (app shell)"). The webview
//! keeps the sheet and history logic and uses these commands as a disk.

use std::io::{ErrorKind, Write};
#[cfg(test)]
use std::path::Path;
use std::path::PathBuf;
use std::time::UNIX_EPOCH;

use serde::Serialize;

/// A file directly inside a listed folder.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub name: String,
    /// Unix milliseconds.
    pub modified: i64,
}

/// Files under one root folder (the app's data folder).
#[derive(Debug, Clone)]
pub struct Storage {
    root: PathBuf,
}

impl Storage {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    pub fn read(&self, name: &str) -> Result<Option<String>, String> {
        let path = self.path(name)?;
        match std::fs::read_to_string(&path) {
            Ok(text) => Ok(Some(text)),
            Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
            Err(e) => Err(format!("read {name}: {e}")),
        }
    }

    /// Writes to a temporary file next to the target, then renames it over the
    /// target, so a crash never leaves a half-written file.
    pub fn write(&self, name: &str, data: &str) -> Result<(), String> {
        let path = self.path(name)?;
        let dir = path.parent().expect("a checked name has a parent");
        std::fs::create_dir_all(dir).map_err(|e| format!("write {name}: {e}"))?;
        let file_name = path.file_name().expect("a checked name has a file name");
        let tmp = dir.join(format!(".{}.tmp", file_name.to_string_lossy()));
        let result = (|| {
            let mut file = std::fs::File::create(&tmp)?;
            file.write_all(data.as_bytes())?;
            file.sync_all()?;
            drop(file);
            std::fs::rename(&tmp, &path)
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(&tmp);
        }
        result.map_err(|e| format!("write {name}: {e}"))
    }

    pub fn delete(&self, name: &str) -> Result<(), String> {
        let path = self.path(name)?;
        match std::fs::remove_file(&path) {
            Err(e) if e.kind() != ErrorKind::NotFound => Err(format!("delete {name}: {e}")),
            _ => Ok(()),
        }
    }

    /// Plain files directly in `dir`, skipping hidden and temporary ones.
    pub fn list(&self, dir: &str) -> Result<Vec<FileInfo>, String> {
        if !valid_part(dir) {
            return Err(format!("bad folder name {dir:?}"));
        }
        let entries = match std::fs::read_dir(self.root.join(dir)) {
            Ok(entries) => entries,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(format!("list {dir}: {e}")),
        };
        let mut files = Vec::new();
        for entry in entries {
            let entry = entry.map_err(|e| format!("list {dir}: {e}"))?;
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            let Ok(meta) = entry.metadata() else { continue };
            if !meta.is_file() || !valid_part(&name) {
                continue;
            }
            let modified = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            files.push(FileInfo { name, modified });
        }
        Ok(files)
    }

    fn path(&self, name: &str) -> Result<PathBuf, String> {
        let parts: Vec<&str> = name.split('/').collect();
        if parts.len() > 2 || !parts.iter().all(|p| valid_part(p)) {
            return Err(format!("bad file name {name:?}"));
        }
        Ok(parts.iter().fold(self.root.clone(), |p, part| p.join(part)))
    }

    #[cfg(test)]
    fn root(&self) -> &Path {
        &self.root
    }
}

/// One part of a name: letters, digits, '-', '_' and '.', not starting with '.'.
fn valid_part(part: &str) -> bool {
    !part.is_empty()
        && !part.starts_with('.')
        && part
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
}

#[tauri::command]
pub fn storage_read(
    storage: tauri::State<'_, Storage>,
    name: String,
) -> Result<Option<String>, String> {
    storage.read(&name)
}

#[tauri::command]
pub fn storage_write(
    storage: tauri::State<'_, Storage>,
    name: String,
    data: String,
) -> Result<(), String> {
    storage.write(&name, &data)
}

#[tauri::command]
pub fn storage_delete(storage: tauri::State<'_, Storage>, name: String) -> Result<(), String> {
    storage.delete(&name)
}

#[tauri::command]
pub fn storage_list(
    storage: tauri::State<'_, Storage>,
    dir: String,
) -> Result<Vec<FileInfo>, String> {
    storage.list(&dir)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    fn temp_storage() -> Storage {
        static N: AtomicU32 = AtomicU32::new(0);
        let dir = std::env::temp_dir().join(format!(
            "tallee-storage-test-{}-{}",
            std::process::id(),
            N.fetch_add(1, Ordering::SeqCst)
        ));
        let _ = std::fs::remove_dir_all(&dir);
        Storage::new(dir)
    }

    #[test]
    fn reads_none_for_missing_and_back_what_was_written() {
        let s = temp_storage();
        assert_eq!(s.read("history.json").unwrap(), None);
        s.write("history.json", "[]").unwrap();
        s.write("history.json", "[1]").unwrap();
        assert_eq!(s.read("history.json").unwrap().as_deref(), Some("[1]"));
    }

    #[test]
    fn creates_folders_and_leaves_no_temporary_files() {
        let s = temp_storage();
        s.write("sheets/a.numi", "1 + 1\n€ ✓").unwrap();
        assert_eq!(
            s.read("sheets/a.numi").unwrap().as_deref(),
            Some("1 + 1\n€ ✓")
        );
        let names: Vec<_> = std::fs::read_dir(s.root().join("sheets"))
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        assert_eq!(names, vec!["a.numi".to_string()]);
    }

    #[test]
    fn deletes_and_missing_is_fine() {
        let s = temp_storage();
        s.write("sheets/a.numi", "x").unwrap();
        s.delete("sheets/a.numi").unwrap();
        s.delete("sheets/a.numi").unwrap();
        assert_eq!(s.read("sheets/a.numi").unwrap(), None);
    }

    #[test]
    fn lists_files_directly_in_a_folder() {
        let s = temp_storage();
        assert_eq!(s.list("sheets").unwrap(), vec![]);
        s.write("sheets/a.numi", "1").unwrap();
        s.write("sheets/b.numi", "2").unwrap();
        s.write("history.json", "[]").unwrap();
        let mut list = s.list("sheets").unwrap();
        list.sort_by(|x, y| x.name.cmp(&y.name));
        let names: Vec<_> = list.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, ["a.numi", "b.numi"]);
        assert!(list.iter().all(|f| f.modified > 1_700_000_000_000));
    }

    #[test]
    fn rejects_names_that_could_leave_the_folder() {
        let s = temp_storage();
        for bad in [
            "../x",
            "a/../b",
            "/etc/passwd",
            ".hidden",
            "a/b/c",
            "",
            "a\\b",
            "sheets/",
            "C:x",
            "sheets/.tmp",
        ] {
            assert!(s.write(bad, "x").is_err(), "write {bad:?}");
            assert!(s.read(bad).is_err(), "read {bad:?}");
            assert!(s.delete(bad).is_err(), "delete {bad:?}");
        }
        for bad in ["..", "a/b", "", ".x"] {
            assert!(s.list(bad).is_err(), "list {bad:?}");
        }
    }
}
