import { createServer } from "node:http";

export interface Tripwire {
  /** The address that a planted record names. */
  url: string;
  /** The same port as an invitation may name it: http://localhost:<port>/. */
  inviteApiUrl: string;
  hits: string[];
  /** TCP connections accepted so far, including ones that never sent a request. */
  readonly connections: number;
  close: () => Promise<void>;
}

// A loopback listener that the script owns. The saved remote server and the invitation of the join probe point at
// it, so any contact with them is counted. It listens on IPv4 and, where the host has it, on IPv6, at one port.
export async function startTripwire(): Promise<Tripwire> {
  const hits: string[] = [];
  let connections = 0;
  const servers: ReturnType<typeof createServer>[] = [];
  const open = (host: string, port: number): Promise<number> =>
    new Promise((resolve, reject) => {
      const server = createServer((request, response) => {
        hits.push(`${request.method ?? "?"} ${(request.url ?? "/").split("?")[0]}`);
        request.resume();
        response.writeHead(503).end();
      });
      server.on("connection", () => {
        connections += 1;
      });
      server.once("error", reject);
      server.listen(port, host, () => {
        servers.push(server);
        const address = server.address();
        resolve(typeof address === "object" && address !== null ? address.port : 0);
      });
    });
  const port = await open("127.0.0.1", 0);
  await open("::1", port).catch(() => 0);
  return {
    url: `http://127.0.0.1:${port}`,
    inviteApiUrl: `http://localhost:${port}/`,
    hits,
    get connections() {
      return connections;
    },
    close: async () => {
      await Promise.all(servers.map((server) => new Promise<void>((done) => server.close(() => done()))));
    },
  };
}
