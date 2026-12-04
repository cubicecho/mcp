import { toNodeHandler } from '@modelcontextprotocol/node';
import type { McpHttpHandler, McpServerFactory } from '@modelcontextprotocol/server';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { HTTP_HOST_DEFAULTS, type HttpHostSettings } from './defaults.ts';

/** The Node request the handler reads: `node:http`'s, or Express's with `body` already parsed. */
export type NodeRequest = Parameters<ReturnType<typeof toNodeHandler>>[0] & { body?: unknown };

/** The Node response the handler writes. */
export type NodeResponse = Parameters<ReturnType<typeof toNodeHandler>>[1];

/**
 * The `/mcp` door: call it as `(req, res)` from Express (`app.all('/mcp', handler)`) or `node:http`,
 * or use `fetch` where the runtime speaks web `Request`s.
 */
export interface McpHostHandler {
  /**
   * Serves one HTTP request on either protocol era.
   *
   * @param req - The request. When a body parser ran first, its `req.body` is used.
   * @param res - The response.
   * @returns When the response has been written.
   */
  (req: NodeRequest, res: NodeResponse): Promise<void>;
  /** The same door for a web `Request`. */
  readonly fetch: McpHttpHandler['fetch'];
  /** Publishes list and resource changes to open `subscriptions/listen` streams. */
  readonly notify: McpHttpHandler['notify'];
  /**
   * Ends in-flight 2026-era exchanges. Call it on shutdown, before closing what the tools use.
   *
   * @returns When they have ended.
   */
  close(): Promise<void>;
}

/**
 * Builds the HTTP door for a server. 2026-07-28 clients are served per request; 2025-era clients
 * are served statelessly from the same factory unless `legacy: 'reject'`.
 *
 * @param factory - From `createMcpServer`.
 * @param overrides - Settings that differ from `HTTP_HOST_DEFAULTS`.
 * @param onerror - Told about failures the client only sees as a 500.
 * @returns The handler, to mount on all methods of one path.
 */
export function createMcpHttpHandler(
  factory: McpServerFactory,
  overrides: Partial<HttpHostSettings> = {},
  onerror?: (error: Error) => void,
): McpHostHandler {
  const settings = { ...HTTP_HOST_DEFAULTS, ...overrides };
  const handler = createMcpHandler(factory, {
    legacy: settings.legacy,
    responseMode: settings.responseMode,
    keepAliveMs: settings.keepAliveMs,
    maxSubscriptions: settings.maxSubscriptions,
    maxRequestBodySize: settings.maxRequestBodyBytes,
    onerror,
  });
  const nodeHandler = toNodeHandler(handler, { onerror, maxRequestBodySize: settings.maxRequestBodyBytes });
  // Express calls a handler with `next` third, which toNodeHandler would read as the parsed body.
  const serve = (req: NodeRequest, res: NodeResponse): Promise<void> => nodeHandler(req, res, req.body);
  return Object.assign(serve, { fetch: handler.fetch, notify: handler.notify, close: handler.close });
}
