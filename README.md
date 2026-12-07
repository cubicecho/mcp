<!-- AI agents: read AGENTS.md, and each package's llms.txt and _agents/docs/. -->
# cubicecho/mcp

The home of [`@cubicecho/mcp-host`](https://github.com/cubicecho/mcp/tree/main/packages/host), and the one
place cubicecho picks its [Model Context Protocol](https://modelcontextprotocol.io/) SDK version. mcp-host
serves an MCP server on both protocol eras over HTTP or stdio, with extensions as values and two-era test
clients.

The other MCP libs keep their own repos and releases, and build on mcp-host from npm:

| Package                     |                                           | Repo                       |
| --------------------------- | ----------------------------------------- | -------------------------- |
| `@cubicecho/graphql-mcp`    | A GraphQL schema as MCP tools.            | `cubicecho/graphql-mcp`    |
| `@cubicecho/agent-mcp-pool` | A pool of MCP clients.                    | `cubicecho/agent-mcp-pool` |
| `@cubicecho/mcp-daemon`     | Bridges a stdio client to an HTTP server. | `cubicecho/mcp-daemon`     |

An SDK or spec upgrade lands here first. Once mcp-host is released, each of those repos moves its own
`@modelcontextprotocol/*` ranges to match, then the apps follow.

## Rules the repo holds

- The root `package.json` pins the SDK range. Every package here names each SDK package in that range
  (`npm run check:repo`), and the libs above follow it.
- Apps import MCP from mcp-host or the libs above, not from `@modelcontextprotocol/*` directly.
- No protocol date is written in source. Use `SUPPORTED_PROTOCOL_VERSIONS` and `MODERN_PROTOCOL_VERSION`
  from `@cubicecho/mcp-host`.
- Every MCP test runs on both eras, through `@cubicecho/mcp-host/testing`.

## License

MIT
