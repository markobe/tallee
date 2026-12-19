//! On-device storage for the side panel (spec/spec.md, "Storage on the device"
//! and the storage commands under "Tauri commands (app shell)"). The webview
//! keeps the sheet and history logic and uses these commands as a disk.

use std::path::{Path, PathBuf};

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

    pub fn read(&self, _name: &str) -> Result<Option<String>, String> {
        todo!()
    }

    pub fn write(&self, _name: &str, _data: &str) -> Result<(), String> {
        todo!()
    }

    pub fn delete(&self, _name: &str) -> Result<(), String> {
        todo!()
    }

    pub fn list(&self, _dir: &str) -> Result<Vec<FileInfo>, String> {
        todo!()
    }

    pub fn root(&self) -> &Path {
        &self.root
    }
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
