# Common mistakes

## Expensive work inside `register`

`register` runs for every HTTP request. Build schemas, catalogs and clients once, outside it, and only call
`registerTool` inside.

## Mounting with `app.post`

A 2025-era client sends GET and DELETE to the same path. Mount with `app.all('/mcp', ...)`.

## Listing `@modelcontextprotocol/*` in an app

An app lists no SDK package npm installs for it (the required peers `server` and `node`); only `client`, as a
dev dependency for `/testing`. Import `McpServer`, `ResourceTemplate`, `inputRequired`, the result types and the
errors (`ProtocolError` with `ProtocolErrorCode`, `SdkError`, `SdkHttpError`) from `@cubicecho/mcp-host`. A web
page imports `UriTemplate` from `@cubicecho/mcp-host/browser`, and a stdio server that pins its era takes
`StdioServerTransport` from `@cubicecho/mcp-host/stdio`. An app that imports the SDK itself can end up on a
second SDK version.

## An extension in `capabilities.extensions`

Listing an installed extension's id there is refused at boot. Set its settings with `ctx.capability`.

## Writing protocol dates

Use `SUPPORTED_PROTOCOL_VERSIONS` and `MODERN_PROTOCOL_VERSION` in code, and `connectModern` / `connectLegacy`
in tests.

## A key check that refuses `server/discover`

A LAN client asks `server/discover` before it has a key, and reads a 401 as "needs credentials" with no name
or capabilities. Let `isKeylessDiscover(req)` through, after the body parser (01-install.md).

## Building 2025 sessions yourself

Don't route with `isLegacyRequest` to a transport of your own, or keep an SDK v1 handler for 2025 clients. Pass
`legacy: 'sessions'` (01-install.md). A v1 handler sends a tool's non-object `outputSchema` root unwrapped, and a
2025 client on SDK v2 then refuses the whole `tools/list`.

## A typeless output schema on stateless 2025 serving

`createMcpServer` projects a raw `tools/call` handler's result for the client's era, with the `outputSchema` its
`tools/list` answered. On stateless serving the instance never saw the listing: a tool whose root is typeless
(`anyOf`) and answers an object needs `legacy: 'sessions'`, or the handler returns
`server.server.projectCallToolResult(result, outputSchema)` itself (01-install.md).
