import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isInputRequiredResult } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { ProtocolEra } from '../core/consts.ts';
import type { McpExtension } from '../extensions/contract.ts';
import { createMcpHttpHandler } from '../http/handler.ts';
import { textOf } from '../test-helpers.ts';
import { BOTH_ERAS } from '../testing.ts';
import { createMcpServer, type McpServerOptions } from './factory.ts';

const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });

/**
 * An extension whose tool middleware brackets the result's text with its tag.
 *
 * @param tag - The bracket text.
 * @param settings - What it advertises, when not `{}`.
 * @returns The extension.
 */
function bracket(tag: string, settings?: { tag: string }): McpExtension {
  return {
    id: `com.cubicecho/${tag}`,
    setup(ctx) {
      if (settings !== undefined) {
        ctx.capability(settings);
      }
      ctx.wrapTool(async (_call, next) => {
        const result = await next();
        if (isInputRequiredResult(result)) {
          return result;
        }
        return text(`${tag}(${textOf(result.content)})`);
      });
    },
  };
}

/**
 * Builds a handler over a server with a `greet` tool, an argument-less `ping` tool and the given extensions.
 *
 * @param extensions - Installed in order.
 * @param overrides - Other server options.
 * @returns The HTTP handler.
 */
function serve(extensions: McpExtension[] = [], overrides: Partial<McpServerOptions> = {}) {
  const factory = createMcpServer({
    name: 'test',
    version: '1.0.0',
    extensions,
    register(server) {
      server.registerTool('greet', { inputSchema: z.object({ who: z.string() }) }, async ({ who }) =>
        text(`hi ${who}`),
      );
      server.registerTool('ping', { description: 'No arguments.' }, async () => text('pong'));
    },
    ...overrides,
  });
  return createMcpHttpHandler(factory);
}

for (const [era, connect] of BOTH_ERAS) {
  describe(`createMcpServer, ${era} era`, () => {
    test('serves tools with and without arguments', async () => {
      const client = await connect(serve());
      assert.deepEqual((await client.callTool({ name: 'greet', arguments: { who: 'ada' } })).content, [
        { type: 'text', text: 'hi ada' },
      ]);
      assert.deepEqual((await client.callTool({ name: 'ping' })).content, [{ type: 'text', text: 'pong' }]);
      await client.close();
    });

    test('advertises each extension under capabilities.extensions, {} unless it sets settings', async () => {
      const client = await connect(serve([bracket('a'), bracket('b', { tag: 'B' })]));
      assert.deepEqual(client.getServerCapabilities()?.extensions, {
        'com.cubicecho/a': {},
        'com.cubicecho/b': { tag: 'B' },
      });
      await client.close();
    });

    test('runs tool middleware outermost first, around every tool', async () => {
      const client = await connect(serve([bracket('outer'), bracket('inner')]));
      assert.deepEqual((await client.callTool({ name: 'ping' })).content, [
        { type: 'text', text: 'outer(inner(pong))' },
      ]);
      await client.close();
    });

    test('gives middleware the tool name and the parsed arguments', async () => {
      const seen: unknown[] = [];
      const spy: McpExtension = {
        id: 'com.cubicecho/spy',
        setup(ctx) {
          ctx.wrapTool(async (call, next) => {
            seen.push([call.name, call.args]);
            return next();
          });
        },
      };
      const client = await connect(serve([spy]));
      await client.callTool({ name: 'greet', arguments: { who: 'ada' } });
      await client.callTool({ name: 'ping' });
      assert.deepEqual(seen, [
        ['greet', { who: 'ada' }],
        ['ping', undefined],
      ]);
      await client.close();
    });

    test('wraps tools an extension registers itself', async () => {
      const own: McpExtension = {
        id: 'com.cubicecho/own',
        setup(ctx) {
          ctx.mcp.registerTool('own', {}, async () => text('mine'));
        },
      };
      const client = await connect(serve([bracket('outer'), own]));
      assert.deepEqual((await client.callTool({ name: 'own' })).content, [{ type: 'text', text: 'outer(mine)' }]);
      await client.close();
    });

    test("serves an extension's custom request method", async () => {
      const gate: McpExtension = {
        id: 'com.cubicecho/gate',
        setup(ctx) {
          ctx.setRequestHandler('com.cubicecho/gate/status', { params: z.looseObject({}) }, () => ({ armed: true }));
        },
      };
      const client = await connect(serve([gate]));
      const status = await client.request(
        { method: 'com.cubicecho/gate/status', params: {} },
        z.looseObject({ armed: z.boolean() }),
      );
      assert.equal(status.armed, true);
      await client.close();
    });

    test('tells register which era it builds for', async () => {
      const eras: string[] = [];
      const client = await connect(
        serve([], {
          register(server, request) {
            eras.push(request.era);
            server.registerTool('ping', {}, async () => text('pong'));
          },
        }),
      );
      await client.callTool({ name: 'ping' });
      assert.equal(eras.at(-1), era);
      await client.close();
    });
  });
}

describe('createMcpServer, installing extensions', () => {
  const register = () => {};
  const base = { name: 'test', version: '1.0.0', register };

  test('refuses an id without a reverse-DNS prefix', () => {
    const bare: McpExtension = { id: 'tasks', setup() {} };
    assert.throws(() => createMcpServer({ ...base, extensions: [bare] }), /reverse-DNS prefix/);
  });

  test('refuses the same id twice', () => {
    assert.throws(() => createMcpServer({ ...base, extensions: [bracket('a'), bracket('a')] }), /installed twice/);
  });

  test('refuses an id the capabilities already claim', () => {
    const capabilities = { extensions: { 'com.cubicecho/a': {} } };
    assert.throws(() => createMcpServer({ ...base, capabilities, extensions: [bracket('a')] }), /ctx\.capability/);
  });

  test('refuses a missing required extension, at boot', () => {
    const needy: McpExtension = {
      id: 'com.cubicecho/needy',
      setup(ctx) {
        ctx.require('io.modelcontextprotocol/tasks');
      },
    };
    assert.throws(() => createMcpServer({ ...base, extensions: [needy] }), /needs "io\.modelcontextprotocol\/tasks"/);
  });

  test('refuses a required id that is only an inherited object key', () => {
    const needy: McpExtension = {
      id: 'com.cubicecho/needy',
      setup(ctx) {
        ctx.require('toString');
      },
    };
    assert.throws(() => createMcpServer({ ...base, extensions: [needy] }), /needs "toString"/);
  });

  test('accepts a required extension installed in any order', () => {
    const needy: McpExtension = {
      id: 'com.cubicecho/needy',
      setup(ctx) {
        ctx.require('com.cubicecho/a');
      },
    };
    assert.doesNotThrow(() => createMcpServer({ ...base, extensions: [needy, bracket('a')] }));
  });
});

/** A JSON Schema whose root is an array, as a GitHub MCP server's tools have. */
const ARRAY_OUTPUT = { type: 'array', items: { type: 'string' } };

/**
 * A server answering `tools/list` and `tools/call` with low-level handlers, as a proxy does, for one tool whose
 * advertised `outputSchema` is {@link ARRAY_OUTPUT} and whose result is an array.
 *
 * @param project - Whether the `tools/call` handler passes its result through `projectCallToolResult`.
 * @returns The HTTP handler, stateless for 2025-era clients.
 */
function serveLowLevel(project: boolean) {
  const factory = createMcpServer({
    name: 'low-level',
    version: '1.0.0',
    capabilities: { tools: {} },
    register(server) {
      const low = server.server;
      low.setRequestHandler('tools/list', async () => ({
        tools: [{ name: 'names', inputSchema: { type: 'object' }, outputSchema: ARRAY_OUTPUT }],
      }));
      low.setRequestHandler('tools/call', async () => {
        const result = {
          content: [{ type: 'text' as const, text: 'a, b' }],
          structuredContent: ['a', 'b'] as unknown as Record<string, unknown>,
        };
        return project ? low.projectCallToolResult(result, ARRAY_OUTPUT) : result;
      });
    },
  });
  return createMcpHttpHandler(factory);
}

describe('a low-level tools/call handler with a non-object outputSchema root', () => {
  for (const [era, connect] of BOTH_ERAS) {
    const isLegacy = era === ProtocolEra.Legacy;

    test(`is listed to a ${era} client ${isLegacy ? 'wrapped as {result}' : 'as advertised'} with no help`, async () => {
      const client = await connect(serveLowLevel(false));
      const [tool] = (await client.listTools()).tools;
      const wrapped = { type: 'object', properties: { result: ARRAY_OUTPUT }, required: ['result'] };
      assert.deepEqual(tool?.outputSchema, isLegacy ? wrapped : ARRAY_OUTPUT);
      await client.close();
    });

    test(`without projectCallToolResult, ${isLegacy ? 'fails' : 'reaches'} a ${era} client`, async () => {
      const client = await connect(serveLowLevel(false));
      if (isLegacy) {
        await assert.rejects(client.callTool({ name: 'names' }), /Invalid tools\/call result/);
      } else {
        assert.deepEqual((await client.callTool({ name: 'names' })).structuredContent, ['a', 'b']);
      }
      await client.close();
    });

    test(`with projectCallToolResult, reaches a ${era} client ${isLegacy ? 'as {result}' : 'unwrapped'}`, async () => {
      const client = await connect(serveLowLevel(true));
      const { structuredContent } = await client.callTool({ name: 'names' });
      assert.deepEqual(structuredContent, isLegacy ? { result: ['a', 'b'] } : ['a', 'b']);
      await client.close();
    });
  }
});
