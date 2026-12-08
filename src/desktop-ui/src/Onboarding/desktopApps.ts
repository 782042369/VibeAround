import { invoke } from "@tauri-apps/api/core";

export interface DesktopAppDetectionFile {
  apps: Record<string, DesktopAppDetection>;
}

export interface DesktopAppDetection {
  installed: boolean;
  launchCommand: string;
  entry?: {
    appName: string;
    path: string;
    source: string;
    sourceLabel: string;
  } | null;
}

export function rescanDesktopAppEntries(): Promise<DesktopAppDetectionFile> {
  return invoke<DesktopAppDetectionFile>("rescan_desktop_app_entries");
}
