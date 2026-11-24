import type { DynamicRecord } from "@openbot/contracts/runtime-values";

export function bundledBlocklistModules(): DynamicRecord {
  try {
    return import.meta.glob("../../provider-runtime-blocklist.json", { eager: true, import: "default" });
  } catch {
    return {};
  }
}
