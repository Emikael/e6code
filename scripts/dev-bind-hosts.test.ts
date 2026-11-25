import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  assertDevBinds,
  assertViteHost,
  DEV_BIND_VARIABLES,
  MOBILE_LAN_FLAG,
  mobileLanEnabled,
  readDevBindHost,
  viteHostFromArgs,
} from "@openbot/contracts/dev-bind-hosts";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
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

describe("the development compose files", () => {
  // `!override` is Compose's tag for replacing a list instead of appending to it; the parser keeps the value.
  const composeServices = (file: string): Record<string, { ports?: string[]; environment?: Record<string, string> }> =>
    parse(read(file), { logLevel: "silent" }).services;
  const mappings = (file: string) => Object.values(composeServices(file)).flatMap((service) => service.ports ?? []);

  it("publishes every host port of the base file on the loopback address, with no variable that could change it", () => {
    expect(mappings("remote/compose.dev.yaml").length).toBeGreaterThan(0);
    for (const mapping of mappings("remote/compose.dev.yaml")) {
      expect(mapping, mapping).toMatch(/^127\.0\.0\.1:\d/u);
      expect(mapping, mapping).not.toContain("$");
    }
  });

  it("opens host ports to the network only in the separate LAN file, which replaces the mappings", () => {
    const lan = mappings("remote/compose.dev.lan.yaml");
    expect(lan.length).toBe(mappings("remote/compose.dev.yaml").length);
    for (const mapping of lan) expect(mapping, mapping).toMatch(/^0\.0\.0\.0:\d/u);
    expect(read("remote/compose.dev.lan.yaml")).toContain("!override");
  });

  it("keeps listening on every interface inside the containers", () => {
    expect(composeServices("remote/compose.dev.yaml")["remote-api"]?.environment?.REMOTE_SIGNAL_HOST).toBe("0.0.0.0");
  });

  it("leaves the production file as it is", () => {
    expect(read("remote/compose.yaml")).toContain("REMOTE_SIGNAL_HOST: 0.0.0.0");
  });
});

describe("the host that Vite finally gets, whatever its source", () => {
  it("refuses a blank resolved host: Vite would hand it to Node, which then listens on every interface", () => {
    for (const host of ["", " ", "\t"]) {
      expect(() => assertViteHost(host, {}), JSON.stringify(host)).toThrow(/blank/u);
      expect(() => assertViteHost(host, { [MOBILE_LAN_FLAG]: "1" }), JSON.stringify(host)).toThrow(/blank/u);
    }
  });

  it("accepts a loopback address, and nothing set as unset", () => {
    expect(() => assertViteHost("127.0.0.1", {})).not.toThrow();
    expect(() => assertViteHost("::1", {})).not.toThrow();
    expect(() => assertViteHost(undefined, {})).not.toThrow();
  });

  it("refuses every interface, a LAN address and a bare --host without the mobile flag", () => {
    for (const host of ["0.0.0.0", "::", "192.168.1.20", "localhost", true] as const) {
      expect(() => assertViteHost(host, {}), String(host)).toThrow(new RegExp(MOBILE_LAN_FLAG, "u"));
    }
  });

  it("accepts every interface, and a bare --host, with the flag", () => {
    expect(() => assertViteHost("0.0.0.0", { [MOBILE_LAN_FLAG]: "1" })).not.toThrow();
    expect(() => assertViteHost(true, { [MOBILE_LAN_FLAG]: "1" })).not.toThrow();
    expect(() => assertViteHost("192.168.1.20", { [MOBILE_LAN_FLAG]: "1" })).toThrow();
  });

  it("reads the host option of the Vite command line in each of its spellings", () => {
    expect(viteHostFromArgs(["--port", "3100"])).toBeUndefined();
    expect(viteHostFromArgs(["--host"])).toBe(true);
    expect(viteHostFromArgs(["--host", "--port", "3100"])).toBe(true);
    expect(viteHostFromArgs(["--host", "0.0.0.0"])).toBe("0.0.0.0");
    expect(viteHostFromArgs(["--host=0.0.0.0"])).toBe("0.0.0.0");
    expect(viteHostFromArgs(["--port", "3100", "--host=::"])).toBe("::");
  });

  it("is checked by the standalone launcher before it starts Vite, and by Vite's own resolved configuration", () => {
    const launcher = read("scripts/run-development.ts");
    expect(launcher).toMatch(/assertViteHost\(viteHostFromArgs\(/u);
    expect(launcher.indexOf("assertViteHost(")).toBeLessThan(launcher.indexOf("spawn(executable"));
    const config = read("apps/auth-api/vite.config.ts");
    expect(config).toContain("configResolved");
    expect(config).toContain("assertViteHost(config.server.host");
  });
});
