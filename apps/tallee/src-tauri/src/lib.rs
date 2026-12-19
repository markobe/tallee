//! Tallee's app shell: links the engine and exposes it to the webview as the
//! Tauri commands in spec/spec.md, "Engine API" -> "Tauri commands (app shell)".

mod engine;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            engine::evaluate_sheet,
            engine::engine_info,
            engine::rates_status,
            engine::refresh_rates,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Tallee");
}
