# AGENTS.md

`@cubicecho/mcp-host`, published from this repo, and the one place cubicecho pins the MCP SDK
(`@modelcontextprotocol/*`). graphql-mcp, agent-mcp-pool and mcp-daemon stay in their own repos and follow its
pin. See [README.md](README.md) for what the package does.

## Commands

|                                      |                                                  |
| ------------------------------------ | ------------------------------------------------ |
| `npm ci`                             | installs                                         |
| `npm run check`                      | Biome (with fixes), then the type checks         |
| `npm test`                           | the `node --test` suite, type-stripped           |
| `npm run build`                      | `tsc` into `dist/`                               |
| `npm run llms && npm run docs:check` | `llms.txt` from `_agents/docs/`, then its checks |

Run before every commit, in CI's order:

```bash
npx biome check --write .
npm run check:types
npm test && npm run build
npm run llms && npm run docs:check
```

## Stack

- TypeScript, strict, ESM, erasable syntax only. Source uses `.ts` specifiers and runs unbuilt under Node's
  type stripping. Node >= 22.
- Tests use `node:test`, with no framework, beside the module they cover.
- Biome is the only linter and formatter. A logic check is negated with `=== false`, not `!`
  (`no-negation.grit`).
- Releases: `semantic-release` from Conventional Commits, tagged `@cubicecho/mcp-host@<version>`.

## Rules

- No protocol date is written in source except `MODERN_PROTOCOL_VERSION` in `src/core/consts.ts`. Use it and
  `SUPPORTED_PROTOCOL_VERSIONS`.
- The SDK's dev and peer ranges in `package.json` move together.
- Every MCP test runs on both eras, through `BOTH_ERAS` from `src/testing.ts`.

## Layout

`src/` holds the four entry points (`index.ts`, `browser.ts`, `stdio.ts`, `testing.ts`) and `test-helpers.ts`, then one folder
per concept:

| Folder        |                                                                      |
| ------------- | -------------------------------------------------------------------- |
| `core/`       | facts (`consts.ts`) and tunables (`defaults.ts`) every concept reads |
| `protocol/`   | the protocol revisions a server answers                              |
| `server/`     | the factory that builds a server instance, with its tool middleware  |
| `extensions/` | what an extension is and how it installs, and the session extension  |
| `http/`       | the HTTP handler, and recognising a `server/discover` request        |

`_agents/docs/` holds the consumer docs; `llms.txt` is generated from them at pack time.

## Upgrading the SDK

1. Renovate opens one PR that moves every `@modelcontextprotocol/*` range together.
2. If the SDK now exports the 2026-07-28 revision, or a newer one, replace the literal in `src/core/consts.ts`
   with a re-export. `src/protocol/versions.test.ts` checks it either way.
3. If the SDK now ships `ServerExtension`, back `McpExtension` with it in `src/server/factory.ts`. The public
   shape stays the same.
4. Run the gate above. Every test runs on both eras.
5. Once mcp-host is released, move the SDK ranges in `cubicecho/graphql-mcp`, `cubicecho/agent-mcp-pool` and
   `cubicecho/mcp-daemon` to match, each in its own repo, then server-kit, then the apps.
