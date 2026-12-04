import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHttpHandler, type NodeRequest } from './http.ts';
import { createMcpServer } from './server.ts';
import { connectLatest, connectLegacy } from './testing/index.ts';

const factory = createMcpServer({
  name: 'http',
  version: '1.0.0',
  register(server) {
    server.registerTool('ping', {}, async () => ({ content: [{ type: 'text', text: 'pong' }] }));
  },
});

/**
 * Reads a request body as JSON, as `express.json()` does before the handler runs.
 *
 * @param req - The request.
 * @returns The parsed body, or `undefined` for an empty one.
 */
async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw === '' ? undefined : JSON.parse(raw);
}

describe('createMcpHttpHandler behind a body parser, over real HTTP', () => {
  const handler = createMcpHttpHandler(factory);
  let server: Server;
  let url: URL;

  before(async () => {
    server = createServer(async (req: NodeRequest & IncomingMessage, res) => {
      req.body = await readJson(req);
      await handler(req, res);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  });

  after(async () => {
    await handler.close();
    await new Promise((resolve) => server.close(resolve));
  });

  for (const mode of ['auto', 'legacy'] as const) {
    test(`serves a ${mode} client from the pre-parsed body`, async () => {
      const client = new Client({ name: 'http-test', version: '1.0.0' }, { versionNegotiation: { mode } });
      await client.connect(new StreamableHTTPClientTransport(url));
      assert.deepEqual((await client.callTool({ name: 'ping' })).content, [{ type: 'text', text: 'pong' }]);
      await client.close();
    });
  }
});

describe('createMcpHttpHandler settings', () => {
  test('answers 413 to a body over maxRequestBodyBytes', async () => {
    const handler = createMcpHttpHandler(factory, { maxRequestBodyBytes: 64 });
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { pad: 'x'.repeat(128) } });
    const response = await handler.fetch(
      new Request('http://mcp.test/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
        body,
      }),
    );
    assert.equal(response.status, 413);
    await handler.close();
  });

  test("legacy: 'reject' serves modern clients and refuses 2025-era ones", async () => {
    const handler = createMcpHttpHandler(factory, { legacy: 'reject' });
    const modern = await connectLatest(handler);
    assert.equal(modern.getProtocolEra(), 'modern');
    await modern.close();
    await assert.rejects(connectLegacy(handler));
    await handler.close();
  });
});

describe('register sees the Node request', () => {
  const seen: unknown[] = [];
  const handler = createMcpHttpHandler(
    createMcpServer({
      name: 'node-request',
      version: '1.0.0',
      register(server, request) {
        seen.push(request.nodeRequest);
        server.registerTool('ping', {}, async () => ({ content: [{ type: 'text', text: 'pong' }] }));
      },
    }),
  );
  const served: unknown[] = [];
  let server: Server;
  let url: URL;

  before(async () => {
    server = createServer(async (req: NodeRequest & IncomingMessage, res) => {
      req.body = await readJson(req);
      served.push(req);
      await handler(req, res);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
  });

  after(async () => {
    await handler.close();
    await new Promise((resolve) => server.close(resolve));
  });

  test('the same object the framework handed the handler, on the Node face', async () => {
    const client = new Client({ name: 'http-test', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
    await client.connect(new StreamableHTTPClientTransport(url));
    await client.callTool({ name: 'ping' });
    await client.close();
    const isKnown = seen.length > 0 && seen.every((request) => served.includes(request));
    assert.ok(isKnown);
  });

  test('nothing through fetch', async () => {
    seen.length = 0;
    const client = await connectLatest(handler);
    await client.callTool({ name: 'ping' });
    await client.close();
    assert.ok(seen.length > 0);
    assert.ok(seen.every((request) => request === undefined));
  });
});
