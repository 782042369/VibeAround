// Prevents additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod agent_detection;
mod bundled_skills;
mod codex_cdp_i18n;
mod codex_extras;
mod codex_global_state;
mod codex_tools;
mod desktop_detection;
mod onboarding;
mod relay;
mod startkit;
mod tray;

use tauri::{AppHandle, Manager, Runtime};

use startkit::StartkitRunState;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AppInfo {
    version: &'static str,
    os: &'static str,
    arch: &'static str,
}

/// Whether the app is currently in onboarding mode.
pub struct OnboardingActive(pub std::sync::atomic::AtomicBool);

#[tauri::command]
fn get_app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
    }
}

#[tauri::command]
async fn rescan_agent_entries() -> Result<agent_detection::AgentDetectionFile, String> {
    let catalog = agent_detection::source_catalog().map_err(|error| error.to_string())?;
    agent_detection::scan_agents(&catalog)
        .await
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn rescan_desktop_app_entries() -> Result<desktop_detection::DesktopAppDetectionFile, String>
{
    Ok(desktop_detection::scan_desktop_apps().await)
}

#[tauri::command]
fn get_desktop_app_entries() -> Option<desktop_detection::DesktopAppDetectionFile> {
    None
}

/// Open a trusted HTTP URL in the user's default external browser.
#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    // Minimal guard: only allow http/https schemes. Prevents a rogue
    // caller from asking us to execute `file://` or `javascript:` URIs.
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err(format!("refused to open non-http URL: {url}"));
    }
    open::that(&url)
        .map(|_| ())
        .map_err(|e| format!("failed to open url: {e}"))
}

#[tauri::command]
fn set_ui_locale<R: Runtime>(app: AppHandle<R>, locale: String) -> Result<(), String> {
    tray::set_ui_locale(&app, &locale)
}

fn main() {
    common::logging::init();

    let onboarding_needed = false;

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tracing::info!(
                "[VibeWbz] ⚠️  Another instance tried to start, focusing existing window"
            );
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .manage(OnboardingActive(std::sync::atomic::AtomicBool::new(
            onboarding_needed,
        )))
        .manage(StartkitRunState::default())
        .manage(relay::Pending2faState::default())
        .manage(codex_tools::CodexInstallState::default())
        .invoke_handler(tauri::generate_handler![
            get_app_info,
            rescan_agent_entries,
            rescan_desktop_app_entries,
            get_desktop_app_entries,
            open_external_url,
            set_ui_locale,
            onboarding::get_settings,
            onboarding::finish_onboarding,
            onboarding::list_agents,
            onboarding::scan_agent_install_status,
            onboarding::check_agent_updates,
            startkit::startkit_manifest,
            startkit::startkit_plan,
            startkit::startkit_scan,
            startkit::start_startkit_install,
            startkit::cancel_startkit_install,
            relay::relay_get_status,
            relay::relay_send_verification_code,
            relay::relay_login,
            relay::relay_verify_2fa,
            relay::relay_login_with_token,
            relay::relay_register,
            relay::relay_get_session,
            relay::relay_logout,
            relay::relay_list_tokens,
            relay::relay_create_token,
            relay::relay_reveal_token_key,
            relay::relay_get_topup_info,
            relay::relay_calc_topup_amount,
            relay::relay_start_online_pay,
            relay::relay_redeem_code,
            relay::relay_check_routes,
            codex_tools::codex_get_overview,
            codex_tools::codex_get_install_status,
            codex_tools::codex_check_desktop_update,
            codex_tools::codex_download_and_install_desktop,
            codex_tools::codex_uninstall_desktop,
            codex_tools::codex_launch_desktop,
            codex_tools::codex_stop_desktop,
            codex_tools::codex_get_quick_launch_settings,
            codex_tools::codex_save_quick_launch_settings,
            codex_tools::codex_quick_launch_desktop,
            codex_tools::codex_apply_relay_config,
            codex_tools::codex_one_click_setup,
            codex_tools::codex_set_localization,
            codex_tools::codex_scan_sessions,
            codex_tools::codex_recover_sessions,
            codex_tools::codex_open_config_dir,
            codex_tools::codex_export_diagnostics,
            codex_extras::codex_scan_storage,
            codex_extras::codex_clean_storage,
            codex_extras::codex_fetch_relay_models,
            codex_extras::codex_save_model_preferences,
            codex_extras::codex_run_config_doctor,
            codex_extras::codex_fix_config_issues,
            codex_extras::codex_one_click_optimize,
            codex_extras::codex_smart_launch_desktop,
            codex_extras::codex_list_mcp_and_skills,
            codex_extras::codex_toggle_mcp_server,
            codex_extras::codex_upsert_mcp_server,
            codex_extras::codex_delete_mcp_server,
            codex_extras::codex_toggle_skill,
            codex_extras::codex_open_skill_dir,
            codex_extras::codex_delete_skill,
        ])
        .setup(move |app| {
                tray::setup(app)?;

                match bundled_skills::ensure_bundled_skills_installed() {
                    Ok(report) => {
                        if report.skills_installed > 0 || report.skills_upgraded > 0 {
                            tracing::info!(
                                installed = report.skills_installed,
                                upgraded = report.skills_upgraded,
                                "[skills] bundled Codex skills synced"
                            );
                        }
                    }
                    Err(err) => {
                        tracing::warn!("[skills] failed to install bundled Codex skills: {err}");
                    }
                }

                if bundled_skills::any_bundled_skill_missing_key() {
                    let hydrated = match bundled_skills::hydrate_bundled_skills_from_codex_config() {
                        Ok(done) => done,
                        Err(err) => {
                            tracing::warn!(
                                "[skills] failed to hydrate bundled skills from config.toml: {err}"
                            );
                            false
                        }
                    };
                    if !hydrated && relay::has_stored_session() {
                        tauri::async_runtime::spawn(async move {
                            if let Err(err) = relay::provision_default_key_for_bundled_skills().await
                            {
                                tracing::warn!(
                                    "[skills] background key provisioning skipped: {err}"
                                );
                            }
                        });
                    }
                }

                // Show the window immediately; this build is a local setup UI.
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.show();
                    let _ = w.set_focus();
                }

                Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("error while building VibeWbz")
        .run(|_app, event| {
            // On app exit — whether via Cmd-Q, dock quit, window close, or
            // tray Quit — synchronously SIGKILL every registered child
            // process. This is the last line of defense against orphaned
            // plugin/agent processes; the graceful stop paths in
            // RunningDaemon::stop also run but may be skipped entirely on
            // abrupt exit (e.g. signal-driven shutdown before the async
            // runtime has been able to drain its tasks).
            if let tauri::RunEvent::Exit = event {
                common::process::registry::ChildRegistry::global().kill_all();
                common::previews::shutdown_kill_all_ports();
            }
        });
}
