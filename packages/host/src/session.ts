import type { ServerContext } from '@modelcontextprotocol/server';
import type { McpExtension } from './extension.ts';

/**
 * The session extension's id, and the `_meta` key a client names a request's session under:
 * `_meta["com.cubicecho/session"] = { id }`.
 */
export const SESSION_EXTENSION_ID = 'com.cubicecho/session';

/** What a client sends under `SESSION_EXTENSION_ID` in a request's `_meta`. */
export interface SessionMeta {
  /** The session: an opaque id the host chose, 1 to 255 printable characters without spaces. */
  id: string;
}

/** A usable session id: 1 to 255 printable ASCII characters, none of them a space. */
const SESSION_ID = /^[\x21-\x7e]{1,255}$/;

/**
 * The session extension. A server that installs it asks clients to name, on each request, the session
 * (the host app's conversation) the request belongs to; a client sends it to no other server.
 *
 * The session only groups requests. It is never authorization, and it must not change what the
 * server lists. Read it in a tool with `sessionOf(ctx)`.
 */
export const sessionExtension: McpExtension = {
  id: SESSION_EXTENSION_ID,
  setup() {
    // Advertising `{}` is the whole server side: the client decides from it whether to send the session.
  },
};

/**
 * Reads the session a request names, for a server that installed `sessionExtension`.
 *
 * A missing or malformed value reads as no session, never as an error: the session only groups
 * requests, so a bad one is ignored rather than refused.
 *
 * @param ctx - The tool callback's (or request handler's) context.
 * @returns The session id, trimmed, or `null`.
 */
export function sessionOf(ctx: ServerContext): string | null {
  const named: unknown = ctx.mcpReq._meta?.[SESSION_EXTENSION_ID];
  const isObject = typeof named === 'object' && named !== null;
  const id: unknown = isObject && 'id' in named ? named.id : undefined;
  const trimmed = typeof id === 'string' ? id.trim() : '';
  return SESSION_ID.test(trimmed) ? trimmed : null;
}
