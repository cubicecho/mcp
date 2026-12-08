import { randomUUID } from 'node:crypto';
import type { McpHandlerRequestOptions, McpServerFactory, Server } from '@modelcontextprotocol/server';
import { isInitializeRequest, McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { ProtocolEra } from '../core/consts.ts';
import type { LegacySessionSettings } from '../core/defaults.ts';
import type { HostRequestContext } from '../server/factory.ts';
import { BoundedEventStore } from './event-store.ts';

/** The open 2025-era sessions of one HTTP handler, as `handler.sessions`. */
export interface LegacySessions {
  /**
   * Open 2025 sessions' ids.
   *
   * @returns The ids, in the order the sessions opened.
   */
  ids(): string[];
  /**
   * The server instance serving a session: what the factory returned for it.
   *
   * @param id - The session id.
   * @returns The instance, or `undefined` once the session has closed (or when the factory returned a
   *   low-level `Server`, which has no `McpServer` to give).
   */
  server(id: string): McpServer | undefined;
  /**
   * Waits for the session's client to hold its GET stream open, which is where notifications and
   * server-to-client requests sent outside a request reach it.
   *
   * @param id - The session id.
   * @param timeoutMs - How long to wait.
   * @returns `true` once the stream is open, `false` after `timeoutMs` or when the session closes or is unknown.
   */
  waitForStream(id: string, timeoutMs: number): Promise<boolean>;
  /**
   * Listens for sessions closing: by DELETE, idle timeout, the transport closing, `close(id)` or `handler.close()`.
   *
   * @param listener - Called with the id after the session has closed.
   * @returns Stops listening.
   */
  onClose(listener: (id: string) => void): () => void;
  /**
   * Closes one session. Its client's next request is answered 404.
   *
   * @param id - The session id.
   * @returns When it has closed. An unknown id resolves at once.
   */
  close(id: string): Promise<void>;
}

/** A list whose change every open session is told about. */
export type ListKind = 'tools' | 'prompts' | 'resources';

/** The sessioned 2025-era leg of the HTTP handler. */
export interface LegacySessionLeg {
  /** The sessions, for the app. */
  readonly sessions: LegacySessions;
  /**
   * Serves one 2025-era request: an `initialize` without a session id opens a session, anything else goes to
   * the session its `Mcp-Session-Id` names.
   *
   * @param request - The request, classified legacy by `isLegacyRequest`.
   * @param options - `authInfo` and a pre-parsed body.
   * @returns The response.
   */
  fetch(request: Request, options?: McpHandlerRequestOptions): Promise<Response>;
  /**
   * Sends `notifications/<kind>/list_changed` to every open session.
   *
   * @param kind - The list that changed.
   */
  listChanged(kind: ListKind): void;
  /**
   * Closes every open session.
   *
   * @returns When they have closed.
   */
  closeAll(): Promise<void>;
}

/** The handler settings the leg reads. */
export interface LegacySessionLegSettings {
  /** The session tunables. */
  legacySessions: LegacySessionSettings;
  /** SSE keep-alive interval, as for the modern leg. */
  keepAliveMs: number;
  /** The largest POST body a session's transport reads itself. */
  maxRequestBodyBytes: number;
}

/** One open (or opening) session. */
interface Session {
  readonly id: string;
  readonly instance: McpServer | Server;
  readonly transport: WebStandardStreamableHTTPServerTransport;
  /** Requests being handled plus streamed responses still open; the idle timer runs only at 0. */
  active: number;
  /** Open GET streams. */
  streams: number;
  idleTimer: ReturnType<typeof setTimeout> | undefined;
  /** `waitForStream` callers, told `true` when a GET stream opens and `false` when the session closes. */
  readonly streamWaiters: Set<(isOpen: boolean) => void>;
}

/**
 * A JSON-RPC error response with no request id, as the SDK's transports answer an HTTP-level refusal.
 *
 * @param status - The HTTP status.
 * @param code - The JSON-RPC error code.
 * @param message - The error message.
 * @returns The response.
 */
function errorResponse(status: number, code: number, message: string): Response {
  return Response.json({ jsonrpc: '2.0', error: { code, message }, id: null }, { status });
}

/**
 * Whether a POST carries the `initialize` request.
 *
 * @param request - The request; its body is read from a clone.
 * @param parsedBody - The body, when a parser already read it.
 * @returns `true` for an `initialize`, alone or in a batch.
 */
async function carriesInitialize(request: Request, parsedBody: unknown): Promise<boolean> {
  if (request.method !== 'POST') {
    return false;
  }
  let body = parsedBody;
  if (body === undefined) {
    try {
      body = JSON.parse(await request.clone().text());
    } catch {
      return false;
    }
  }
  const messages: unknown[] = Array.isArray(body) ? body : [body];
  return messages.some((message) => isInitializeRequest(message));
}

/**
 * Builds the sessioned 2025-era leg: one factory instance per session, connected to a stateful streamable
 * HTTP transport, so the SDK's 2025 codec, the GET stream and resumption all apply.
 *
 * @param factory - The server factory; `register` gets `era: 'legacy'` and `session: { id }`.
 * @param settings - The handler's settings.
 * @param onerror - Told about a factory that throws, and about a list change a session couldn't be sent.
 * @returns The leg.
 */
export function createLegacySessionLeg(
  factory: McpServerFactory,
  settings: LegacySessionLegSettings,
  onerror?: (error: Error) => void,
): LegacySessionLeg {
  const { maxSessions, idleTimeoutMs, maxEventsPerSession } = settings.legacySessions;
  const open = new Map<string, Session>();
  const closeListeners = new Set<(id: string) => void>();
  let opening = 0;

  const report = (error: unknown): void => {
    onerror?.(error instanceof Error ? error : new Error(String(error)));
  };

  const closeSession = async (id: string): Promise<void> => {
    await open.get(id)?.instance.close();
  };

  const settle = (session: Session): void => {
    const isIdle = session.active === 0 && idleTimeoutMs > 0 && open.get(session.id) === session;
    if (isIdle) {
      clearTimeout(session.idleTimer);
      session.idleTimer = setTimeout(() => void closeSession(session.id).catch(report), idleTimeoutMs);
      session.idleTimer.unref();
    }
  };

  const dropped = (session: Session): void => {
    clearTimeout(session.idleTimer);
    if (open.get(session.id) !== session) {
      return;
    }
    open.delete(session.id);
    for (const waiter of session.streamWaiters) {
      waiter(false);
    }
    session.streamWaiters.clear();
    for (const listener of closeListeners) {
      try {
        listener(session.id);
      } catch (error) {
        report(error);
      }
    }
  };

  /**
   * Counts a streamed response as activity until its body ends or the client cancels it.
   *
   * @param session - The session it belongs to.
   * @param body - The response body.
   * @param isGetStream - Whether it is the session's GET stream.
   * @returns A body that reads through to the original.
   */
  const tracked = (session: Session, body: ReadableStream<Uint8Array>, isGetStream: boolean): ReadableStream => {
    session.active += 1;
    if (isGetStream) {
      session.streams += 1;
      for (const waiter of session.streamWaiters) {
        waiter(true);
      }
      session.streamWaiters.clear();
    }
    let isEnded = false;
    const end = (): void => {
      if (isEnded) {
        return;
      }
      isEnded = true;
      session.active -= 1;
      if (isGetStream) {
        session.streams -= 1;
      }
      settle(session);
    };
    const reader = body.getReader();
    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            end();
            controller.close();
            return;
          }
          controller.enqueue(value);
        } catch (error) {
          end();
          controller.error(error);
        }
      },
      async cancel(reason) {
        end();
        await reader.cancel(reason);
      },
    });
  };

  const serveOn = async (session: Session, request: Request, options: McpHandlerRequestOptions): Promise<Response> => {
    session.active += 1;
    clearTimeout(session.idleTimer);
    try {
      const response = await session.transport.handleRequest(request, {
        parsedBody: options.parsedBody,
        authInfo: options.authInfo,
      });
      const isStream = response.headers.get('content-type')?.includes('text/event-stream') === true;
      if (response.body === null || isStream === false) {
        return response;
      }
      const body = tracked(session, response.body, request.method === 'GET');
      return new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    } finally {
      session.active -= 1;
      settle(session);
    }
  };

  const openSession = async (request: Request, options: McpHandlerRequestOptions): Promise<Response> => {
    if (open.size + opening >= maxSessions) {
      return errorResponse(503, -32000, 'Service Unavailable: too many sessions');
    }
    opening += 1;
    try {
      const id = randomUUID();
      const context: HostRequestContext = {
        era: ProtocolEra.Legacy,
        authInfo: options.authInfo,
        requestInfo: request,
        session: { id },
      };
      let instance: McpServer | Server;
      try {
        instance = await factory(context);
      } catch (error) {
        report(error);
        return errorResponse(500, -32603, 'Internal server error');
      }
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: () => id,
        eventStore: maxEventsPerSession > 0 ? new BoundedEventStore(maxEventsPerSession) : undefined,
        keepAliveMs: settings.keepAliveMs,
        maxRequestBodySize: settings.maxRequestBodyBytes,
        onsessioninitialized: () => {
          open.set(id, session);
        },
      });
      const session: Session = {
        id,
        instance,
        transport,
        active: 0,
        streams: 0,
        idleTimer: undefined,
        streamWaiters: new Set(),
      };
      // Set before `connect`, which chains it ahead of the protocol's own close handling.
      transport.onclose = () => dropped(session);
      await instance.connect(transport);
      const response = await serveOn(session, request, options);
      const isOpen = open.get(id) === session;
      if (isOpen === false) {
        await instance.close();
      }
      return response;
    } finally {
      opening -= 1;
    }
  };

  const sessions: LegacySessions = {
    ids: () => [...open.keys()],
    server: (id) => {
      const instance = open.get(id)?.instance;
      return instance instanceof McpServer ? instance : undefined;
    },
    waitForStream: (id, timeoutMs) => {
      const session = open.get(id);
      if (session === undefined) {
        return Promise.resolve(false);
      }
      if (session.streams > 0) {
        return Promise.resolve(true);
      }
      return new Promise((resolve) => {
        const waiter = (isOpen: boolean): void => {
          clearTimeout(timer);
          session.streamWaiters.delete(waiter);
          resolve(isOpen);
        };
        const timer = setTimeout(() => waiter(false), timeoutMs);
        session.streamWaiters.add(waiter);
      });
    },
    onClose: (listener) => {
      const wrapped = (id: string): void => listener(id);
      closeListeners.add(wrapped);
      return () => {
        closeListeners.delete(wrapped);
      };
    },
    close: closeSession,
  };

  return {
    sessions,
    fetch: async (request, options = {}) => {
      const id = request.headers.get('mcp-session-id');
      if (id !== null) {
        const session = open.get(id);
        if (session === undefined) {
          return errorResponse(404, -32001, 'Session not found');
        }
        return serveOn(session, request, options);
      }
      const isInitialize = await carriesInitialize(request, options.parsedBody);
      if (isInitialize === false) {
        return errorResponse(400, -32000, 'Bad Request: Mcp-Session-Id header is required');
      }
      return openSession(request, options);
    },
    listChanged: (kind) => {
      for (const { instance } of open.values()) {
        const server = instance instanceof McpServer ? instance.server : instance;
        const sent =
          kind === 'tools'
            ? server.sendToolListChanged()
            : kind === 'prompts'
              ? server.sendPromptListChanged()
              : server.sendResourceListChanged();
        sent.catch(report);
      }
    },
    closeAll: async () => {
      await Promise.all([...open.keys()].map(closeSession));
    },
  };
}
