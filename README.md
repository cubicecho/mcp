<!-- AI agents: read AGENTS.md, llms.txt and _agents/docs/ for the full, version-matched API. -->
# @cubicecho/mcp-host

Serve a [Model Context Protocol](https://modelcontextprotocol.io/) server to every client in use today:
2026-07-28 clients per request, 2025-era clients through their `initialize` handshake, from one description
of the server. Over HTTP (Express or `node:http`) or stdio.

Protocol behaviour outside the core spec, such as the Tasks extension or one of your own, is an
**extension**: a value with an `id` and a `setup`, installed by listing it.

## Install

```sh
npm install @cubicecho/mcp-host zod
npm install -D @modelcontextprotocol/client   # only if tests use @cubicecho/mcp-host/testing
```

npm installs the required peers `@modelcontextprotocol/server` and `@modelcontextprotocol/node` itself, so an app
doesn't list them. Don't add any other `@modelcontextprotocol/*` package; import what you need from this package.

## Use

```ts
import express from 'express';
import { createMcpHttpHandler, createMcpServer } from '@cubicecho/mcp-host';
import * as z from 'zod/v4';

const factory = createMcpServer({
  name: 'notes',
  version: '1.0.0',
  register(server) {
    server.registerTool(
      'find_note',
      { description: 'Finds a note by title.', inputSchema: z.object({ title: z.string() }) },
      async ({ title }) => ({ content: [{ type: 'text', text: await findNote(title) }] }),
    );
  },
});

const mcp = createMcpHttpHandler(factory);
const app = express();
app.all('/mcp', express.json({ limit: '1mb' }), mcp);
```

Over stdio: `serveStdio(factory)` from `@cubicecho/mcp-host/stdio`.

## Documentation

The guides for agents and people are in [`_agents/docs/`](https://github.com/cubicecho/mcp/tree/main/_agents/docs), and `llms.txt` ships in the package.

## The other cubicecho MCP libs

This is the one place cubicecho picks its MCP SDK version. The other MCP libs keep their own repos and releases,
build on mcp-host from npm, and move their `@modelcontextprotocol/*` ranges to match once mcp-host is released:

| Package                     |                                           | Repo                       |
| --------------------------- | ----------------------------------------- | -------------------------- |
| `@cubicecho/graphql-mcp`    | A GraphQL schema as MCP tools.            | `cubicecho/graphql-mcp`    |
| `@cubicecho/agent-mcp-pool` | A pool of MCP clients.                    | `cubicecho/agent-mcp-pool` |
| `@cubicecho/mcp-daemon`     | Bridges a stdio client to an HTTP server. | `cubicecho/mcp-daemon`     |

Apps import MCP from these packages, never from `@modelcontextprotocol/*` directly.

## License

MIT
