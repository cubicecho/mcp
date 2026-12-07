import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { MODERN_PROTOCOL_VERSION } from './consts.ts';
import { isKeylessDiscover } from './discover.ts';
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

/** A real HTTP server on a free local port. */
interface Listening {
  /** Its `/mcp` URL. */
  url: URL;
  /**
   * Stops listening.
   *
   * @returns When the server has closed.
   */
  close(): Promise<void>;
}

/**
 * Listens on a free local port and parses each JSON body, as `express.json()` does, before `serve` runs.
 *
 * @param serve - Answers the request once its body is parsed.
 * @returns The URL and a way to stop.
 */
async function listenBehindBodyParser(
  serve: (req: NodeRequest & IncomingMessage, res: ServerResponse) => Promise<void>,
): Promise<Listening> {
  const server = createServer(async (req: NodeRequest & IncomingMessage, res) => {
    req.body = await readJson(req);
    await serve(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: new URL(`http://127.0.0.1:${port}/mcp`),
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

describe('createMcpHttpHandler behind a body parser, over real HTTP', () => {
  const handler = createMcpHttpHandler(factory);
  let listening: Listening;

  before(async () => {
    listening = await listenBehindBodyParser(handler);
  });

  after(async () => {
    await handler.close();
    await listening.close();
  });

  for (const mode of ['auto', 'legacy'] as const) {
    test(`serves a ${mode} client from the pre-parsed body`, async () => {
      const client = new Client({ name: 'http-test', version: '1.0.0' }, { versionNegotiation: { mode } });
      await client.connect(new StreamableHTTPClientTransport(listening.url));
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
  let listening: Listening;

  before(async () => {
    listening = await listenBehindBodyParser(async (req, res) => {
      served.push(req);
      await handler(req, res);
    });
  });

  after(async () => {
    await handler.close();
    await listening.close();
  });

  beforeEach(() => {
    seen.length = 0;
    served.length = 0;
  });

  test('the same object the framework handed the handler, on the Node face', async () => {
    const client = new Client({ name: 'http-test', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
    await client.connect(new StreamableHTTPClientTransport(listening.url));
    await client.callTool({ name: 'ping' });
    await client.close();
    const isKnown = seen.length > 0 && seen.every((request) => served.includes(request));
    assert.ok(isKnown);
  });

  test('nothing through fetch', async () => {
    const client = await connectLatest(handler);
    await client.callTool({ name: 'ping' });
    await client.close();
    assert.ok(seen.length > 0);
    assert.ok(seen.every((request) => request === undefined));
  });
});

describe('a key check that lets isKeylessDiscover through, over real HTTP', () => {
  const handler = createMcpHttpHandler(factory);
  let listening: Listening;

  before(async () => {
    listening = await listenBehindBodyParser(async (req, res) => {
      const isAllowed = req.headers['x-api-key'] === 'k' || (await isKeylessDiscover(req));
      if (isAllowed === false) {
        res.writeHead(401, { 'content-type': 'application/json' }).end('{}');
        return;
      }
      await handler(req, res);
    });
  });

  after(async () => {
    await handler.close();
    await listening.close();
  });

  /**
   * POSTs one 2026-era request without a key.
   *
   * @param method - The JSON-RPC method.
   * @returns The response.
   */
  function post(method: string): Promise<Response> {
    const meta = {
      'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION,
      'io.modelcontextprotocol/clientInfo': { name: 'http-test', version: '1.0.0' },
      'io.modelcontextprotocol/clientCapabilities': {},
    };
    return fetch(listening.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': MODERN_PROTOCOL_VERSION,
        'mcp-method': method,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: { _meta: meta } }),
    });
  }

  test('answers server/discover without a key', async () => {
    const response = await post('server/discover');
    assert.equal(response.status, 200);
    const answer = (await response.json()) as { result: { _meta: Record<string, { name: string }> } };
    assert.equal(answer.result._meta['io.modelcontextprotocol/serverInfo']?.name, 'http');
  });

  test('refuses a tool listing without a key', async () => {
    assert.equal((await post('tools/list')).status, 401);
  });

  test('serves a client that sends the key', async () => {
    const client = new Client({ name: 'http-test', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } });
    await client.connect(
      new StreamableHTTPClientTransport(listening.url, { requestInit: { headers: { 'x-api-key': 'k' } } }),
    );
    assert.deepEqual((await client.callTool({ name: 'ping' })).content, [{ type: 'text', text: 'pong' }]);
    await client.close();
  });
});
