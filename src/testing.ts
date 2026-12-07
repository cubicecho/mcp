import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION, ProtocolEra } from './core/consts.ts';

/** The SDK client these helpers return, for typing a test's `client` without naming the SDK. */
export type { Client };

/** Anything with a web `fetch` face: an `McpHostHandler`, or the SDK's `McpHttpHandler`. */
export interface FetchTarget {
  /**
   * Answers one request.
   *
   * @param request - The request.
   * @returns The response.
   */
  fetch(request: Request): Promise<Response>;
}

/** How the test client reaches the handler. */
export interface ConnectOptions {
  /** Headers on every request, such as `x-api-key`. */
  headers?: Record<string, string>;
  /**
   * The absolute URL the client talks to, such as `url.href` for a real port. The default suits an in-process
   * handler; a target whose `fetch` goes over the network needs the real one.
   */
  url?: string;
}

const TEST_URL = 'http://mcp.test/mcp';
const CLIENT_INFO = { name: '@cubicecho/mcp-host/testing', version: '0.0.0' };

/**
 * Connects a real SDK client to a handler in-process, pinned to one era. No port is opened.
 *
 * @param target - The handler.
 * @param era - `modern` pins 2026-07-28 and fails if the server doesn't offer it; `legacy` uses the 2025 handshake.
 * @param options - Headers and URL.
 * @returns A connected client. Close it when done.
 */
export async function connectInProcess(
  target: FetchTarget,
  era: ProtocolEra,
  options: ConnectOptions = {},
): Promise<Client> {
  const isModern = era === ProtocolEra.Modern;
  const mode = isModern ? { pin: MODERN_PROTOCOL_VERSION } : 'legacy';
  const client = new Client(CLIENT_INFO, { versionNegotiation: { mode } });
  const transport = new StreamableHTTPClientTransport(new URL(options.url ?? TEST_URL), {
    fetch: (url, init) => target.fetch(new Request(url, init)),
    requestInit: { headers: options.headers },
  });
  await client.connect(transport);
  return client;
}

/**
 * Connects a client on the 2026-07-28 revision.
 *
 * @param target - The handler.
 * @param options - Headers and URL.
 * @returns A connected client.
 */
export function connectModern(target: FetchTarget, options?: ConnectOptions): Promise<Client> {
  return connectInProcess(target, ProtocolEra.Modern, options);
}

/**
 * The old name for `connectModern`.
 *
 * @deprecated Use `connectModern`, which names the era as `ProtocolEra.Modern` does.
 */
export const connectLatest = connectModern;

/**
 * Connects a client through the 2025-era `initialize` handshake.
 *
 * @param target - The handler.
 * @param options - Headers and URL.
 * @returns A connected client.
 */
export function connectLegacy(target: FetchTarget, options?: ConnectOptions): Promise<Client> {
  return connectInProcess(target, ProtocolEra.Legacy, options);
}

/** Both eras, for `for (const [era, connect] of BOTH_ERAS)` over one suite. */
export const BOTH_ERAS = [
  [ProtocolEra.Modern, connectModern],
  [ProtocolEra.Legacy, connectLegacy],
] as const;
