import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  AGENT_IDS,
  AgentInfoSchema,
  ChatEventSchema,
  PREVIEW_SHARE_TTL_SECS,
  VA_PREFIX,
} from "../src/index.ts";

const repoRoot = resolve(import.meta.dir, "../../../..");

test("AGENT_IDS matches src/resources/agents.json", () => {
  const agents = JSON.parse(
    readFileSync(resolve(repoRoot, "src/resources/agents.json"), "utf8"),
  ) as Array<{ id: string }>;
  const jsonIds = agents.map((a) => a.id).sort();
  expect([...AGENT_IDS].sort()).toEqual(jsonIds);
});

test("PREVIEW_SHARE_TTL_SECS matches Rust store constant", () => {
  const src = readFileSync(
    resolve(repoRoot, "src/core/src/previews/store.rs"),
    "utf8",
  );
  const match = src.match(/pub const SHARE_TTL_SECS:\s*u64\s*=\s*(\d+);/);
  expect(match).not.toBeNull();
  expect(Number(match![1])).toBe(PREVIEW_SHARE_TTL_SECS);
});

test("VA_PREFIX matches axum nest mount in server/src/web_server/mod.rs", () => {
  const src = readFileSync(
    resolve(repoRoot, "src/server/src/web_server/mod.rs"),
    "utf8",
  );
  expect(src).toContain(`.nest("${VA_PREFIX}",`);
});

test("schemas accept valid wire payloads", () => {
  expect(
    AgentInfoSchema.safeParse({
      id: "codex",
      name: "Codex CLI",
      description: "OpenAI Codex CLI",
    }).success,
  ).toBe(true);
  expect(
    ChatEventSchema.safeParse({
      kind: "system_text",
      text: "ok",
    }).success,
  ).toBe(true);
});

test("schemas reject malformed or wrong-type wire payloads", () => {
  expect(AgentInfoSchema.safeParse(null).success).toBe(false);
  expect(AgentInfoSchema.safeParse({ id: "codex" }).success).toBe(false);
  expect(
    AgentInfoSchema.safeParse({
      id: 123,
      name: "Codex",
      description: "desc",
    }).success,
  ).toBe(false);
  expect(
    ChatEventSchema.safeParse({ kind: "unknown_event" }).success,
  ).toBe(false);
  expect(
    ChatEventSchema.safeParse({
      kind: "turn_status",
      active: "true",
    }).success,
  ).toBe(false);
});
