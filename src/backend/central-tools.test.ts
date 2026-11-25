import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BUILTIN_TOOL_CATALOG } from "./agent/tool-catalog";
import { CENTRAL_ONLY_TOOL_NAMES, centralToolRefusal, withoutCentralTools } from "./central-tools";
import { OPENBOT_DYNAMIC_TOOLS, OPENBOT_TOOL_DEFINITIONS } from "./openbot-tools";

/**
 * Every tool of the openbot namespace that an agent is offered while central services are off. The crm tools are not in
 * it: HIDE-1 hides the CRM (hosted sites too, which central services take away as well).
 */
const LOCAL_ONLY_TOOL_LIST = [
  "acknowledge_request",
  "ask_ui",
  "ask_user",
  "assign_agent_section",
  "attach_files_to_response",
  "await_event",
  "capture_screen",
  "channel_add_member",
  "channel_assign",
  "channel_cancel",
  "channel_create_routine",
  "channel_delete_routine",
  "channel_forget_memory",
  "channel_history",
  "channel_list_routines",
  "channel_remember",
  "channel_remove_member",
  "channel_reply",
  "channel_result",
  "channel_set_instructions",
  "channel_transfer",
  "channel_update_routine",
  "close_task",
  "close_wait",
  "connect_routine_agents",
  "create_agent",
  "create_channel",
  "create_routine",
  "create_section",
  "create_skill",
  "delete_agent",
  "delete_routine",
  "delete_section",
  "delete_table",
  "delete_workflow",
  "disconnect_routine_agents",
  "edit_workflow",
  "execute_data",
  "forget_memory",
  "history_read",
  "history_search",
  "html_preview",
  "html_render",
  "install_local_skill",
  "interrupt_agent",
  "list_agents",
  "list_api_keys",
  "list_capture_sources",
  "list_channels",
  "list_library_folders",
  "list_local_skills",
  "list_mcp_servers",
  "list_memories",
  "list_models",
  "list_routine_flows",
  "list_routines",
  "list_sections",
  "list_tables",
  "list_waits",
  "list_workflows",
  "message_task",
  "messaging_forget_memory",
  "messaging_history",
  "messaging_list_places",
  "messaging_post",
  "messaging_remember",
  "organize_library",
  "pin_message",
  "query_data",
  "react_to_user_message",
  "read_agent",
  "read_image",
  "read_local_skill",
  "read_video",
  "read_workflow",
  "read_workflow_runs",
  "remember",
  "remove_api_key",
  "remove_mcp_server",
  "rename_section",
  "request_api_key",
  "revise_skill",
  "routine_no_update",
  "routine_report_failure",
  "run_workflow",
  "save_api_key",
  "save_mcp_server",
  "search_memories",
  "send_message",
  "send_to_channel",
  "set_backdrop",
  "set_browser_profile",
  "set_commit_co_author",
  "set_mcp_server_enabled",
  "set_memory_inclusion",
  "set_skill_enabled",
  "show_setting",
  "start_new_chat",
  "start_task",
  "suggest_marketplace_app",
  "test_mcp_server",
  "test_routine",
  "uninstall_skill",
  "update_agents",
  "update_channel",
  "update_profile",
  "update_routine",
  "web_search",
  "workflow_answer",
];

describe("the openbot tool list while central services are off", () => {
  it("is exactly this list (a snapshot: a new tool must be added here on purpose)", () => {
    expect(OPENBOT_TOOL_DEFINITIONS.map((tool) => tool.name).sort()).toEqual(LOCAL_ONLY_TOOL_LIST);
  });

  it("is what the agent is advertised, in the dynamic tools and in the built-in catalog", () => {
    expect(OPENBOT_DYNAMIC_TOOLS.tools.map((tool) => tool.name).sort()).toEqual(LOCAL_ONLY_TOOL_LIST);
    const catalogued = BUILTIN_TOOL_CATALOG.filter((entry) => entry.namespace === OPENBOT_DYNAMIC_TOOLS.name).map(
      (entry) => entry.tool,
    );
    for (const name of CENTRAL_ONLY_TOOL_NAMES) expect(catalogued, name).not.toContain(name);
  });

  it("has none of the central tools: feedback, hosted sites, install commands, webhook routines", () => {
    expect([...CENTRAL_ONLY_TOOL_NAMES].sort()).toEqual([
      "create_server_install_command",
      "create_webhook_routine",
      "delete_site",
      "list_sites",
      "publish_site",
      "replace_site",
      "send_feedback",
      "update_webhook_routine",
      "withdraw_feedback",
    ]);
    const offered = new Set(OPENBOT_TOOL_DEFINITIONS.map((tool) => tool.name));
    for (const name of CENTRAL_ONLY_TOOL_NAMES) expect(offered.has(name), name).toBe(false);
  });

  it("keeps the marketplace suggestion and the local tools", () => {
    const offered = OPENBOT_TOOL_DEFINITIONS.map((tool) => tool.name);
    for (const name of ["suggest_marketplace_app", "send_message", "create_routine", "show_setting", "web_search"]) {
      expect(offered).toContain(name);
    }
  });
});

describe("withoutCentralTools", () => {
  const all = [...LOCAL_ONLY_TOOL_LIST, ...CENTRAL_ONLY_TOOL_NAMES].map((name) => ({ name }));

  it("drops the central tools when they are not available and keeps every tool when they are", () => {
    expect(withoutCentralTools(all, false).map((tool) => tool.name)).toEqual(LOCAL_ONLY_TOOL_LIST);
    expect(withoutCentralTools(all, true)).toHaveLength(all.length);
  });
});

describe("centralToolRefusal", () => {
  it("answers a central tool with 'not available' when central services are off, naming the tool", () => {
    for (const name of CENTRAL_ONLY_TOOL_NAMES) {
      expect(centralToolRefusal(name, false), name).toMatch(/not available/iu);
      expect(centralToolRefusal(name, false), name).toContain(name);
    }
  });

  it("lets every other tool through, and every tool when central services are available", () => {
    expect(centralToolRefusal("send_message", false)).toBeNull();
    expect(centralToolRefusal("publish_site", true)).toBeNull();
  });

  it("is checked before the router dispatches anything (source guard, supporting evidence)", () => {
    const source = readFileSync(join(import.meta.dirname, "agent/openbot-tool-router.ts"), "utf8");
    const start = source.indexOf("readonly #handleOpenBotTool");
    const body = source.slice(start, start + 2500);
    expect(body).toMatch(/centralToolRefusal\(params\.tool\)/u);
    expect(body.indexOf("centralToolRefusal(")).toBeLessThan(body.indexOf("LOCAL_SKILL_TOOL_DEFINITIONS"));
  });
});
