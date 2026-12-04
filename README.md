<!-- AI agents: read AGENTS.md, and each package's llms.txt and _agents/docs/. -->
# cubicecho/mcp

Every cubicecho package that speaks the [Model Context Protocol](https://modelcontextprotocol.io/), released
from one repo against one SDK version. An SDK or spec upgrade is one pull request here, tested across all of
them on both protocol eras, and then a version bump in each app.

| Package                                                                           |                                                                                                   | Status                                    |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| [`@cubicecho/mcp-host`](https://github.com/cubicecho/mcp/tree/main/packages/host) | Serves an MCP server on both eras over HTTP or stdio; extensions as values; two-era test clients. | here                                      |
| `@cubicecho/graphql-mcp`                                                          | A GraphQL schema as MCP tools.                                                                    | moving in from `cubicecho/graphql-mcp`    |
| `@cubicecho/agent-mcp-pool`                                                       | A pool of MCP clients.                                                                            | moving in from `cubicecho/agent-mcp-pool` |
| `@cubicecho/mcp-daemon`                                                           | Bridges a stdio client to an HTTP server.                                                         | moving in from `cubicecho/mcp-daemon`     |

Later candidate: `@cubicecho/mcp-discovery`. It doesn't touch the SDK, and it shares `discovery-core` with
`graphql-mdns-discovery`, so it stays in its own repo for now.

A package moved in keeps its npm name and version line. Its old repo is archived, with a pointer here.

## Rules the repo holds

- Only packages here depend on `@modelcontextprotocol/*`. Apps import what they need from these packages.
- Every package names each SDK package in the range the root `package.json` pins (`npm run check:repo`).
- No protocol date is written in source. Use `SUPPORTED_PROTOCOL_VERSIONS` and `MODERN_PROTOCOL_VERSION`
  from `@cubicecho/mcp-host`.
- Every MCP test runs on both eras, through `@cubicecho/mcp-host/testing`.

## License

MIT
