/**
 * The 2026-07-28 protocol revision: the first that is served per request, with no `initialize`.
 *
 * The only protocol date written in this repo's source. SDK 2.4 speaks this revision but doesn't export
 * it (its `SUPPORTED_PROTOCOL_VERSIONS` lists only the 2025-era ones), so it lives here, and
 * `protocol/versions.test.ts` checks it against what a real `server/discover` answers. When the SDK exports it,
 * this becomes a re-export.
 */
export const MODERN_PROTOCOL_VERSION = '2026-07-28';

/**
 * How 2025-era traffic is served: per request from the same factory, refused, or in sessions
 * (`Mcp-Session-Id`, the GET stream and `Last-Event-ID` resumption), one instance per session.
 */
export const LegacyServing = { Stateless: 'stateless', Reject: 'reject', Sessions: 'sessions' } as const;
export type LegacyServing = (typeof LegacyServing)[keyof typeof LegacyServing];

/** How a modern exchange's response is shaped: JSON unless something streams first, always SSE, or never SSE. */
export const ResponseMode = { Auto: 'auto', Sse: 'sse', Json: 'json' } as const;
export type ResponseMode = (typeof ResponseMode)[keyof typeof ResponseMode];

/** The protocol era a connection or request is served in. */
export const ProtocolEra = { Modern: 'modern', Legacy: 'legacy' } as const;
export type ProtocolEra = (typeof ProtocolEra)[keyof typeof ProtocolEra];
