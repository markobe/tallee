//! Tallee's app shell: links the engine and exposes it to the webview as the
//! Tauri commands in spec/spec.md, "Engine API" -> "Tauri commands (app shell)".

mod engine;
mod storage;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Paste reads the clipboard through this plugin (spec: "Results column").
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            let storage = storage::Storage::new(dir);
            app.manage(engine::RatesState::load(&storage));
            app.manage(storage);
            engine::refresh_if_stale(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            engine::evaluate_sheet,
            engine::engine_info,
            engine::rates_status,
            engine::refresh_rates,
            storage::storage_read,
            storage::storage_write,
            storage::storage_delete,
            storage::storage_list,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tallee");
}
