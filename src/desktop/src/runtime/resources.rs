//! Embedded desktop agent catalog loaded from `src/resources/agents.json`.

use std::collections::HashMap;
use std::sync::LazyLock;

use serde::{Deserialize, Serialize};

static AGENTS_JSON: &str = include_str!("../../../resources/agents.json");

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AgentDef {
    pub id: String,
    pub display_name: String,
    pub description: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub platforms: Vec<String>,
    #[serde(default)]
    pub direct_only: bool,
    #[serde(default)]
    pub download_urls: AgentDownloadUrls,
    #[serde(default)]
    pub install: Option<AgentInstallInfo>,
    pub acp: AgentAcpConfig,
    pub pty: AgentPtyConfig,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
pub struct AgentDownloadUrls {
    #[serde(default)]
    pub macos_x64: Option<String>,
    #[serde(default)]
    pub macos_aarch64: Option<String>,
    #[serde(default)]
    pub windows_x64: Option<String>,
    #[serde(default)]
    pub windows_arm64: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AgentInstallInfo {
    #[serde(rename = "type")]
    pub install_type: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AgentAcpConfig {
    pub program: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AgentPtyConfig {
    pub command: String,
    #[serde(default)]
    pub platform_commands: HashMap<String, String>,
}

impl AgentDef {
    pub fn supports_current_platform(&self) -> bool {
        self.platforms.is_empty()
            || self
                .platforms
                .iter()
                .any(|platform| platform == current_platform())
    }

    pub fn pty_command_for_current_platform(&self) -> &str {
        self.pty
            .platform_commands
            .get(current_platform())
            .map(String::as_str)
            .unwrap_or(self.pty.command.as_str())
    }
}

fn current_platform() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    }
}

pub static AGENTS: LazyLock<Vec<AgentDef>> =
    LazyLock::new(|| serde_json::from_str(AGENTS_JSON).expect("Failed to parse agents.json"));

pub fn agent_by_id(id: &str) -> Option<&'static AgentDef> {
    AGENTS.iter().find(|a| a.id == id)
}

pub fn agent_by_alias(alias: &str) -> Option<&'static AgentDef> {
    let lower = alias.trim().to_lowercase();
    AGENTS
        .iter()
        .find(|a| a.id == lower || a.aliases.iter().any(|al| al == &lower))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agents_json_parses() {
        assert!(!AGENTS.is_empty(), "agents.json should not be empty");
    }

    #[test]
    fn agent_lookup_works() {
        assert!(agent_by_id("claude").is_some());
        assert!(agent_by_id("codex").is_some());
        assert!(agent_by_id("claude-desktop").is_some());
        assert!(agent_by_id("codex-desktop").is_some());
        assert!(agent_by_alias("claude-code").is_some());
        assert!(agent_by_alias("nonexistent").is_none());
    }
}
