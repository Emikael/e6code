import { CENTRAL_SERVICES_AVAILABLE } from "../main/central-services-policy";
import { CREATE_WEBHOOK_ROUTINE_TOOL, UPDATE_WEBHOOK_ROUTINE_TOOL } from "./agent/webhook-routine-tool";

/**
 * Tools of the openbot namespace that only work through OpenBot's online services: hosted sites, bug reports and
 * ideas sent as GitHub issues, install commands made for a signed-in account, and webhook routines, whose URL the
 * online services provide.
 */
export const CENTRAL_ONLY_TOOL_NAMES: readonly string[] = [
  "list_sites",
  "publish_site",
  "replace_site",
  "delete_site",
  "send_feedback",
  "withdraw_feedback",
  "create_server_install_command",
  CREATE_WEBHOOK_ROUTINE_TOOL,
  UPDATE_WEBHOOK_ROUTINE_TOOL,
];

export function withoutCentralTools<Tool extends { name: string }>(
  tools: readonly Tool[],
  centralServicesAvailable: boolean = CENTRAL_SERVICES_AVAILABLE,
): readonly Tool[] {
  return centralServicesAvailable ? tools : tools.filter((tool) => !CENTRAL_ONLY_TOOL_NAMES.includes(tool.name));
}

export function centralToolRefusal(
  tool: string,
  centralServicesAvailable: boolean = CENTRAL_SERVICES_AVAILABLE,
): string | null {
  const name = tool.trim();
  if (centralServicesAvailable || !CENTRAL_ONLY_TOOL_NAMES.includes(name)) return null;
  return `The ${name} tool is not available in this build: it needs OpenBot's online services, which this build does not use. Do not call it again; tell the user it is not available.`;
}
