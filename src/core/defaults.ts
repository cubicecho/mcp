import { LegacyServing, ResponseMode } from './consts.ts';

/** The tunables of 2025-era sessions, used when `legacy` is `sessions`. */
export interface LegacySessionSettings {
  /** Open sessions one handler allows. An `initialize` past it is refused with HTTP 503. */
  maxSessions: number;
  /** A session with no request in flight and no open GET stream is closed after this many milliseconds. 0 never. */
  idleTimeoutMs: number;
  /** Messages each session keeps for `Last-Event-ID` resumption, oldest dropped first. 0 turns resumption off. */
  maxEventsPerSession: number;
}

/** The HTTP handler's tunables. */
export interface HttpHostSettings {
  /**
   * Whether and how 2025-era clients are served. `stateless` serves them per request; `reject` refuses them;
   * `sessions` serves each from one instance for the life of its `Mcp-Session-Id`.
   */
  legacy: LegacyServing;
  /** The response shape for 2026-era exchanges. */
  responseMode: ResponseMode;
  /** The largest POST body read, in bytes. A larger one is answered 413 before anything is parsed. */
  maxRequestBodyBytes: number;
  /** Interval between SSE keep-alive comments, in milliseconds. 0 turns them off. */
  keepAliveMs: number;
  /** Open `subscriptions/listen` streams one handler allows before refusing another. */
  maxSubscriptions: number;
  /** 2025-era sessions, when `legacy` is `sessions`. */
  legacySessions: LegacySessionSettings;
}

/** The HTTP handler's settings; override members with `createMcpHttpHandler`'s second argument. */
export const HTTP_HOST_DEFAULTS: Readonly<HttpHostSettings> = Object.freeze({
  legacy: LegacyServing.Stateless,
  responseMode: ResponseMode.Auto,
  maxRequestBodyBytes: 4_194_304,
  keepAliveMs: 15_000,
  maxSubscriptions: 1024,
  legacySessions: Object.freeze({
    maxSessions: 1024,
    idleTimeoutMs: 30 * 60_000,
    maxEventsPerSession: 1000,
  }),
});
