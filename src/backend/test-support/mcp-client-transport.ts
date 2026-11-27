import type { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";

/**
 * The MCP SDK's HTTP transport as the `Transport` that its client takes. The two differ only in how they type
 * `sessionId`, which `exactOptionalPropertyTypes` rejects. A client sets its callbacks before it starts the transport,
 * so they are joined to the HTTP transport at the start.
 */
export function asClientTransport(inner: StreamableHTTPClientTransport): Transport {
  const transport: Transport = {
    start: () => {
      inner.onclose = () => transport.onclose?.();
      inner.onerror = (error) => transport.onerror?.(error);
      inner.onmessage = (message) => transport.onmessage?.(message);
      return inner.start();
    },
    send: (message, options) => inner.send(message, options),
    close: () => inner.close(),
    setProtocolVersion: (version) => inner.setProtocolVersion(version),
  };
  return transport;
}
