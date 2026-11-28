import { type DynamicRecord, isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { resolveDeferredTool } from "../src/backend/agent/tool-catalog";
import { qualifiedToolName } from "../src/backend/protocol";

const APP_TOOL_CALL = "openbot.tool_call";
const APP_MCP_PREFIX = "mcp__openbot";

export const UNRESOLVED_TOOL_CALL = "openbot.tool_call (not resolved by the app's lookup)";

export interface RanTool {
  tool: string;
  input: DynamicRecord;
  unresolved: boolean;
}

const asRecord = (value: unknown): DynamicRecord => (isDynamicRecord(value) ? value : {});

export function ranTool(name: string, input: DynamicRecord): RanTool {
  const own = name.startsWith(APP_MCP_PREFIX) ? qualifiedToolName(name) : name;
  if (own !== APP_TOOL_CALL) return { tool: own, input, unresolved: false };
  const found = resolveDeferredTool(
    { threadId: "", turnId: "", callId: "", namespace: "openbot", tool: "tool_call", arguments: input },
    "claude",
  );
  if (found !== null) {
    return { tool: `${found.namespace}.${found.tool}`, input: asRecord(found.arguments), unresolved: false };
  }
  return {
    tool: isString(input.name) ? input.name : APP_TOOL_CALL,
    input: asRecord(input.arguments),
    unresolved: true,
  };
}
