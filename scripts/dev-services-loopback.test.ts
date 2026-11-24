import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readRemoteApiConfig } from "../remote/api/src/config";
import { configureMobileConnectDevelopmentNetwork } from "./dev-services";

const ROOT = join(import.meta.dirname, "..");
const LAN: Parameters<typeof configureMobileConnectDevelopmentNetwork>[2] = {
  en0: [{ address: "192.168.1.20", family: "IPv4", internal: false }],
};
const BIND_VARIABLES = ["OPENBOT_API_HOST", "REMOTE_SIGNAL_HOST", "REMOTE_HEALTH_HOST"] as const;

function configure(
  services: Parameters<typeof configureMobileConnectDevelopmentNetwork>[0],
  environment: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const prepared: NodeJS.ProcessEnv = { OPENBOT_API_PORT: "8787", ...environment };
  configureMobileConnectDevelopmentNetwork(services, prepared, LAN);
  return prepared;
}

describe("the dev services bind to the loopback address", () => {
  it("by default, with the app and the test client among the services", () => {
    const cases: Array<Parameters<typeof configure>[0]> = [
      ["api", "remote", "app"],
      ["api", "remote", "app", "test-client"],
      ["api"],
    ];
    for (const services of cases) {
      const environment = configure(services, {});
      expect(environment.OPENBOT_API_HOST, services.join()).toBe("127.0.0.1");
      if (services.includes("remote")) expect(environment.REMOTE_SIGNAL_HOST, services.join()).toBe("127.0.0.1");
      expect(environment.OPENBOT_MOBILE_AUTH_API_URL).toBeUndefined();
      expect(environment.REMOTE_SIGNAL_URL ?? "ws://127.0.0.1:1/").toMatch(/^ws:\/\/127\.0\.0\.1:/u);
      expect(environment.TURN_HOST ?? "127.0.0.1").toBe("127.0.0.1");
    }
  });

  it("also when no API port is known", () => {
    const environment: NodeJS.ProcessEnv = {};
    configureMobileConnectDevelopmentNetwork(["api", "remote", "app"], environment, LAN);
    expect(environment.OPENBOT_API_HOST).toBe("127.0.0.1");
    expect(environment.REMOTE_SIGNAL_HOST).toBe("127.0.0.1");
  });

  it.each(["0.0.0.0", "::", "192.168.1.20", "example.test", "*", "localhost", "127.1.2.3", " 127.0.0.1"])(
    "refuses %s from the environment",
    (value) => {
      for (const name of BIND_VARIABLES) {
        expect(() => configure(["api", "remote", "app"], { [name]: value }), `${name}=${value}`).toThrow(
          /OPENBOT_DEV_MOBILE_LAN/u,
        );
      }
    },
  );

  it("treats an empty or blank value as unset, never as all interfaces", () => {
    const environment = configure(["api", "remote", "app"], {
      OPENBOT_API_HOST: "",
      REMOTE_SIGNAL_HOST: "  ",
      REMOTE_HEALTH_HOST: "",
    });
    for (const name of BIND_VARIABLES) expect(environment[name], name).toBe("127.0.0.1");
  });

  it.each(["127.0.0.1", "::1"])("accepts the loopback value %s", (value) => {
    const environment = configure(["api", "remote", "app"], { OPENBOT_API_HOST: value, REMOTE_SIGNAL_HOST: value });
    expect(environment.OPENBOT_API_HOST).toBe(value);
    expect(environment.REMOTE_SIGNAL_HOST).toBe(value);
  });

  it("opens to the network only with the mobile test flag, and then as before", () => {
    const environment = configure(["api", "remote", "app"], { OPENBOT_DEV_MOBILE_LAN: "1" });
    expect(environment.OPENBOT_API_HOST).toBe("0.0.0.0");
    expect(environment.REMOTE_SIGNAL_HOST).toBe("0.0.0.0");
    expect(environment.OPENBOT_MOBILE_AUTH_API_URL).toBe("http://192.168.1.20:8787");
  });

  it("a flag with another value than 1 opens nothing", () => {
    for (const value of ["0", "true", "", "yes"]) {
      const environment = configure(["api", "remote", "app"], { OPENBOT_DEV_MOBILE_LAN: value });
      expect(environment.OPENBOT_API_HOST, value).toBe("127.0.0.1");
      expect(environment.REMOTE_SIGNAL_HOST, value).toBe("127.0.0.1");
    }
  });

  it("the source holds no all-interfaces default", () => {
    const source = readFileSync(join(ROOT, "scripts/dev-services.ts"), "utf8");
    for (const line of source.split("\n").filter((entry) => entry.includes("0.0.0.0"))) {
      expect(line, line.trim()).toMatch(/OPENBOT_DEV_MOBILE_LAN|mobileLan|lan\b|lan\s*\?/iu);
    }
  });
});

describe("the remote API binds to the loopback address unless told otherwise", () => {
  const base = {
    REMOTE_TICKET_PUBLIC_KEYS: "{}",
    REMOTE_TLS_DISABLED: "true",
    REMOTE_CONTROL_PLANE_URL: "http://127.0.0.1:8787",
    REMOTE_SESSION_SECRET: "s".repeat(32),
    REMOTE_AUTH_WEBHOOK_SECRET: "w".repeat(32),
    TURN_SHARED_SECRET: "t".repeat(32),
    TURN_HOST: "127.0.0.1",
  };

  it("by default, and for an empty value", () => {
    const outside = { inContainer: false };
    expect(readRemoteApiConfig(base, outside).host).toBe("127.0.0.1");
    expect(readRemoteApiConfig({ ...base, REMOTE_SIGNAL_HOST: "" }, outside).host).toBe("127.0.0.1");
    expect(readRemoteApiConfig({ ...base, REMOTE_SIGNAL_HOST: "  " }, outside).host).toBe("127.0.0.1");
  });

  it("keeps an explicit address inside a container, as the container files set one", () => {
    expect(readRemoteApiConfig({ ...base, REMOTE_SIGNAL_HOST: "0.0.0.0" }, { inContainer: true }).host).toBe("0.0.0.0");
  });

  it("has no all-interfaces default in the source", () => {
    expect(readFileSync(join(ROOT, "remote/api/src/config.ts"), "utf8")).not.toContain("0.0.0.0");
  });
});
