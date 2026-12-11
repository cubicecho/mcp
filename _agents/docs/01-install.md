# Install and serve

- [Describe the server once](#describe-the-server-once)
- [HTTP](#http)
- [2025 sessions](#2025-sessions)
- [Low-level tool handlers](#low-level-tool-handlers)
- [A key in front of the handler](#a-key-in-front-of-the-handler)
- [stdio](#stdio)
- [In a browser](#in-a-browser)
- [Versions](#versions)

```sh
npm install @cubicecho/mcp-host zod
npm install -D @modelcontextprotocol/client   # only for @cubicecho/mcp-host/testing
```

npm installs the required peers `@modelcontextprotocol/server` and `@modelcontextprotocol/node` itself, at the
range this package chose, so an app doesn't list them. `@modelcontextprotocol/client` is an optional peer: list
it only where tests use `/testing`. Don't add any other `@modelcontextprotocol/*` package to an app; import what
you need from this package, so the SDK version is decided in one place (the `cubicecho/mcp` repo). The one
exception is an app that keeps its own transport, which imports `@modelcontextprotocol/node` and lists it.

## Describe the server once

`createMcpServer(options)` returns a factory. Both transports call it for each instance they need: the HTTP handler
once per request, stdio once per connection. So `register` must be cheap. Build a schema, a catalog or a
client outside it, and only register inside it.

| Option                      |                                                                                                                                                                                                                                                                                              |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`, `version`, `title?` | What clients show. Take `version` from your package.json.                                                                                                                                                                                                                                    |
| `instructions?`             | Orientation for the model.                                                                                                                                                                                                                                                                   |
| `capabilities?`             | Only what registrations don't imply. Never list an extension here.                                                                                                                                                                                                                           |
| `extensions?`               | [Extensions](extensions.md), in install order.                                                                                                                                                                                                                                               |
| `register(server, request)` | Registers tools, resources and prompts. `request.era` is `modern` or `legacy`; `request.nodeRequest` is the Express or `node:http` request on the Node face (`req.ip`, `req.user`), `undefined` through `fetch` or stdio; `request.session` is `{ id }` on a [2025 session](#2025-sessions). |

A factory written by hand reads the same request with `currentNodeRequest()`.

Extension ids are checked, and every `require` resolved, when `createMcpServer` runs, so a bad set fails at boot.

## HTTP

```ts
const mcp = createMcpHttpHandler(factory, { maxRequestBodyBytes: 1_048_576 }, (error) => log.error(error));
app.all('/mcp', express.json({ limit: '1mb' }), mcp);
// on shutdown, before closing what the tools use:
await mcp.close();
```

- **Mount with `app.all`**, not `app.post`. A 2025-era client also sends GET and DELETE, and gets a 405 from
  the handler, instead of Express's HTML 404.
- When a body parser ran first, the handler uses `req.body`. Otherwise it reads the stream itself, up to
  `maxRequestBodyBytes`, and answers 413 beyond it.
- `mcp.fetch(request)` is the same handler for a web `Request`.
- `mcp.notify.toolsChanged()` (and `promptsChanged`, `resourcesChanged`, `resourceUpdated(uri)`) tells open `subscriptions/listen` streams that a list changed.

Settings (`HTTP_HOST_DEFAULTS`):

| Setting                              | Default     |                                                                           |
| ------------------------------------ | ----------- | ------------------------------------------------------------------------- |
| `legacy`                             | `stateless` | `reject` refuses 2025-era clients; `sessions` serves them in sessions.    |
| `responseMode`                       | `auto`      | `json` drops progress and logging sent before the result.                 |
| `maxRequestBodyBytes`                | 4 MiB       |                                                                           |
| `keepAliveMs`                        | 15000       | 0 turns SSE keep-alives off.                                              |
| `maxSubscriptions`                   | 1024        |                                                                           |
| `legacySessions.maxSessions`         | 1024        | An `initialize` past it is answered 503.                                  |
| `legacySessions.idleTimeoutMs`       | 30 minutes  | A session with no request in flight and no GET stream closes. 0 never.    |
| `legacySessions.maxEventsPerSession` | 1000        | Messages kept per session for `Last-Event-ID` resumption. 0 turns it off. |

`legacySessions` may name only the members that differ: `{ legacy: 'sessions', legacySessions: { maxSessions: 64 } }`.

A 2026-07-28 client carries everything on each request, so it never has a session. A 2025-era client is
served statelessly by default.

## 2025 sessions

`legacy: 'sessions'` serves each 2025-era client from one instance for the life of its `Mcp-Session-Id`: the
GET stream (where notifications and server-to-client requests such as elicitation reach it),
`resources/subscribe`, and `Last-Event-ID` resumption. 2026-07-28 traffic is served exactly as before.

```ts
const mcp = createMcpHttpHandler(factory, { legacy: 'sessions' }, onerror);
mcp.sessions.onClose((id) => releaseSubscriptions(id));
// later, to reach one session's client outside a request:
if (await mcp.sessions.waitForStream(id, 5_000)) {
  await mcp.sessions.server(id)?.server.sendResourceUpdated({ uri });
}
```

- `register` runs once per session, with `request.session = { id }`. Handlers see the same id as
  `ctx.sessionId`. `currentNodeRequest()` is the request being served, on every request of the session.
- A 2025 client gets the 2025 projections: a tool whose `outputSchema` root isn't an object is listed wrapped as
  `{ type: 'object', properties: { result }, required: ['result'] }`, and its `structuredContent` as
  `{ result }`, a low-level `tools/call` handler's result included (see below).
- `mcp.notify.toolsChanged()`, `promptsChanged()` and `resourcesChanged()` also reach every open session.
  `resourceUpdated(uri)` doesn't: a 2025 client subscribes per session, through your `resources/subscribe`
  handler, so send it with `sessions.server(id)`.
- `mcp.sessions`: `ids()`, `server(id)`, `waitForStream(id, timeoutMs)`, `onClose(listener)`, `close(id)`.
  A session closes on DELETE, after `idleTimeoutMs`, on `close(id)`, and on `mcp.close()`.
- An unknown session id is answered 404, which tells the client to initialize again; a request other than
  `initialize` without one, 400.
- Sessions live in this process's memory. Behind more than one process, route a session's requests to the
  process that opened it.

## Low-level tool handlers

A server that answers `tools/call` itself with `server.server.setRequestHandler`, as a proxy does, gets its
result projected for the client's era, as `registerTool`'s is. The instance remembers the `outputSchema` each
tool had in what its `tools/list` handler answered, and projects the `tools/call` result with it.

```ts
const low = server.server;
low.setRequestHandler('tools/list', async () => ({ tools: await listDownstream() }));
low.setRequestHandler('tools/call', async (request) => forward(request.params));
```

On the 2026-07-28 era the projection leaves the result as it is. On the 2025 era, where `structuredContent`
must be an object, it wraps a non-object value, or any value of a tool whose `outputSchema` root isn't an
object, as `{ result }`, as the listing was wrapped.

- **A result already projected is left alone.** A handler that still returns
  `server.server.projectCallToolResult(result, outputSchema)` keeps working; it isn't wrapped twice.
- **So is an input-required result.**
- **Stateless serving projects without the schema.** Each request builds an instance, so the one answering a
  call never saw the listing. A non-object value is still wrapped. An object value under a typeless root
  (`anyOf` of an array and an object) isn't, and a 2025 client refuses it; serve with `legacy: 'sessions'`, or
  project it yourself with the schema.

## A key in front of the handler

A client that found the server on the LAN asks `server/discover` before it holds a key, so a key check lets
that one request through. `isKeylessDiscover(req)` is true only for a single 2026-07-28 `server/discover`
POST; a 2025-era request, a batch, a GET and every other method still need the key.

```ts
import { createMcpHttpHandler, isKeylessDiscover } from '@cubicecho/mcp-host';

const mcp = createMcpHttpHandler(factory);

app.all('/mcp', express.json(), async (req, res) => {
  const isAllowed = keysMatch(keyOf(req), apiKey) || (await isKeylessDiscover(req));
  if (isAllowed === false) {
    res.status(401).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Send the key.' }, id: null });
    return;
  }
  await mcp(req, res);
});
```

- The check runs after the body parser: it reads `req.body`, and an unparsed body is false.
- `factory` runs for the key-less request too, so it must not assume a caller. A factory that registers
  tools only for a caller declares `capabilities` itself, or `server/discover` says the server has none.
- The answer is what the server declares: versions, capabilities, name and `instructions`. Keep anything
  private out of those.
- `isDiscoverRequest(body)` is the body test alone, for an app that classifies the era itself.

## stdio

```ts
import { serveStdio } from '@cubicecho/mcp-host/stdio';

serveStdio(factory);
```

`serveStdio` answers both eras. A server that must answer only one, such as a test fixture standing in for a
2025-era server, connects an instance itself:

```ts
import { ProtocolEra } from '@cubicecho/mcp-host';
import { StdioServerTransport } from '@cubicecho/mcp-host/stdio';

await (await factory({ era: ProtocolEra.Legacy })).connect(new StdioServerTransport());
```

## In a browser

The package root reaches the HTTP handler, and through it `node:http`, so a web bundle that imports it fails
at load (`global is not defined`, or an unresolved `node:` import). `@cubicecho/mcp-host/browser` is the part
that runs in a page: `UriTemplate`, `isSpecType` and the result types.

```ts
import { UriTemplate } from '@cubicecho/mcp-host/browser';

new UriTemplate('notes://{folder}/{name}').expand({ folder: 'work', name: 'todo' });
```

## Versions

`SUPPORTED_PROTOCOL_VERSIONS` is every revision a server answers, newest first. Put it on a server card;
never write protocol dates yourself. `MODERN_PROTOCOL_VERSION` is the 2026-07-28 revision.
