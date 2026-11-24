// The Cloudflare Vite plugin answers no request of the dev Auth API worker when Vite's `server.host` is the literal
// 127.0.0.1: the socket accepts, Vite and the explorer routes answer, and the worker route (/health/live) never does
// (no answer in 10 minutes). With `localhost` the same socket, still 127.0.0.1 only, answers the first request (72 s
// on a cold cache, then in milliseconds). `localhost` resolves only to loopback addresses, so the service stays
// loopback-only. Do not add dns.setDefaultResultOrder("ipv4first") here: with it the worker hung again.
export function viteServerHost(bind: string): string {
  return bind === "127.0.0.1" ? "localhost" : bind;
}
