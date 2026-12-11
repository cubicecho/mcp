import assert from 'node:assert/strict';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, describe, test } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { fromJsonSchema } from '@modelcontextprotocol/server';
import { LegacyServing, ProtocolEra } from '../core/consts.ts';
import type { LegacySessionSettings } from '../core/defaults.ts';
import { LEGACY_PROTOCOL_VERSIONS } from '../protocol/versions.ts';
import { createMcpServer, type HostRequestContext } from '../server/factory.ts';
import { BOTH_ERAS, connectLegacy } from '../testing.ts';
import { createMcpHttpHandler, currentNodeRequest, type McpHostHandler, type NodeRequest } from './handler.ts';

const URL_ = 'http://mcp.test/mcp';
const NEWEST_LEGACY = LEGACY_PROTOCOL_VERSIONS[0] ?? '';

/** A JSON Schema whose root is an array, as a GitHub MCP server's tools have. */
const ARRAY_OUTPUT = { type: 'array', items: { type: 'string' } };

const factory = createMcpServer({
  name: 'sessions',
  version: '1.0.0',
  register(server) {
    server.registerTool('ping', {}, async () => ({ content: [{ type: 'text', text: 'pong' }] }));
  },
});

/**
 * A handler serving 2025-era clients in sessions.
 *
 * @param legacySessions - Session settings that differ from the defaults.
 * @returns The handler.
 */
function sessionsHandler(legacySessions: Partial<LegacySessionSettings> = {}) {
  return createMcpHttpHandler(factory, { legacy: LegacyServing.Sessions, legacySessions });
}

/**
 * Sends one raw 2025-era request in-process.
 *
 * @param handler - The handler.
 * @param method - The HTTP method.
 * @param headers - Extra headers.
 * @param body - The JSON body, for a POST.
 * @returns The response.
 */
function send(handler: McpHostHandler, method: string, headers: Record<string, string>, body?: unknown) {
  const accept = method === 'GET' ? 'text/event-stream' : 'application/json, text/event-stream';
  return handler.fetch(
    new Request(URL_, {
      method,
      headers: { 'content-type': 'application/json', accept, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

/**
 * Opens a session by hand: `initialize`, then `notifications/initialized`.
 *
 * @param handler - The handler.
 * @returns The session id.
 */
async function initialize(handler: McpHostHandler): Promise<string> {
  const response = await send(
    handler,
    'POST',
    {},
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: NEWEST_LEGACY, capabilities: {}, clientInfo: { name: 'raw', version: '1.0.0' } },
    },
  );
  assert.equal(response.status, 200);
  await response.text();
  const id = response.headers.get('mcp-session-id');
  assert.ok(id);
  const initialized = await send(handler, 'POST', sessionHeaders(id), {
    jsonrpc: '2.0',
    method: 'notifications/initialized',
  });
  assert.equal(initialized.status, 202);
  return id;
}

/**
 * The headers a 2025 client sends on a session.
 *
 * @param id - The session id.
 * @returns The headers.
 */
function sessionHeaders(id: string): Record<string, string> {
  return { 'mcp-session-id': id, 'mcp-protocol-version': NEWEST_LEGACY };
}

/** One SSE event. */
interface SseEvent {
  id: string | undefined;
  data: unknown;
}

/**
 * Reads SSE events off a stream as they arrive.
 *
 * @param body - The response body.
 * @returns A function that resolves with the next event carrying data, and the reader to cancel.
 */
function sseReader(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const next = async (): Promise<SseEvent> => {
    for (;;) {
      const end = buffer.indexOf('\n\n');
      if (end >= 0) {
        const frame = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const lines = frame.split('\n');
        const id = lines.find((line) => line.startsWith('id: '))?.slice(4);
        const data = lines.find((line) => line.startsWith('data: '))?.slice(6);
        if (data !== undefined && data.trim() !== '') {
          return { id, data: JSON.parse(data) };
        }
        continue;
      }
      const { done, value } = await reader.read();
      if (done) {
        throw new Error('stream ended');
      }
      buffer += decoder.decode(value, { stream: true });
    }
  };
  return { next, reader };
}

describe("legacy: 'sessions' on both eras", () => {
  const seen: HostRequestContext[] = [];
  const handler = createMcpHttpHandler(
    createMcpServer({
      name: 'eras',
      version: '1.0.0',
      register(server, request) {
        seen.push(request);
        server.registerTool('ping', {}, async () => ({ content: [{ type: 'text', text: 'pong' }] }));
      },
    }),
    { legacy: LegacyServing.Sessions },
  );

  after(() => handler.close());

  for (const [era, connect] of BOTH_ERAS) {
    test(`serves a ${era} client, with a session only on the legacy era`, async () => {
      seen.length = 0;
      const client = await connect(handler);
      assert.equal(client.getProtocolEra(), era);
      await client.callTool({ name: 'ping' });
      assert.deepEqual((await client.callTool({ name: 'ping' })).content, [{ type: 'text', text: 'pong' }]);
      const isLegacy = era === ProtocolEra.Legacy;
      assert.equal(handler.sessions.ids().length, isLegacy ? 1 : 0);
      if (isLegacy) {
        assert.equal(seen.length, 1, 'register runs once per session');
        assert.deepEqual(seen[0]?.session, { id: handler.sessions.ids()[0] });
        assert.equal(seen[0]?.era, ProtocolEra.Legacy);
      } else {
        assert.ok(seen.every((request) => request.session === undefined));
      }
      await client.close();
    });
  }
});

describe('a non-object outputSchema root over a session', () => {
  const viaRegisterTool = createMcpServer({
    name: 'wrap',
    version: '1.0.0',
    register(server) {
      server.registerTool('names', { outputSchema: fromJsonSchema(ARRAY_OUTPUT) }, async () => ({
        content: [{ type: 'text', text: 'a, b' }],
        structuredContent: ['a', 'b'],
      }));
    },
  });
  const viaLowLevel = createMcpServer({
    name: 'wrap-low',
    version: '1.0.0',
    capabilities: { tools: {} },
    register(server) {
      const low = server.server;
      low.setRequestHandler('tools/list', async () => ({
        tools: [{ name: 'names', inputSchema: { type: 'object' }, outputSchema: ARRAY_OUTPUT }],
      }));
      low.setRequestHandler('tools/call', async () =>
        low.projectCallToolResult(
          { content: [{ type: 'text', text: 'a, b' }], structuredContent: ['a', 'b'] },
          ARRAY_OUTPUT,
        ),
      );
    },
  });

  for (const [kind, built] of [
    ['registerTool', viaRegisterTool],
    ['a low-level tools/list and tools/call handler', viaLowLevel],
  ] as const) {
    for (const [era, connect] of BOTH_ERAS) {
      test(`reaches a ${era} client from ${kind}, wrapped only on the legacy era`, async () => {
        const handler = createMcpHttpHandler(built, { legacy: LegacyServing.Sessions });
        const client = await connect(handler);
        const isLegacy = era === ProtocolEra.Legacy;
        assert.equal(handler.sessions.ids().length, isLegacy ? 1 : 0);
        const [tool] = (await client.listTools()).tools;
        const result = await client.callTool({ name: 'names' });
        if (isLegacy) {
          assert.deepEqual(tool?.outputSchema, {
            type: 'object',
            properties: { result: ARRAY_OUTPUT },
            required: ['result'],
          });
          assert.deepEqual(result.structuredContent, { result: ['a', 'b'] });
        } else {
          assert.deepEqual(tool?.outputSchema, ARRAY_OUTPUT);
          assert.deepEqual(result.structuredContent, ['a', 'b']);
        }
        await client.close();
        await handler.close();
      });
    }
  }

  const viaLowLevelUnprojected = createMcpServer({
    name: 'wrap-low-unprojected',
    version: '1.0.0',
    capabilities: { tools: {} },
    register(server) {
      const low = server.server;
      low.setRequestHandler('tools/list', async () => ({
        tools: [{ name: 'names', inputSchema: { type: 'object' }, outputSchema: ARRAY_OUTPUT }],
      }));
      // The factory projects the result, with the schema this session's listing advertised.
      low.setRequestHandler('tools/call', async () => ({
        content: [{ type: 'text', text: 'a, b' }],
        structuredContent: ['a', 'b'] as unknown as Record<string, unknown>,
      }));
    },
  });

  for (const [era, connect] of BOTH_ERAS) {
    test(`a low-level tools/call handler that skips projectCallToolResult reaches a ${era} client, wrapped only on the legacy era`, async () => {
      const handler = createMcpHttpHandler(viaLowLevelUnprojected, { legacy: LegacyServing.Sessions });
      const client = await connect(handler);
      if (era === ProtocolEra.Legacy) {
        assert.deepEqual((await client.callTool({ name: 'names' })).structuredContent, { result: ['a', 'b'] });
      } else {
        assert.deepEqual((await client.callTool({ name: 'names' })).structuredContent, ['a', 'b']);
      }
      await client.close();
      await handler.close();
    });
  }
  /** A typeless root that allows an object: the 2025 listing wraps it, so an object answer must be wrapped too. */
  const EITHER_OUTPUT = { anyOf: [ARRAY_OUTPUT, { type: 'object', properties: { name: { type: 'string' } } }] };
  const viaLowLevelObjectValue = createMcpServer({
    name: 'wrap-low-object',
    version: '1.0.0',
    capabilities: { tools: {} },
    register(server) {
      const low = server.server;
      low.setRequestHandler('tools/list', async () => ({
        tools: [{ name: 'names', inputSchema: { type: 'object' }, outputSchema: EITHER_OUTPUT }],
      }));
      low.setRequestHandler('tools/call', async () => ({
        content: [{ type: 'text', text: 'a' }],
        structuredContent: { name: 'a' },
      }));
    },
  });

  test('an object value under a typeless root is wrapped by the schema the session listed', async () => {
    const handler = createMcpHttpHandler(viaLowLevelObjectValue, { legacy: LegacyServing.Sessions });
    const client = await connectLegacy(handler);
    await client.listTools();
    assert.deepEqual((await client.callTool({ name: 'names' })).structuredContent, { result: { name: 'a' } });
    await client.close();
    await handler.close();
  });
});

describe('a legacy session', () => {
  test('is reached on the GET stream: waitForStream, then notify.toolsChanged()', async () => {
    const handler = sessionsHandler();
    const client = await connectLegacy(handler);
    const [id] = handler.sessions.ids();
    assert.ok(id);
    assert.equal(await handler.sessions.waitForStream(id, 2000), true);
    const changed = new Promise<void>((resolve) => {
      client.setNotificationHandler('notifications/tools/list_changed', () => resolve());
    });
    handler.notify.toolsChanged();
    await changed;
    await client.close();
    await handler.close();
  });

  test('waitForStream resolves false after its timeout when no GET stream opens, and for an unknown id', async () => {
    const handler = sessionsHandler();
    const id = await initialize(handler);
    assert.equal(await handler.sessions.waitForStream(id, 20), false);
    assert.equal(await handler.sessions.waitForStream('unknown', 20), false);
    await handler.close();
  });

  test('a raw GET stream resolves waitForStream', async () => {
    const handler = sessionsHandler();
    const id = await initialize(handler);
    const waited = handler.sessions.waitForStream(id, 2000);
    const stream = await send(handler, 'GET', sessionHeaders(id));
    assert.equal(stream.status, 200);
    assert.equal(await waited, true);
    await stream.body?.cancel();
    await handler.close();
  });

  test('is closed by DELETE, which fires onClose; its id is then unknown', async () => {
    const handler = sessionsHandler();
    const closed: string[] = [];
    handler.sessions.onClose((id) => closed.push(id));
    const id = await initialize(handler);
    assert.ok(handler.sessions.server(id));
    const deleted = await send(handler, 'DELETE', sessionHeaders(id));
    assert.equal(deleted.status, 200);
    assert.deepEqual(closed, [id]);
    assert.deepEqual(handler.sessions.ids(), []);
    assert.equal(handler.sessions.server(id), undefined);
    const after = await send(handler, 'POST', sessionHeaders(id), { jsonrpc: '2.0', id: 2, method: 'tools/list' });
    assert.equal(after.status, 404);
    await handler.close();
  });

  test('an unknown session id is answered 404 with a JSON-RPC error', async () => {
    const handler = sessionsHandler();
    const response = await send(handler, 'POST', sessionHeaders('nope'), {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/list',
    });
    assert.equal(response.status, 404);
    const body = (await response.json()) as { error: { code: number } };
    assert.equal(body.error.code, -32001);
    await handler.close();
  });

  test('a request other than initialize without a session id is answered 400', async () => {
    const handler = sessionsHandler();
    const response = await send(handler, 'POST', {}, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.equal(response.status, 400);
    assert.equal((await send(handler, 'GET', {})).status, 400);
    await handler.close();
  });

  test('closes after idleTimeoutMs with no request and no GET stream', async () => {
    const handler = sessionsHandler({ idleTimeoutMs: 30 });
    const closed = new Promise<string>((resolve) => handler.sessions.onClose(resolve));
    const id = await initialize(handler);
    assert.equal(await closed, id);
    assert.deepEqual(handler.sessions.ids(), []);
    await handler.close();
  });

  test('is kept open past idleTimeoutMs while its GET stream is open', async () => {
    const handler = sessionsHandler({ idleTimeoutMs: 30 });
    const id = await initialize(handler);
    const stream = await send(handler, 'GET', sessionHeaders(id));
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(handler.sessions.ids(), [id]);
    const closed = new Promise<string>((resolve) => handler.sessions.onClose(resolve));
    await stream.body?.cancel();
    assert.equal(await closed, id);
    await handler.close();
  });

  test('past maxSessions, an initialize is refused with 503', async () => {
    const handler = sessionsHandler({ maxSessions: 1 });
    await initialize(handler);
    const refused = await send(
      handler,
      'POST',
      {},
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: NEWEST_LEGACY, capabilities: {}, clientInfo: { name: 'raw', version: '1.0.0' } },
      },
    );
    assert.equal(refused.status, 503);
    const body = (await refused.json()) as { jsonrpc: string; error: { code: number } };
    assert.equal(body.jsonrpc, '2.0');
    assert.equal(handler.sessions.ids().length, 1);
    await handler.close();
  });

  test('replays what its GET stream missed after Last-Event-ID', async () => {
    const handler = sessionsHandler();
    const id = await initialize(handler);
    const first = await send(handler, 'GET', sessionHeaders(id));
    assert.ok(first.body);
    const events = sseReader(first.body);
    handler.notify.toolsChanged();
    const seen = await events.next();
    assert.ok(seen.id);
    await events.reader.cancel();
    handler.notify.toolsChanged();
    const resumed = await send(handler, 'GET', { ...sessionHeaders(id), 'last-event-id': seen.id });
    assert.equal(resumed.status, 200);
    assert.ok(resumed.body);
    const replay = sseReader(resumed.body);
    const missed = await replay.next();
    assert.deepEqual(missed.data, { jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
    assert.notEqual(missed.id, seen.id);
    await replay.reader.cancel();
    await handler.close();
  });

  test('handler.close() closes every session and fires onClose', async () => {
    const handler = sessionsHandler();
    const closed: string[] = [];
    handler.sessions.onClose((id) => closed.push(id));
    const client = await connectLegacy(handler);
    const id = await initialize(handler);
    assert.equal(handler.sessions.ids().length, 2);
    await handler.close();
    assert.deepEqual(handler.sessions.ids(), []);
    assert.equal(closed.length, 2);
    assert.ok(closed.includes(id));
    await client.close();
  });

  test('sessions.close(id) closes one session and an unsubscribed listener is not told', async () => {
    const handler = sessionsHandler();
    const told: string[] = [];
    const stop = handler.sessions.onClose((id) => told.push(id));
    stop();
    const id = await initialize(handler);
    await handler.sessions.close(id);
    assert.deepEqual(handler.sessions.ids(), []);
    assert.deepEqual(told, []);
    await handler.close();
  });

  test('handlers see the session id as ctx.sessionId', async () => {
    const ids: (string | undefined)[] = [];
    const handler = createMcpHttpHandler(
      createMcpServer({
        name: 'ctx',
        version: '1.0.0',
        register(server) {
          server.registerTool('ping', {}, async (ctx) => {
            ids.push(ctx.sessionId);
            return { content: [{ type: 'text', text: 'pong' }] };
          });
        },
      }),
      { legacy: LegacyServing.Sessions },
    );
    const client = await connectLegacy(handler);
    await client.callTool({ name: 'ping' });
    assert.deepEqual(ids, handler.sessions.ids());
    await client.close();
    await handler.close();
  });
});

describe('currentNodeRequest() on a legacy session, over real HTTP', () => {
  test('is the request being served on a call after initialize', async () => {
    const captured: (NodeRequest | undefined)[] = [];
    const handler = createMcpHttpHandler(
      createMcpServer({
        name: 'node-request',
        version: '1.0.0',
        register(server) {
          server.registerTool('who', {}, async () => {
            captured.push(currentNodeRequest());
            return { content: [{ type: 'text', text: 'ok' }] };
          });
        },
      }),
      { legacy: LegacyServing.Sessions },
    );
    const calls: IncomingMessage[] = [];
    const server = createServer(async (req: NodeRequest & IncomingMessage, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.from(chunk));
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      req.body = raw === '' ? undefined : JSON.parse(raw);
      const isCall = (req.body as { method?: string } | undefined)?.method === 'tools/call';
      if (isCall) {
        calls.push(req);
      }
      await handler(req, res);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const client = new Client({ name: 'node', version: '1.0.0' }, { versionNegotiation: { mode: 'legacy' } });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
    await client.callTool({ name: 'who' });
    await client.callTool({ name: 'who' });
    assert.equal(captured.length, 2);
    assert.equal(captured[0], calls[0]);
    assert.equal(captured[1], calls[1]);
    await client.close();
    await handler.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });
});
