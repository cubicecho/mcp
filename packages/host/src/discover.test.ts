import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isDiscoverRequest, isKeylessDiscover } from './http/discover.ts';
import type { NodeRequest } from './http/handler.ts';
import { modernRequest } from './test-helpers.ts';

const { headers: MODERN_HEADERS, body: discover } = modernRequest('server/discover');

/**
 * A request as Express hands it on, after `express.json()`.
 *
 * @param overrides - What differs from a 2026-era `server/discover` POST.
 * @returns The request.
 */
function requestOf(overrides: Partial<NodeRequest>): NodeRequest {
  return { method: 'POST', url: '/mcp', headers: MODERN_HEADERS, body: discover, ...overrides } as NodeRequest;
}

describe('isDiscoverRequest', () => {
  test('is true only for a single server/discover request', () => {
    assert.equal(isDiscoverRequest(discover), true);
    assert.equal(isDiscoverRequest({ ...discover, method: 'tools/list' }), false);
    assert.equal(isDiscoverRequest([discover]), false);
    assert.equal(isDiscoverRequest(undefined), false);
  });
});

describe('isKeylessDiscover', () => {
  test('lets a 2026-era server/discover POST through', async () => {
    assert.equal(await isKeylessDiscover(requestOf({})), true);
  });

  test('refuses every other request', async () => {
    const refused: Array<[string, Partial<NodeRequest>]> = [
      ['another method', modernRequest('tools/list')],
      ['a batch', { body: [discover] }],
      ['a GET', { method: 'GET', body: undefined }],
      ['an unparsed body', { body: undefined }],
      [
        'a 2025-era request',
        { body: { jsonrpc: '2.0', id: 1, method: 'server/discover' }, headers: { 'content-type': 'application/json' } },
      ],
    ];
    for (const [name, overrides] of refused) {
      assert.equal(await isKeylessDiscover(requestOf(overrides)), false, name);
    }
  });
});
