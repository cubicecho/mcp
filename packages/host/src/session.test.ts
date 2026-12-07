import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { SESSION_EXTENSION_ID, sessionExtension, sessionOf } from './extensions/session.ts';
import { createMcpHttpHandler } from './http/handler.ts';
import { createMcpServer } from './server/factory.ts';
import { textOf } from './test-helpers.ts';
import { BOTH_ERAS } from './testing.ts';

/**
 * Serves a `whose` tool that answers the session its call names, or `none`.
 *
 * @returns The HTTP handler.
 */
function serve() {
  const factory = createMcpServer({
    name: 'test',
    version: '1.0.0',
    extensions: [sessionExtension],
    register(server) {
      server.registerTool('whose', { description: 'Says which session asked.' }, async (ctx) => ({
        content: [{ type: 'text', text: sessionOf(ctx) ?? 'none' }],
      }));
    },
  });
  return createMcpHttpHandler(factory);
}

for (const [era, connect] of BOTH_ERAS) {
  describe(`the session extension, ${era} era`, () => {
    test('is advertised under capabilities.extensions', async () => {
      const client = await connect(serve());
      assert.deepEqual(client.getServerCapabilities()?.extensions, { [SESSION_EXTENSION_ID]: {} });
      await client.close();
    });

    test('reads the session a call names, trimmed, and reads a missing or malformed one as none', async () => {
      const client = await connect(serve());
      const whose = async (_meta?: Record<string, unknown>) => {
        const result = await client.callTool({ name: 'whose', ...(_meta === undefined ? {} : { _meta }) });
        return textOf(result.content);
      };
      assert.equal(await whose({ [SESSION_EXTENSION_ID]: { id: ' chat-7 ' } }), 'chat-7');
      assert.equal(await whose(), 'none');
      assert.equal(await whose({ [SESSION_EXTENSION_ID]: 'chat-7' }), 'none');
      assert.equal(await whose({ [SESSION_EXTENSION_ID]: { id: 'two words' } }), 'none');
      assert.equal(await whose({ [SESSION_EXTENSION_ID]: { id: 'x'.repeat(256) } }), 'none');
      assert.equal(await whose({ [SESSION_EXTENSION_ID]: { id: '' } }), 'none');
      await client.close();
    });
  });
}
