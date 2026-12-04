# Testing on both eras

`@cubicecho/mcp-host/testing` connects a real SDK client to a handler in-process, with no port, pinned to
one era. Run every MCP test on both:

```ts
import { BOTH_ERAS } from '@cubicecho/mcp-host/testing';

for (const [era, connect] of BOTH_ERAS) {
  describe(`notes over MCP, ${era} era`, () => {
    test('finds a note', async () => {
      const client = await connect(handler, { headers: { 'x-api-key': key } });
      const result = await client.callTool({ name: 'find_note', arguments: { title: 'todo' } });
      assert.equal(result.isError, undefined);
      await client.close();
    });
  });
}
```

| Function                                   |                                                           |
| ------------------------------------------ | --------------------------------------------------------- |
| `connectLatest(handler, options?)`         | Pins 2026-07-28. It fails if the server doesn't offer it. |
| `connectLegacy(handler, options?)`         | The 2025-era `initialize` handshake.                      |
| `connectInProcess(handler, era, options?)` | Either, by `ProtocolEra`.                                 |

`options.headers` go on every request. The handler is anything with a web `fetch`: an `McpHostHandler`, or the
SDK's `McpHttpHandler`.

Never write a protocol date in a test. Ask for an era instead.
