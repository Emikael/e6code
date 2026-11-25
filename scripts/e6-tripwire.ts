import { createServer, type Server } from "node:http";
import { allowedRoute } from "../src/main/request-log";

export interface Tripwire {
  /** The address that a planted record names. */
  url: string;
  /** The same port as an invitation may name it: http://localhost:<port>/. */
  inviteApiUrl: string;
  /** What each request was, as a method and a fixed route label; never the path that was asked for. */
  hits: string[];
  /** TCP connections accepted so far, including ones that never sent a request. */
  readonly connections: number;
  /** Whether the same port is also watched on ::1. It is not on a host that has no IPv6 loopback. */
  readonly ipv6: boolean;
  /** Stops accepting, ends every open connection and resolves when the servers are closed. */
  close: () => Promise<void>;
}

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

/**
 * A path can hold an invitation or a webhook token, and removing the query leaves it. The report keeps a method and,
 * for the few routes that the request log allowlists, the route; every other path is "other".
 */
export function hitLabel(method: string | undefined, url: string | undefined): string {
  const verb = method !== undefined && METHODS.has(method) ? method : "OTHER";
  const pathname = (url ?? "/").split(/[?#]/u, 1)[0] ?? "/";
  return `${verb} ${allowedRoute(pathname) ?? "other"}`;
}

// An address family that this host does not have is not a failure of the tripwire; anything else is.
const NO_IPV6 = new Set(["EADDRNOTAVAIL", "EAFNOSUPPORT"]);

export type Listen = (server: Server, host: string, port: number) => Promise<number>;

const listenOn: Listen = (server, host, port) =>
  new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const address = server.address();
      resolve(typeof address === "object" && address !== null ? address.port : 0);
    });
  });

function errorCode(error: unknown): string {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string"
    ? error.code
    : "";
}

// A loopback listener that the script owns. The saved remote server and the invitation of the join probe point at
// it, so any contact with them is counted. It listens on IPv4 and, where the host has it, on IPv6, at one port.
export async function startTripwire(listen: Listen = listenOn): Promise<Tripwire> {
  const hits: string[] = [];
  let connections = 0;
  const servers: Server[] = [];
  const make = (): Server => {
    const server = createServer((request, response) => {
      hits.push(hitLabel(request.method, request.url));
      request.resume();
      response.writeHead(503).end();
    });
    server.on("connection", () => {
      connections += 1;
    });
    servers.push(server);
    return server;
  };
  const closeAll = async (): Promise<void> => {
    await Promise.all(
      servers.map(
        (server) =>
          new Promise<void>((done) => {
            if (!server.listening) return done();
            server.close(() => done());
            server.closeAllConnections();
          }),
      ),
    );
  };
  let port: number;
  try {
    port = await listen(make(), "127.0.0.1", 0);
  } catch (error) {
    await closeAll();
    throw error;
  }
  let ipv6 = true;
  try {
    await listen(make(), "::1", port);
  } catch (error) {
    if (!NO_IPV6.has(errorCode(error))) {
      await closeAll();
      throw new Error(`The tripwire could not listen on ::1 port ${port}: ${errorCode(error) || String(error)}.`);
    }
    ipv6 = false;
  }
  return {
    url: `http://127.0.0.1:${port}`,
    inviteApiUrl: `http://localhost:${port}/`,
    hits,
    get connections() {
      return connections;
    },
    ipv6,
    close: closeAll,
  };
}
