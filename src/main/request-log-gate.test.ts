import { resolve } from "node:path";
import { build } from "vite";
import { describe, expect, it } from "vitest";
import { REQUEST_LOG_MODULE_MARKER } from "./request-log";
import { IPC_CALL_LOG_HEADER, REQUEST_LOG_ENV } from "./request-log-config";

async function bundleGate(enabled: boolean): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: "silent",
    define: { __E6_REQUEST_LOG__: JSON.stringify(enabled) },
    build: {
      write: false,
      minify: false,
      ssr: resolve(import.meta.dirname, "request-log-gate.ts"),
      rollupOptions: { external: ["electron"], output: { format: "esm", codeSplitting: false } },
    },
  });
  const outputs = Array.isArray(result) ? result : [result];
  return outputs
    .flatMap((entry) => ("output" in entry ? entry.output : []))
    .map((chunk) => (chunk.type === "chunk" ? chunk.code : ""))
    .join("\n");
}

describe("request log build switch", () => {
  it("leaves the log module, its path setting and its subscriptions out of a build that does not enable it", async () => {
    const output = await bundleGate(false);
    expect(output).not.toContain(REQUEST_LOG_MODULE_MARKER);
    expect(output).not.toContain(REQUEST_LOG_ENV);
    expect(output).not.toContain("undici:request:create");
    expect(output).not.toContain("undici:client:sendHeaders");
    expect(output).not.toContain("onCompleted");
    expect(output).not.toContain(IPC_CALL_LOG_HEADER);
    expect(output).not.toContain("addIpcEntryListener");
  });

  it("includes the log module in a development build", async () => {
    const output = await bundleGate(true);
    expect(output).toContain(REQUEST_LOG_MODULE_MARKER);
    expect(output).toContain(REQUEST_LOG_ENV);
    expect(output).toContain("undici:request:create");
    expect(output).toContain("undici:client:sendHeaders");
    expect(output).toContain(IPC_CALL_LOG_HEADER);
  });
});
