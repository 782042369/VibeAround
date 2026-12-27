//! HTTP/WebSocket API response shapes for the dashboard.
//!
//! This module owns the **wire contract** between the server and its
//! frontends (web dashboard, Tauri desktop-ui, plus any future TUI / CLI
//! / third-party consumer). Types here exist only to be serialized.
//!
//! # Where the data comes from
//!
//! Structs in this module are populated by reading `common` core state
//! (via `config::ensure_loaded()` and `resources::...`). The core does
//! not know about HTTP; it exposes domain data and this module maps it
//! to wire shapes. Consumers that aren't HTTP (TUI, CLI) should write
//! their own mapping alongside core, not reuse these types.
//!
//! # Consumers
//!
//! The canonical TS validator/types live in
//! `src/shared/client-ts/src/schemas.ts` (zod). Keep the wire shapes
//! documented on each struct below so Python/Swift/curl consumers can
//! derive their own schemas without reading the zod file.

use serde::Serialize;

use common::previews::PreviewSnapshot;
use common::pty::{PtyRunState, PtyTool};
use common::routing::RouteKey;

/// Per-agent display info returned under `AgentsConfig.agents`.
///
/// # Wire format (JSON)
/// ```json
/// { "id": "claude", "name": "Claude Code", "description": "Claude Code CLI" }
/// ```
///
/// - `id`: an agent ID from `resources/agents.json` (e.g. `"claude"`,
///   `"codex"`, `"pi"`, `"gemini"`, `"qwen-code"`).
/// - `name` / `description`: copied from that file's `display_name` and
///   `description` fields.
#[derive(Debug, Clone, Serialize)]
pub struct AgentInfo {
    pub id: String,
    pub name: String,
    pub description: String,
}

/// `GET /api/agents` response envelope.
///
/// # Wire format (JSON)
/// ```json
/// {
///   "agents": [
///     { "id": "claude", "name": "Claude Code", "description": "..." },
///     { "id": "gemini", "name": "Gemini CLI",  "description": "..." }
///   ],
///   "default_agent": "claude"
/// }
/// ```
///
/// - `agents`: the enabled subset from settings.json (not all agents in
///   `agents.json`), ordered as configured.
/// - `default_agent`: raw string from settings.json. The server does not
///   cross-validate against `agents` — consumers should treat an
///   unrecognized value as "no default".
#[derive(Debug, Clone, Serialize)]
pub struct AgentsConfig {
    pub agents: Vec<AgentInfo>,
    pub default_agent: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileLaunchTarget {
    pub id: String,
    pub label: String,
    pub api_type: String,
    pub bridge_target_api_type: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProfileLaunchOption {
    pub id: String,
    pub label: String,
    pub provider: String,
    pub launch_targets: Vec<ProfileLaunchTarget>,
}

impl AgentInfo {
    /// Build an `AgentInfo` for each of the given agent IDs by looking up
    /// the corresponding entry in `agents.json`. IDs with no matching
    /// entry are silently dropped.
    pub fn for_ids(ids: &[String]) -> Vec<Self> {
        ids.iter()
            .filter_map(|id| {
                let def = common::resources::agent_by_id(id)?;
                Some(Self {
                    id: id.clone(),
                    name: def.display_name.clone(),
                    description: def.description.clone(),
                })
            })
            .collect()
    }
}

// ---------------------------------------------------------------------------
// Per-domain runtime shapes. Each is returned by a dedicated
// `/api/<domain>` handler reading directly from the relevant kernel
// manager — no unified snapshot envelope, no aggregate facade.
// ---------------------------------------------------------------------------

/// One channel plugin, as returned by `GET /api/channels`.
///
/// Sources: `common::channels::monitor::ChannelMonitor::list()`
///
/// # Wire format (JSON)
/// ```json
/// {
///   "kind": "telegram",
///   "version": "0.1.0",
///   "status": "running",
///   "reason": null
/// }
/// ```
///
/// `status` is one of: `"not_started" | "spawning" | "running" | "crashed" | "stopped"`.
/// `reason` carries a short explanation for crashed/stopped states.
#[derive(Debug, Clone, Serialize)]
pub struct ChannelRuntime {
    pub kind: String,
    pub version: Option<String>,
    pub status: &'static str,
    pub reason: Option<String>,
}

/// One tunnel, as returned by `GET /api/tunnels`.
///
/// Sources: `common::tunnels::TunnelManager::list()`.
///
/// # Wire format (JSON)
/// ```json
/// {
///   "provider": "localtunnel",
///   "url": "https://quiet-pig-42.loca.lt",
///   "status": { "state": "running" },
///   "uptime_secs": 120
/// }
/// ```
#[derive(Debug, Clone, Serialize)]
pub struct TunnelRuntime {
    pub provider: &'static str,
    pub url: Option<String>,
    pub status: common::tunnels::TunnelStatus,
    pub uptime_secs: u64,
}

/// One PTY session, as returned by `GET /api/sessions`.
#[derive(Debug, Clone, Serialize)]
pub struct SessionListItem {
    pub session_id: String,
    pub tool: PtyTool,
    pub status: PtyRunState,
    pub created_at: u64,
    pub project_path: Option<String>,
    pub profile_id: Option<String>,
    pub profile_label: Option<String>,
    pub launch_target: Option<String>,
    pub tmux_session: Option<String>,
}

/// `POST /api/sessions` response.
#[derive(Debug, Clone, Serialize)]
pub struct CreateSessionResponse {
    pub session_id: String,
    pub tool: PtyTool,
    pub created_at: u64,
    pub project_path: Option<String>,
    pub profile_id: Option<String>,
    pub profile_label: Option<String>,
    pub launch_target: Option<String>,
}

/// One resumable coding-agent session discovered from a CLI-owned session store.
#[derive(Debug, Clone, Serialize)]
pub struct LaunchSessionInfo {
    pub agent_id: String,
    pub session_id: String,
    pub title: String,
    pub workspace: String,
    pub updated_at: u64,
    pub short_id: String,
    pub archived: bool,
    pub active: bool,
}

/// `GET /api/tmux/sessions` response.
#[derive(Debug, Clone, Serialize)]
pub struct TmuxSessionsResponse {
    pub available: bool,
    pub sessions: Vec<String>,
}

/// One workspace entry, as returned by `GET /api/workspaces`.
#[derive(Debug, Clone, Serialize)]
pub struct WorkspaceItem {
    pub path: String,
    pub is_default: bool,
    pub is_builtin: bool,
}

/// `GET /api/workspaces` response.
///
/// `default_workspace` is retained for wire compatibility; it always points
/// to the built-in workspace root.
#[derive(Debug, Clone, Serialize)]
pub struct WorkspacesResponse {
    pub workspaces: Vec<WorkspaceItem>,
    pub default_workspace: String,
}

/// One file uploaded from the web chat composer and staged for the next prompt.
#[derive(Debug, Clone, Serialize)]
pub struct ChatUploadResponse {
    pub id: String,
    pub name: String,
    pub mime_type: String,
    pub size: u64,
    pub uri: String,
}

/// `POST /api/workspaces/create` response.
#[derive(Debug, Clone, Serialize)]
pub struct CreateWorkspaceResponse {
    pub workspace: WorkspaceItem,
    pub workspaces: Vec<WorkspaceItem>,
    pub default_workspace: String,
}

/// `GET /api/previews` response.
#[derive(Debug, Clone, Serialize)]
pub struct PreviewsResponse {
    pub previews: Vec<PreviewSnapshot>,
    pub tunnel_url: Option<String>,
}

// ---------------------------------------------------------------------------
// /ws/chat wire events
// ---------------------------------------------------------------------------

/// Every frame the `/ws/chat` handler pushes to the web dashboard. Tagged
/// by `kind` so the frontend does an exhaustive `switch` instead of
/// string-sniffing a free-form JSON blob.
///
/// Lifecycle events (config / agent_ready / session_ready /
/// command_menu / permission_request / system_text / error) are
/// dashboard meta — our own addition on top of ACP. Streaming tokens /
/// tool calls / turn completion all arrive as raw ACP
/// `SessionNotification` payloads under the `acp_notification` kind.
/// The frontend imports the matching TS types from
/// `@agentclientprotocol/sdk`, so there is no hand-written schema on
/// top of ACP.
///
/// # Wire format (JSON — examples)
/// ```json
/// { "kind": "config", "channel_id": "web:abc", "agents": [...], "default_agent": "claude" }
/// { "kind": "agent_ready", "agent": "Claude Code", "version": "1.0" }
/// { "kind": "session_ready", "session_id": "01HX..." }
/// { "kind": "session_mode", "session_mode": { "source": "config_option" } }
/// { "kind": "system_text", "text": "Session paired." }
/// { "kind": "acp_notification", "payload": { /* acp::SessionNotification */ } }
/// { "kind": "permission_request", "request_id": "pr-1", "request": { ... } }
/// { "kind": "multi_agent_turn", "turn": { ... }, "agents": [...] }
/// { "kind": "subagent_status", "agent": { ... } }
/// { "kind": "subagent_acp_notification", "agent": { ... }, "payload": { ... } }
/// { "kind": "command_menu", "system_commands": [...], "agent_commands": [...] }
/// { "kind": "prompt_done", "message_id": "01HX..." }
/// { "kind": "error", "error": "spawn failed: ..." }
/// ```
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ChatEvent {
    Config {
        channel_id: String,
        agents: Vec<AgentInfo>,
        default_agent: String,
    },
    AgentReady {
        agent: String,
        version: String,
    },
    SessionReady {
        session_id: String,
    },
    SessionMode {
        session_mode: serde_json::Value,
    },
    CommandMenu {
        system_commands: serde_json::Value,
        agent_commands: serde_json::Value,
    },
    PermissionRequest {
        request_id: String,
        request: serde_json::Value,
    },
    MultiAgentTurn {
        turn: common::workspace::threads::MultiAgentTurn,
        agents: Vec<common::workspace::threads::ThreadAgent>,
    },
    SubagentStatus {
        agent: common::workspace::threads::ThreadAgent,
    },
    SubagentAcpNotification {
        agent: common::workspace::threads::ThreadAgent,
        payload: serde_json::Value,
    },
    PromptDone {
        #[serde(skip_serializing_if = "Option::is_none")]
        message_id: Option<String>,
    },
    TurnStatus {
        active: bool,
    },
    SystemText {
        text: String,
    },
    /// Raw ACP payload. Consumers decode via
    /// `@agentclientprotocol/sdk`'s `SessionNotification` on the TS
    /// side, `acp::SessionNotification` on the Rust side.
    AcpNotification {
        payload: serde_json::Value,
    },
    Error {
        error: String,
    },
}

/// One agent runtime, as returned by `GET /api/agents/runtime`.
///
/// Sources: `WorkspaceThreadManager::list()` → live `ThreadRuntimeState`
/// entries. Persisted workspace threads that do not currently own a host
/// process are intentionally omitted.
///
/// # Wire format (JSON)
/// ```json
/// {
///   "route_key": "telegram:chat_42",
///   "channel_kind": "telegram",
///   "chat_id": "chat_42",
///   "cli_kind": "claude",
///   "profile": "default",
///   "session_id": "01HXYZ...",
///   "workspace": "/Users/foo/bar",
///   "busy": false,
///   "failed": null,
///   "started_at": 1713460000,
///   "agent_name": "Claude Code",
///   "agent_title": "Claude",
///   "agent_version": "1.0.0"
/// }
/// ```
#[derive(Debug, Clone, Serialize)]
pub struct AgentAttachedRoute {
    pub route_key: String,
    pub channel_kind: String,
    pub chat_id: String,
}

impl From<&RouteKey> for AgentAttachedRoute {
    fn from(route: &RouteKey) -> Self {
        Self {
            route_key: route.as_key(),
            channel_kind: route.channel_kind.clone(),
            chat_id: route.chat_id.clone(),
        }
    }
}

pub fn agent_profile_label(profile_id: Option<&str>) -> Option<String> {
    let profile = common::profiles::schema::load(profile_id?)?;
    Some(common::profiles::normalize_legacy_profile(profile).label)
}

#[derive(Debug, Clone, Serialize)]
pub struct AgentRuntime {
    pub route_key: String,
    pub channel_kind: String,
    pub chat_id: String,
    pub attached_routes: Vec<AgentAttachedRoute>,
    pub cli_kind: Option<String>,
    pub profile: Option<String>,
    pub profile_label: Option<String>,
    pub session_id: Option<String>,
    pub workspace: Option<String>,
    pub busy: bool,
    pub failed: Option<String>,
    pub started_at: u64,
    pub agent_name: Option<String>,
    pub agent_title: Option<String>,
    pub agent_version: Option<String>,
    pub multi_agent_turns: Vec<common::workspace::threads::MultiAgentTurn>,
    pub subagents: Vec<common::workspace::threads::ThreadAgent>,
}

#[cfg(test)]
mod wire_contract_tests {
    use std::path::PathBuf;
    use std::process::Command;

    use common::tunnels::TunnelStatus;
    use common::workspace::threads::{
        MultiAgentTurn, MultiAgentTurnId, MultiAgentTurnMode, ThreadAgent, ThreadAgentId,
        ThreadAgentStatus,
    };
    use serde_json::json;

    use super::*;

    fn build_wire_contract_fixture() -> serde_json::Value {
        let sample_agent = ThreadAgent {
            id: ThreadAgentId::from("00000000-0000-0000-0000-000000000001"),
            turn_id: MultiAgentTurnId::from("mat_1"),
            name: "Reviewer".to_string(),
            agent_id: "codex".to_string(),
            profile_id: Some("default".to_string()),
            session_id: Some("sess_1".to_string()),
            status: ThreadAgentStatus::Completed,
            branch: "eval/branch".to_string(),
            worktree: "/tmp/wt".to_string(),
            task: Some("Audit".to_string()),
            last_error: None,
            report: Some(json!({ "status": "completed" })),
            created_at: "2026-12-26T00:00:00Z".to_string(),
            updated_at: "2026-12-26T00:00:01Z".to_string(),
        };
        let sample_turn = MultiAgentTurn {
            id: MultiAgentTurnId::from("mat_1"),
            mode: MultiAgentTurnMode::Parallel,
            status: ThreadAgentStatus::Completed,
            agent_ids: vec![sample_agent.id.clone()],
            created_at: "2026-12-26T00:00:00Z".to_string(),
            updated_at: "2026-12-26T00:00:01Z".to_string(),
        };
        let agents_list = AgentInfo::for_ids(&["claude".to_string(), "codex".to_string()]);
        let agent_ids: Vec<&'static str> = common::resources::agent_ids();

        let chat_events = vec![
            ChatEvent::Config {
                channel_id: "web:1".to_string(),
                agents: agents_list.clone(),
                default_agent: "codex".to_string(),
            },
            ChatEvent::AgentReady {
                agent: "Codex CLI".to_string(),
                version: "1.0.0".to_string(),
            },
            ChatEvent::SessionReady {
                session_id: "sess_1".to_string(),
            },
            ChatEvent::SessionMode {
                session_mode: json!({ "source": "config_option" }),
            },
            ChatEvent::CommandMenu {
                system_commands: json!([]),
                agent_commands: json!([]),
            },
            ChatEvent::PermissionRequest {
                request_id: "pr_1".to_string(),
                request: json!({ "kind": "edit" }),
            },
            ChatEvent::MultiAgentTurn {
                turn: sample_turn.clone(),
                agents: vec![sample_agent.clone()],
            },
            ChatEvent::SubagentStatus {
                agent: sample_agent.clone(),
            },
            ChatEvent::SubagentAcpNotification {
                agent: sample_agent.clone(),
                payload: json!({ "update": {} }),
            },
            ChatEvent::PromptDone {
                message_id: Some("msg_1".to_string()),
            },
            ChatEvent::TurnStatus { active: true },
            ChatEvent::SystemText {
                text: "ok".to_string(),
            },
            ChatEvent::AcpNotification {
                payload: json!({ "update": {} }),
            },
            ChatEvent::Error {
                error: "boom".to_string(),
            },
        ];

        json!({
            "constants": {
                "va_prefix": "/va",
                "preview_share_ttl_secs": common::previews::SHARE_TTL_SECS,
                "agent_ids": agent_ids,
            },
            "agents_config": AgentsConfig {
                agents: agents_list,
                default_agent: "codex".to_string(),
            },
            "profile_launch_options": vec![ProfileLaunchOption {
                id: "prof_1".to_string(),
                label: "Default".to_string(),
                provider: "custom".to_string(),
                launch_targets: vec![ProfileLaunchTarget {
                    id: "codex".to_string(),
                    label: "Codex CLI".to_string(),
                    api_type: "openai-responses".to_string(),
                    bridge_target_api_type: None,
                }],
            }],
            "channels": vec![
                ChannelRuntime { kind: "telegram".to_string(), version: Some("0.1.0".to_string()), status: "not_started", reason: None },
                ChannelRuntime { kind: "feishu".to_string(), version: None, status: "spawning", reason: None },
                ChannelRuntime { kind: "slack".to_string(), version: Some("0.2.0".to_string()), status: "running", reason: None },
                ChannelRuntime { kind: "discord".to_string(), version: None, status: "crashed", reason: Some("oom".to_string()) },
                ChannelRuntime { kind: "wecom".to_string(), version: None, status: "stopped", reason: Some("exit".to_string()) },
            ],
            "tunnels": vec![
                TunnelRuntime { provider: "none", url: None, status: TunnelStatus::Running, uptime_secs: 1 },
                TunnelRuntime { provider: "none", url: None, status: TunnelStatus::Stopped { reason: "idle".to_string() }, uptime_secs: 2 },
                TunnelRuntime { provider: "none", url: Some("https://example.test".to_string()), status: TunnelStatus::Failed { error: "timeout".to_string() }, uptime_secs: 3 },
            ],
            "sessions": vec![
                SessionListItem {
                    session_id: "s1".to_string(),
                    tool: PtyTool::Codex,
                    status: PtyRunState::Running { tool: PtyTool::Codex },
                    created_at: 1,
                    project_path: Some("/tmp".to_string()),
                    profile_id: None,
                    profile_label: None,
                    launch_target: None,
                    tmux_session: None,
                },
                SessionListItem {
                    session_id: "s2".to_string(),
                    tool: PtyTool::Generic,
                    status: PtyRunState::Exited { tool: PtyTool::Generic, exit_code: 0 },
                    created_at: 2,
                    project_path: None,
                    profile_id: Some("p1".to_string()),
                    profile_label: Some("P1".to_string()),
                    launch_target: Some("claude".to_string()),
                    tmux_session: Some("va".to_string()),
                },
            ],
            "create_session": CreateSessionResponse {
                session_id: "s1".to_string(),
                tool: PtyTool::Claude,
                created_at: 1,
                project_path: None,
                profile_id: None,
                profile_label: None,
                launch_target: None,
            },
            "launch_sessions": vec![LaunchSessionInfo {
                agent_id: "codex".to_string(),
                session_id: "ls1".to_string(),
                title: "Session".to_string(),
                workspace: "/tmp".to_string(),
                updated_at: 1,
                short_id: "ls1".to_string(),
                archived: false,
                active: true,
            }],
            "tmux_sessions": TmuxSessionsResponse {
                available: true,
                sessions: vec!["va".to_string()],
            },
            "workspaces": WorkspacesResponse {
                workspaces: vec![WorkspaceItem {
                    path: "/tmp".to_string(),
                    is_default: true,
                    is_builtin: true,
                }],
                default_workspace: "/tmp".to_string(),
            },
            "chat_upload": ChatUploadResponse {
                id: "u1".to_string(),
                name: "file.txt".to_string(),
                mime_type: "text/plain".to_string(),
                size: 4,
                uri: "file:///tmp/file.txt".to_string(),
            },
            "previews": PreviewsResponse {
                previews: vec![PreviewSnapshot {
                    slug: "demo".to_string(),
                    id: PathBuf::from("p1"),
                    workspace: PathBuf::from("/tmp"),
                    title: "Demo".to_string(),
                    kind: "server",
                    port: Some(3000),
                    share_key: Some("k".to_string()),
                    share_expires_at_ms: Some(123456),
                    created_at_ms: 123000,
                }],
                tunnel_url: None,
            },
            "agent_runtimes": vec![AgentRuntime {
                route_key: "web:1".to_string(),
                channel_kind: "web".to_string(),
                chat_id: "1".to_string(),
                attached_routes: vec![AgentAttachedRoute {
                    route_key: "web:1".to_string(),
                    channel_kind: "web".to_string(),
                    chat_id: "1".to_string(),
                }],
                cli_kind: Some("codex".to_string()),
                profile: Some("default".to_string()),
                profile_label: Some("Default".to_string()),
                session_id: Some("sess_1".to_string()),
                workspace: Some("/tmp".to_string()),
                busy: false,
                failed: None,
                started_at: 100,
                agent_name: Some("Codex CLI".to_string()),
                agent_title: Some("Codex".to_string()),
                agent_version: Some("1.0.0".to_string()),
                multi_agent_turns: vec![sample_turn],
                subagents: vec![sample_agent],
            }],
            "chat_events": chat_events,
        })
    }

    #[test]
    fn wire_contract_matches_ts_schemas() {
        let fixture = build_wire_contract_fixture();
        let temp_path = std::env::temp_dir().join(format!(
            "vibewbz-wire-contract-{}-{}.json",
            std::process::id(),
            uuid::Uuid::new_v4()
        ));
        std::fs::write(&temp_path, serde_json::to_vec(&fixture).unwrap()).unwrap();

        let repo_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
        let verifier = repo_root.join("shared/client-ts/qa/verifyWireContract.ts");
        let output = Command::new("bun")
            .arg(&verifier)
            .arg(&temp_path)
            .output()
            .expect("failed to execute bun for wire contract check");
        let _ = std::fs::remove_file(&temp_path);

        assert!(
            output.status.success(),
            "wire contract mismatch:\nstdout:\n{}\nstderr:\n{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
    }
}
