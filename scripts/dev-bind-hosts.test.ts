import { lookup } from "node:dns/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  assertDevBinds,
  DEV_BIND_VARIABLES,
  MOBILE_LAN_FLAG,
  mobileLanEnabled,
  readDevBindHost,
} from "@openbot/contracts/dev-bind-hosts";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { viteServerHost } from "../apps/auth-api/dev-host";
import { readRemoteApiConfig } from "../remote/api/src/config";

const ROOT = join(import.meta.dirname, "..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");

describe("the one validator of a development bind address", () => {
  it.each(["127.0.0.1", "::1"])("accepts the loopback address %s, with and without the flag", (value) => {
    expect(readDevBindHost("OPENBOT_API_HOST", value, false)).toBe(value);
    expect(readDevBindHost("OPENBOT_API_HOST", value, true)).toBe(value);
  });

  it.each([undefined, "", "   "])("treats %j as unset", (value) => {
    expect(readDevBindHost("OPENBOT_API_HOST", value, false)).toBeNull();
    expect(readDevBindHost("OPENBOT_API_HOST", value, true)).toBeNull();
  });

  it.each([
    "0.0.0.0",
    "::",
    "*",
    "192.168.1.20",
    "example.test",
    "localhost",
    "127.1.2.3",
    " 127.0.0.1",
    "127.0.0.1 ",
    "[::1]",
  ])("refuses %j without the mobile flag, and names the flag", (value) => {
    expect(() => readDevBindHost("REMOTE_SIGNAL_HOST", value, false)).toThrow(new RegExp(MOBILE_LAN_FLAG, "u"));
  });

  it("with the flag accepts 0.0.0.0 and still refuses everything else outside the loopback set", () => {
    expect(readDevBindHost("OPENBOT_API_HOST", "0.0.0.0", true)).toBe("0.0.0.0");
    for (const value of ["::", "*", "192.168.1.20", "localhost", "127.1.2.3", " 0.0.0.0"]) {
      expect(() => readDevBindHost("OPENBOT_API_HOST", value, true), value).toThrow();
    }
  });

  it("only the exact value 1 turns the flag on", () => {
    expect(mobileLanEnabled({ [MOBILE_LAN_FLAG]: "1" })).toBe(true);
    for (const value of ["0", "true", "", "yes", " 1"])
      expect(mobileLanEnabled({ [MOBILE_LAN_FLAG]: value })).toBe(false);
    expect(mobileLanEnabled({})).toBe(false);
  });

  it("checks all three variables of an environment", () => {
    for (const name of DEV_BIND_VARIABLES) {
      expect(() => assertDevBinds({ [name]: "0.0.0.0" }), name).toThrow();
      expect(() => assertDevBinds({ [name]: "0.0.0.0", [MOBILE_LAN_FLAG]: "1" }), name).not.toThrow();
      expect(() => assertDevBinds({ [name]: "127.0.0.1" }), name).not.toThrow();
    }
  });
});

describe("every entry point that starts a development service uses that validator", () => {
  it("the runner, the standalone api and remote commands and the Auth API dev server import it", () => {
    for (const file of ["scripts/dev-services.ts", "scripts/run-development.ts", "apps/auth-api/vite.config.ts"]) {
      expect(read(file), file).toContain("@openbot/contracts/dev-bind-hosts");
    }
    expect(read("remote/api/src/config.ts")).toContain("@openbot/contracts/dev-bind-hosts");
  });

  it("the standalone api and remote commands check the environment before they start the child", () => {
    const source = read("scripts/run-development.ts");
    expect(source).toMatch(/assertDevBinds\(/u);
    expect(source.indexOf("assertDevBinds(")).toBeLessThan(source.indexOf("spawn(executable"));
  });
});

describe("the standalone remote API, outside a container", () => {
  const base = {
    REMOTE_TICKET_PUBLIC_KEYS: "{}",
    REMOTE_TLS_DISABLED: "true",
    REMOTE_CONTROL_PLANE_URL: "http://127.0.0.1:8787",
    REMOTE_SESSION_SECRET: "s".repeat(32),
    REMOTE_AUTH_WEBHOOK_SECRET: "w".repeat(32),
    TURN_SHARED_SECRET: "t".repeat(32),
    TURN_HOST: "127.0.0.1",
  };
  const outside = { inContainer: false };

  it.each(["0.0.0.0", "::"])("refuses %s without the flag and accepts 0.0.0.0 with it", (value) => {
    expect(() => readRemoteApiConfig({ ...base, REMOTE_SIGNAL_HOST: value }, outside)).toThrow(
      new RegExp(MOBILE_LAN_FLAG, "u"),
    );
    if (value === "0.0.0.0") {
      expect(readRemoteApiConfig({ ...base, REMOTE_SIGNAL_HOST: value, [MOBILE_LAN_FLAG]: "1" }, outside).host).toBe(
        value,
      );
    }
  });

  it("listens on the loopback address by default, and on any named address inside a container", () => {
    expect(readRemoteApiConfig(base, outside).host).toBe("127.0.0.1");
    expect(readRemoteApiConfig({ ...base, REMOTE_SIGNAL_HOST: "0.0.0.0" }, { inContainer: true }).host).toBe("0.0.0.0");
  });

  it("does not apply the development rule when TLS is on, as in production", () => {
    const production = { ...base, REMOTE_TLS_DISABLED: "false", REMOTE_TLS_CERT_PATH: "/c", REMOTE_TLS_KEY_PATH: "/k" };
    expect(readRemoteApiConfig({ ...production, REMOTE_SIGNAL_HOST: "0.0.0.0" }, outside).host).toBe("0.0.0.0");
  });
});

describe("the development compose file", () => {
  const resolveDefault = (text: string, environment: Record<string, string> = {}) =>
    text.replace(/\$\{([A-Z_]+):-([^}]*)\}/gu, (_all, name: string, fallback: string) => environment[name] ?? fallback);
  const mappings = () => {
    const compose = parse(read("remote/compose.dev.yaml"));
    const found: string[] = [];
    for (const service of Object.values<{ ports?: string[] }>(compose.services)) found.push(...(service.ports ?? []));
    return found;
  };

  it("publishes every host port on the loopback address by default", () => {
    expect(mappings().length).toBeGreaterThan(0);
    for (const mapping of mappings()) expect(resolveDefault(mapping), mapping).toMatch(/^127\.0\.0\.1:\d/u);
  });

  it("opens a host port to the network only through the explicit variable", () => {
    for (const mapping of mappings()) {
      expect(resolveDefault(mapping, { OPENBOT_DEV_BIND_HOST: "0.0.0.0" }), mapping).toMatch(/^0\.0\.0\.0:\d/u);
    }
  });

  it("keeps listening on every interface inside the containers", () => {
    const compose = parse(read("remote/compose.dev.yaml"));
    expect(compose.services["remote-api"].environment.REMOTE_SIGNAL_HOST).toBe("0.0.0.0");
  });

  it("leaves the production file as it is", () => {
    expect(read("remote/compose.yaml")).toContain("REMOTE_SIGNAL_HOST: 0.0.0.0");
  });
});

describe("the host that the dev Auth API gives to Vite", () => {
  // With the literal 127.0.0.1 as `server.host`, the Cloudflare plugin's worker never answered /health/live (stage 4c,
  // two runs and a standalone start). The dev stack then never became ready. `localhost` answers, on the same socket.
  it("is localhost where the bind address is 127.0.0.1, and the address itself otherwise", () => {
    expect(viteServerHost("127.0.0.1")).toBe("localhost");
    expect(viteServerHost("::1")).toBe("::1");
    expect(viteServerHost("0.0.0.0")).toBe("0.0.0.0");
  });

  it("keeps the service loopback-only: localhost resolves to loopback addresses only", async () => {
    const found = await lookup("localhost", { all: true });
    expect(found.length).toBeGreaterThan(0);
    for (const entry of found) expect(["127.0.0.1", "::1"], entry.address).toContain(entry.address);
  });

  it("the Vite config passes the bind address through it, and does not change the DNS result order", () => {
    const config = read("apps/auth-api/vite.config.ts");
    expect(config).toContain("viteServerHost(readApiHost(process.env.OPENBOT_API_HOST))");
    for (const file of ["apps/auth-api/vite.config.ts", "apps/auth-api/dev-host.ts"]) {
      expect(read(file).replace(/\/\/.*$/gmu, ""), file).not.toMatch(/setDefaultResultOrder\(/u);
    }
  });
});
