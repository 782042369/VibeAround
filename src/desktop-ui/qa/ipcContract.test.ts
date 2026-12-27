import { expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { zhCN } from "../src/lib/i18n/locales/zh-CN";

const repoRoot = resolve(import.meta.dir, "../../..");
const uiSrcDir = resolve(repoRoot, "src/desktop-ui/src");
const mainRsPath = resolve(repoRoot, "src/desktop/src/main.rs");
const agentsJsonPath = resolve(repoRoot, "src/resources/agents.json");

function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (full.endsWith(".ts") || full.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

function registeredTauriCommands(): Set<string> {
  const src = readFileSync(mainRsPath, "utf8");
  const match = src.match(/tauri::generate_handler!\[([\s\S]*?)\]/);
  expect(match).not.toBeNull();
  const commands = match![1]
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => item.split("::").pop()!);
  return new Set(commands);
}

test("every Tauri invoke() command in desktop-ui is registered in desktop main.rs", () => {
  const registered = registeredTauriCommands();
  expect(registered.size).toBeGreaterThanOrEqual(60);

  const missing: string[] = [];
  for (const file of walkTsFiles(uiSrcDir)) {
    const src = readFileSync(file, "utf8");
    for (const match of src.matchAll(/\b(?:invoke|tauriInvoke)(?:<[^>]+>)?\(\s*["']([a-zA-Z0-9_]+)["']/g)) {
      const cmd = match[1];
      if (!registered.has(cmd)) {
        missing.push(`${cmd} (${file.replace(repoRoot + "/", "")})`);
      }
    }
  }
  expect(missing).toEqual([]);
});

test("desktop-ui has no leftover @va/* workspace alias imports", () => {
  const stale: string[] = [];
  for (const file of walkTsFiles(uiSrcDir)) {
    const src = readFileSync(file, "utf8");
    if (src.includes("@va/")) {
      stale.push(file.replace(repoRoot + "/", ""));
    }
  }
  expect(stale).toEqual([]);
});

test("src/resources/agents.json defines core desktop and CLI agents", () => {
  const agents = JSON.parse(readFileSync(agentsJsonPath, "utf8")) as Array<{ id: string }>;
  const ids = new Set(agents.map((a) => a.id));
  for (const required of ["codex", "claude", "codex-desktop", "claude-desktop"]) {
    expect(ids.has(required)).toBe(true);
  }
});

test("every static t(...) key in desktop-ui has a zh-CN translation", () => {
  const missing: string[] = [];
  for (const file of walkTsFiles(uiSrcDir)) {
    if (file.includes("/lib/i18n/")) continue;
    const src = readFileSync(file, "utf8");
    for (const match of src.matchAll(/\bt\(\s*(?:"([^"]+)"|'([^']+)')/g)) {
      const key = match[1] ?? match[2];
      if (key && !(key in zhCN)) {
        missing.push(`${key} (${file.replace(repoRoot + "/", "")})`);
      }
    }
  }
  expect(missing).toEqual([]);
});
