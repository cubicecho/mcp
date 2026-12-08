import { AsyncLocalStorage } from 'node:async_hooks';
import { toNodeHandler } from '@modelcontextprotocol/node';
import type { McpHandlerRequestOptions, McpHttpHandler, McpServerFactory } from '@modelcontextprotocol/server';
import { createMcpHandler, isLegacyRequest } from '@modelcontextprotocol/server';
import { LegacyServing } from '../core/consts.ts';
import { HTTP_HOST_DEFAULTS, type HttpHostSettings, type LegacySessionSettings } from '../core/defaults.ts';
import { createLegacySessionLeg, type LegacySessions } from './legacy-sessions.ts';

/** The Node request the handler reads: `node:http`'s, or Express's with `body` already parsed. */
export type NodeRequest = Parameters<ReturnType<typeof toNodeHandler>>[0] & { body?: unknown };

/** The Node response the handler writes. */
export type NodeResponse = Parameters<ReturnType<typeof toNodeHandler>>[1];

/** The Node request being served, for the factory: the SDK hands it only a web `Request` rebuilt from headers. */
const nodeRequests = new AsyncLocalStorage<NodeRequest>();

/**
 * The Node request the HTTP handler is serving, with what the framework attached (`req.ip`, `req.user`).
 * `createMcpServer` passes it to `register` as `request.nodeRequest`; a hand-written factory calls this.
 *
 * @returns The request, or `undefined` outside the Node face (`fetch`, stdio).
 */
export function currentNodeRequest(): NodeRequest | undefined {
  return nodeRequests.getStore();
}

/**
 * The `/mcp` handler: call it as `(req, res)` from Express (`app.all('/mcp', handler)`) or `node:http`,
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
  /** The same handler for a web `Request`. */
  readonly fetch: McpHttpHandler['fetch'];
  /**
   * Publishes list and resource changes to open `subscriptions/listen` streams. The three list changes also
   * reach every open 2025-era session; `resourceUpdated` doesn't, since a 2025 client subscribes per session
   * through the app's own `resources/subscribe` handler (reach one with `sessions.server(id)`).
   */
  readonly notify: McpHttpHandler['notify'];
  /** The open 2025-era sessions. Empty unless `legacy` is `sessions`. */
  readonly sessions: LegacySessions;
  /**
   * Ends in-flight 2026-era exchanges and closes every 2025-era session. Call it on shutdown, before closing
   * what the tools use.
   *
   * @returns When they have ended.
   */
  close(): Promise<void>;
}

/**
 * Builds the HTTP handler for a server. 2026-07-28 clients are served per request; 2025-era clients
 * are served statelessly from the same factory, in sessions with `legacy: 'sessions'`, or not at all with
 * `legacy: 'reject'`.
 *
 * @param factory - From `createMcpServer`.
 * @param overrides - Settings that differ from `HTTP_HOST_DEFAULTS`; `legacySessions` may name only some members.
 * @param onerror - Told about failures the client only sees as a 500.
 * @returns The handler, to mount on all methods of one path.
 */
export function createMcpHttpHandler(
  factory: McpServerFactory,
  overrides: Partial<Omit<HttpHostSettings, 'legacySessions'>> & {
    legacySessions?: Partial<LegacySessionSettings>;
  } = {},
  onerror?: (error: Error) => void,
): McpHostHandler {
  const settings: HttpHostSettings = {
    ...HTTP_HOST_DEFAULTS,
    ...overrides,
    legacySessions: { ...HTTP_HOST_DEFAULTS.legacySessions, ...overrides.legacySessions },
  };
  const hasSessions = settings.legacy === LegacyServing.Sessions;
  // With sessions, 2025 traffic never reaches the SDK handler: it is routed to the sessioned leg first.
  const handler = createMcpHandler(factory, {
    legacy: settings.legacy === LegacyServing.Stateless ? LegacyServing.Stateless : LegacyServing.Reject,
    responseMode: settings.responseMode,
    keepAliveMs: settings.keepAliveMs,
    maxSubscriptions: settings.maxSubscriptions,
    maxRequestBodySize: settings.maxRequestBodyBytes,
    onerror,
  });
  const legacy = createLegacySessionLeg(factory, settings, onerror);
  const fetch = async (request: Request, options?: McpHandlerRequestOptions): Promise<Response> => {
    const maxRequestBodySize = settings.maxRequestBodyBytes;
    const isLegacy = hasSessions && (await isLegacyRequest(request, options?.parsedBody, { maxRequestBodySize }));
    return isLegacy ? legacy.fetch(request, options) : handler.fetch(request, options);
  };
  const notify: McpHttpHandler['notify'] = {
    toolsChanged: () => {
      handler.notify.toolsChanged();
      legacy.listChanged('tools');
    },
    promptsChanged: () => {
      handler.notify.promptsChanged();
      legacy.listChanged('prompts');
    },
    resourcesChanged: () => {
      handler.notify.resourcesChanged();
      legacy.listChanged('resources');
    },
    resourceUpdated: (uri) => handler.notify.resourceUpdated(uri),
  };
  const close = async (): Promise<void> => {
    await Promise.all([handler.close(), legacy.closeAll()]);
  };
  const nodeHandler = toNodeHandler({ fetch }, { onerror, maxRequestBodySize: settings.maxRequestBodyBytes });
  // Express calls a handler with `next` third, which toNodeHandler would read as the parsed body.
  const serve = (req: NodeRequest, res: NodeResponse): Promise<void> =>
    nodeRequests.run(req, () => nodeHandler(req, res, req.body));
  return Object.assign(serve, { fetch, notify, sessions: legacy.sessions, close });
}
