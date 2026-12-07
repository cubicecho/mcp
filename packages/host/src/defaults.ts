import { LegacyServing, ResponseMode } from './consts.ts';

/** The HTTP handler's tunables. */
export interface HttpHostSettings {
  /** Whether 2025-era clients are served. `stateless` serves them per request; `reject` refuses them. */
  legacy: LegacyServing;
  /** The response shape for 2026-era exchanges. */
  responseMode: ResponseMode;
  /** The largest POST body read, in bytes. A larger one is answered 413 before anything is parsed. */
  maxRequestBodyBytes: number;
  /** Interval between SSE keep-alive comments, in milliseconds. 0 turns them off. */
  keepAliveMs: number;
  /** Open `subscriptions/listen` streams one handler allows before refusing another. */
  maxSubscriptions: number;
}

/** The HTTP handler's settings; override members with `createMcpHttpHandler`'s second argument. */
export const HTTP_HOST_DEFAULTS: Readonly<HttpHostSettings> = Object.freeze({
  legacy: LegacyServing.Stateless,
  responseMode: ResponseMode.Auto,
  maxRequestBodyBytes: 4_194_304,
  keepAliveMs: 15_000,
  maxSubscriptions: 1024,
});
