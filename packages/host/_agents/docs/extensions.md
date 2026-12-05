# Extensions

An extension is protocol behaviour outside the core spec, packaged as one value:

```ts
import type { McpExtension } from '@cubicecho/mcp-host';

export const audit: McpExtension = {
  id: 'com.cubicecho/audit',
  setup(ctx) {
    ctx.capability({ retentionDays: 30 });
    ctx.wrapTool(async (call, next) => {
      const started = Date.now();
      const result = await next();
      log.info({ tool: call.name, ms: Date.now() - started });
      return result;
    });
  },
};

createMcpServer({ name, version, extensions: [audit], register });
```

`setup` runs on every server instance, before `register`. Its `ctx` has:

| Member                                        |                                                                                      |
| --------------------------------------------- | ------------------------------------------------------------------------------------ |
| `capability(settings)`                        | What the server advertises under `capabilities.extensions[id]`. `{}` without a call. |
| `require(id)`                                 | This extension needs another one installed. Checked at boot; order doesn't matter.   |
| `wrapTool(middleware)`                        | Runs around every tool callback, the app's and other extensions' alike.              |
| `setRequestHandler(method, schemas, handler)` | A custom request method.                                                             |
| `mcp`                                         | The server: `registerTool`, `registerResource`, `registerPrompt`.                    |

- **An id is a reverse-DNS prefix, a slash and a name:** `com.cubicecho/audit`, `io.modelcontextprotocol/tasks`.
  A bare name is refused.
- **Middleware order is install order.** The first extension listed runs outermost. A middleware may answer
  without calling `next`, change the result, or throw.
- **`call.args` are the parsed arguments**, after the tool's input schema ran, and `undefined` for a tool
  without one. `call.ctx` is the SDK's request context.
- **A tool may answer `inputRequired(...)`** to ask the client for input (elicitation, sampling, roots) on a
  2026-07-28 client; the client retries the call with the answers. A middleware that rewrites results passes
  an input-required result through untouched: check it with `isInputRequiredResult` from the SDK.

## The session extension

`sessionExtension` (`com.cubicecho/session`) lets a host say which session, meaning the app's conversation,
a request belongs to. A server that installs it advertises `capabilities.extensions["com.cubicecho/session"]`,
and a client that sees that sends `_meta["com.cubicecho/session"] = { id }` on its requests. A client sends
it to no other server.

```ts
import { createMcpServer, sessionExtension, sessionOf } from '@cubicecho/mcp-host';

createMcpServer({
  name,
  version,
  extensions: [sessionExtension],
  register(server) {
    server.registerTool('save', { inputSchema }, async (args, ctx) => {
      await store.save(args, { session: sessionOf(ctx) });
      return { content: [{ type: 'text', text: 'Saved.' }] };
    });
  },
});
```

- **`sessionOf(ctx)` returns the id or `null`.** A missing or malformed value is `null`, never an error: the
  id is 1 to 255 printable characters without spaces, trimmed.
- **It groups requests and nothing more.** Never authorize with it, never let it change what the server lists,
  and never show it to the model.
- **It is opaque.** Hosts send a random id, never a name or an email.
- Works on both eras: a 2025-era client sees the extension in its `initialize` result.

## Why not the SDK's own

The SDK's `ServerExtension` has the same shape, but no released SDK version has it yet. `McpExtension` is
built to match it, so when it ships this package switches to it underneath, and extensions written against
`McpExtension` keep working. Until then the SDK has no general middleware, so `wrapTool` covers tool calls
only.
