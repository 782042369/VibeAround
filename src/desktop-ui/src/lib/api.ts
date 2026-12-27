import { invoke } from "@tauri-apps/api/core";

export async function openExternalUrl(url: string): Promise<void> {
  try {
    await invoke("open_external_url", { url });
  } catch (e) {
    console.warn("[desktop-ui] open_external_url failed, falling back:", e);
    window.open(url, "_blank", "noopener,noreferrer");
  }
}
