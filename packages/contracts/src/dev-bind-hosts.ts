// The one rule for the address that a development service listens on. The development runner, the standalone api
// and remote commands, the Auth API dev server and the Signal service all read it from here, so they accept the same
// values. A service listens on the loopback address unless the run sets OPENBOT_DEV_MOBILE_LAN=1 for a mobile test.

export const MOBILE_LAN_FLAG = "OPENBOT_DEV_MOBILE_LAN";
export const DEV_BIND_VARIABLES = ["OPENBOT_API_HOST", "REMOTE_SIGNAL_HOST", "REMOTE_HEALTH_HOST"] as const;

const LOOPBACK_HOSTS: readonly string[] = ["127.0.0.1", "::1"];
const ALL_INTERFACES = "0.0.0.0";

export function mobileLanEnabled(environment: Readonly<Record<string, string | undefined>>): boolean {
  return environment[MOBILE_LAN_FLAG] === "1";
}

/**
 * The address named by a bind variable, or null when it is unset or blank. A blank value is unset: listening on ""
 * would mean every interface. Nothing is trimmed or guessed, so " 127.0.0.1", "localhost" and "127.1.2.3" are refused.
 * With the mobile flag 0.0.0.0 is accepted too; no other address is, flag or not.
 */
export function readDevBindHost(name: string, value: string | undefined, mobileLan: boolean): string | null {
  if (value === undefined || value.trim() === "") return null;
  if (LOOPBACK_HOSTS.includes(value) || (mobileLan && value === ALL_INTERFACES)) return value;
  const accepted = mobileLan ? `127.0.0.1, ::1 or ${ALL_INTERFACES}` : "127.0.0.1 or ::1";
  throw new Error(
    `${name}=${value} is not accepted. A development service listens on ${accepted}. Set ${MOBILE_LAN_FLAG}=1 to open it to the local network for a mobile test.`,
  );
}

export function assertDevBinds(environment: Readonly<Record<string, string | undefined>>): void {
  const mobileLan = mobileLanEnabled(environment);
  for (const name of DEV_BIND_VARIABLES) readDevBindHost(name, environment[name], mobileLan);
}

/**
 * Checks the host that Vite will listen on after its command line has been applied. A string goes through the same
 * rule as the bind variables; `true` is a bare `--host`, which means every interface; undefined is Vite's default,
 * the loopback address.
 */
export function assertViteHost(
  host: string | boolean | undefined,
  environment: Readonly<Record<string, string | undefined>>,
): void {
  if (host === undefined || host === false) return;
  // Unlike a bind variable, a blank value here is not "unset": Vite passes it on, and Node listens on every interface.
  if (typeof host === "string" && host.trim() === "") {
    throw new Error(
      "The Vite host is blank, which would listen on every interface. Give 127.0.0.1 or leave --host out.",
    );
  }
  readDevBindHost("the Vite host", host === true ? ALL_INTERFACES : host, mobileLanEnabled(environment));
}

/** The value of Vite's `--host` option among command line arguments: a string, true for a bare option, or undefined. */
export function viteHostFromArgs(args: readonly string[]): string | boolean | undefined {
  let found: string | boolean | undefined;
  args.forEach((argument, index) => {
    if (argument === "--host") {
      const next = args[index + 1];
      found = next === undefined || next.startsWith("-") ? true : next;
    } else if (argument.startsWith("--host=")) {
      found = argument.slice("--host=".length);
    }
  });
  return found;
}
