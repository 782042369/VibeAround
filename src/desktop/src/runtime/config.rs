//! Minimal local path and preference helpers for the desktop launcher.
//! Reads `~/.vibewbz/settings.json` and `~/.vibewbz/agents.json` on demand.

use std::collections::BTreeMap;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

/// User home directory (HOME on Unix, USERPROFILE on Windows).
pub fn home_dir() -> PathBuf {
    PathBuf::from(
        std::env::var("HOME")
            .or_else(|_| std::env::var("USERPROFILE"))
            .unwrap_or_else(|_| "/tmp".into()),
    )
}

/// Data directory: `~/.vibewbz`.
pub fn data_dir() -> PathBuf {
    home_dir().join(".vibewbz")
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum ToolchainMode {
    #[default]
    System,
    Managed,
}

impl ToolchainMode {
    pub fn from_config(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "managed" | "vibewbz" | "vibewbz_managed" => Self::Managed,
            _ => Self::System,
        }
    }

    pub fn is_managed(self) -> bool {
        matches!(self, Self::Managed)
    }
}

/// Read configured `toolchain_mode` from `~/.vibewbz/settings.json` (defaults to `System`).
pub fn toolchain_mode() -> ToolchainMode {
    let path = data_dir().join("settings.json");
    let Ok(contents) = std::fs::read_to_string(path) else {
        return ToolchainMode::System;
    };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&contents) else {
        return ToolchainMode::System;
    };
    json.get("toolchain_mode")
        .or_else(|| json.get("toolchainMode"))
        .and_then(serde_json::Value::as_str)
        .map(ToolchainMode::from_config)
        .unwrap_or_default()
}

#[derive(Debug, Default, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentsPrefsFile {
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub agents: BTreeMap<String, AgentLaunchPreference>,
}

#[derive(Debug, Default, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentLaunchPreference {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub executable: Option<AgentExecutablePreference>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub executable_path: Option<PathBuf>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AgentExecutablePreference {
    pub path: PathBuf,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub realpath: Option<PathBuf>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(default = "manual_executable_source")]
    pub source: String,
    #[serde(default = "manual_executable_source_label")]
    pub source_label: String,
    #[serde(default)]
    pub rank: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub package: Option<String>,
}

impl AgentExecutablePreference {
    pub fn manual(path: PathBuf) -> Self {
        Self {
            path,
            realpath: None,
            version: None,
            source: manual_executable_source(),
            source_label: manual_executable_source_label(),
            rank: 0,
            package: None,
        }
    }
}

fn manual_executable_source() -> String {
    "manual_path".to_string()
}

fn manual_executable_source_label() -> String {
    "Manual path".to_string()
}

pub fn read_prefs() -> AgentsPrefsFile {
    let path = data_dir().join("agents.json");
    let Ok(body) = std::fs::read_to_string(path) else {
        return AgentsPrefsFile::default();
    };
    serde_json::from_str(&body).unwrap_or_default()
}

pub fn resolve_agent_executable(
    prefs: &AgentsPrefsFile,
    agent_id: &str,
) -> Option<AgentExecutablePreference> {
    let canonical = crate::runtime::resources::agent_by_alias(agent_id)
        .map(|def| def.id.as_str())
        .unwrap_or(agent_id);
    prefs.agents.get(canonical).and_then(|preference| {
        preference
            .executable
            .clone()
            .filter(|executable| !executable.path.as_os_str().is_empty())
            .or_else(|| {
                preference
                    .executable_path
                    .as_ref()
                    .filter(|path| !path.as_os_str().is_empty())
                    .cloned()
                    .map(AgentExecutablePreference::manual)
            })
    })
}
