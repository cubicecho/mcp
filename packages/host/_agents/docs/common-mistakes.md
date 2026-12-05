# Common mistakes

## Expensive work inside `register`

`register` runs for every HTTP request. Build schemas, catalogs and clients once, outside it, and only call
`registerTool` inside.

## Mounting with `app.post`

A 2025-era client sends GET and DELETE to the same path. Mount with `app.all('/mcp', ...)`.

## Listing `@modelcontextprotocol/*` in an app

An app lists no SDK package npm installs for it (the required peers `server` and `node`); only `client`, as a
dev dependency for `/testing`. Import `McpServer`, `ResourceTemplate`, `inputRequired`, the result types and the
errors (`ProtocolError` with `ProtocolErrorCode`, `SdkError`, `SdkHttpError`) from `@cubicecho/mcp-host`. An app
that imports the SDK itself can end up on a second SDK version.

## An extension in `capabilities.extensions`

Listing an installed extension's id there is refused at boot. Set its settings with `ctx.capability`.

## Writing protocol dates

Use `SUPPORTED_PROTOCOL_VERSIONS` and `MODERN_PROTOCOL_VERSION` in code, and `connectLatest` / `connectLegacy`
in tests.
