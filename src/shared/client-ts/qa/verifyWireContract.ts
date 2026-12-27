import { readFileSync } from "node:fs";
import {
  AGENT_IDS,
  AgentRuntimeListSchema,
  AgentsConfigSchema,
  ChannelRuntimeListSchema,
  ChatEventSchema,
  ChatUploadResponseSchema,
  CreateSessionResponseSchema,
  LaunchSessionListSchema,
  PREVIEW_SHARE_TTL_SECS,
  PreviewsResponseSchema,
  ProfileLaunchOptionsSchema,
  SessionListSchema,
  TmuxSessionsResponseSchema,
  TunnelRuntimeListSchema,
  VA_PREFIX,
  WorkspacesResponseSchema,
} from "../src/index.ts";

const fixturePath = process.argv[2];
if (!fixturePath) {
  console.error("Usage: bun verifyWireContract.ts <fixture.json>");
  process.exit(2);
}

const data = JSON.parse(readFileSync(fixturePath, "utf8"));

function assertEq<T>(label: string, actual: T, expected: T) {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) {
    throw new Error(`${label} mismatch: actual=${a} expected=${b}`);
  }
}

assertEq("constants.va_prefix", data.constants.va_prefix, VA_PREFIX);
assertEq(
  "constants.preview_share_ttl_secs",
  data.constants.preview_share_ttl_secs,
  PREVIEW_SHARE_TTL_SECS,
);
assertEq(
  "constants.agent_ids",
  [...data.constants.agent_ids].sort(),
  [...AGENT_IDS].sort(),
);

AgentsConfigSchema.parse(data.agents_config);
ProfileLaunchOptionsSchema.parse(data.profile_launch_options);
ChannelRuntimeListSchema.parse(data.channels);
TunnelRuntimeListSchema.parse(data.tunnels);
SessionListSchema.parse(data.sessions);
CreateSessionResponseSchema.parse(data.create_session);
LaunchSessionListSchema.parse(data.launch_sessions);
TmuxSessionsResponseSchema.parse(data.tmux_sessions);
WorkspacesResponseSchema.parse(data.workspaces);
ChatUploadResponseSchema.parse(data.chat_upload);
PreviewsResponseSchema.parse(data.previews);
AgentRuntimeListSchema.parse(data.agent_runtimes);

if (!Array.isArray(data.chat_events) || data.chat_events.length !== 14) {
  throw new Error(
    `Expected all 14 ChatEvent variants, got ${Array.isArray(data.chat_events) ? data.chat_events.length : "non-array"}`,
  );
}
for (const ev of data.chat_events) {
  ChatEventSchema.parse(ev);
}

console.log("Wire contract OK");
