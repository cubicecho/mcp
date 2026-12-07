import { isLegacyRequest } from '@modelcontextprotocol/server';
import type { NodeRequest } from './handler.ts';

/** The 2026-07-28 request that asks a server what it is: its protocol versions, capabilities and name. */
const DISCOVER_METHOD = 'server/discover';

/** The only HTTP method a `server/discover` request comes in on. */
const POST = 'POST';

/** Where a rebuilt request points; the SDK reads only its method, headers and body. */
const PLACEHOLDER_ORIGIN = 'http://mcp-host';

/**
 * Whether a parsed body asks only for `server/discover`.
 *
 * @param body - The parsed body.
 * @returns true for a single JSON-RPC request to `server/discover`, and never for a batch.
 */
export function isDiscoverRequest(body: unknown): boolean {
  const isObject = typeof body === 'object' && body !== null && Array.isArray(body) === false;
  return isObject && 'method' in body && body.method === DISCOVER_METHOD;
}

/**
 * Whether a key check should let a request through without a key: a single 2026-07-28 `server/discover` POST.
 * mDNS sends clients to the server to ask what it is before they hold a key, and the answer is only what the server
 * declares (versions, capabilities, name, `instructions`), so keep anything private out of those.
 *
 * @param req - The request, with `body` already parsed (`express.json()` ran first).
 * @returns true only for that request; a 2025-era one, a batch, a GET or an unparsed body is false.
 */
export async function isKeylessDiscover(req: NodeRequest): Promise<boolean> {
  const isCandidate = req.method?.toUpperCase() === POST && isDiscoverRequest(req.body);
  if (isCandidate === false) {
    return false;
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') {
      headers.set(name, value);
    }
  }
  const asked = new Request(new URL(req.url ?? '/', PLACEHOLDER_ORIGIN), { method: POST, headers });
  return (await isLegacyRequest(asked, req.body)) === false;
}
