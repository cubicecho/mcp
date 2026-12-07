import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/server';
import { MODERN_PROTOCOL_VERSION, ProtocolEra } from './core/consts.ts';
import { createMcpHttpHandler } from './http/handler.ts';
import { SUPPORTED_PROTOCOL_VERSIONS } from './protocol/versions.ts';
import { createMcpServer } from './server/factory.ts';
import { connectLatest, connectLegacy, connectModern } from './testing.ts';

const handler = createMcpHttpHandler(createMcpServer({ name: 'versions', version: '1.0.0', register() {} }));

describe('protocol versions', () => {
  test('connects a client pinned to MODERN_PROTOCOL_VERSION', async () => {
    const client = await connectModern(handler);
    assert.equal(client.getProtocolEra(), ProtocolEra.Modern);
    assert.equal(client.getNegotiatedProtocolVersion(), MODERN_PROTOCOL_VERSION);
    await client.close();
  });

  test("negotiates the SDK's latest 2025-era revision with a legacy client", async () => {
    const client = await connectLegacy(handler);
    assert.equal(client.getProtocolEra(), ProtocolEra.Legacy);
    assert.equal(client.getNegotiatedProtocolVersion(), LATEST_PROTOCOL_VERSION);
    await client.close();
  });

  test('lists the modern revision first in SUPPORTED_PROTOCOL_VERSIONS, then the legacy ones', () => {
    assert.equal(SUPPORTED_PROTOCOL_VERSIONS[0], MODERN_PROTOCOL_VERSION);
    assert.ok(SUPPORTED_PROTOCOL_VERSIONS.includes(LATEST_PROTOCOL_VERSION));
  });
});

describe('the package entry', () => {
  test('re-exports the spec type guards a server needs without naming the SDK', async () => {
    const host = await import('./index.ts');
    assert.equal(host.isSpecType.ElicitResult({ action: 'decline' }), true);
    assert.equal(host.isSpecType.ElicitResult({ action: 'maybe' }), false);
    assert.equal(host.isJSONRPCResultResponse({ jsonrpc: '2.0', id: 1, result: {} }), true);
  });

  test('re-exports the SDK error classes, so an app keeps its JSON-RPC codes', async () => {
    const host = await import('./index.ts');
    const error = new host.ProtocolError(host.ProtocolErrorCode.InvalidParams, 'no such folder');
    assert.equal(error.code, -32602);
    assert.equal(typeof host.SdkHttpError, 'function');
    assert.equal(typeof host.SdkErrorCode, 'object');
  });

  test('re-exports fromJsonSchema, for a tool whose input schema arrives at run time', async () => {
    const host = await import('./index.ts');
    const schema = host.fromJsonSchema({ type: 'object', properties: { q: { type: 'string' } } });
    assert.equal(typeof schema['~standard'].validate, 'function');
  });
});

describe('connectLatest', () => {
  test('still connects, as the deprecated name for connectModern', () => {
    assert.equal(connectLatest, connectModern);
  });
});
