# AGENTS.md

`cubicecho/mcp`: an npm workspaces repo holding `@cubicecho/mcp-host`, and the one place cubicecho pins the MCP
SDK (`@modelcontextprotocol/*`). graphql-mcp, agent-mcp-pool and mcp-daemon stay in their own repos. See
[README.md](README.md) for the rules.

## Commands

|                                      |                                                                        |
| ------------------------------------ | ---------------------------------------------------------------------- |
| `npm ci`                             | installs every workspace                                               |
| `npm run check`                      | Biome (with fixes), then each package's type checks, then `check:repo` |
| `npm run check:repo`                 | one SDK range across packages; no protocol date literals in source     |
| `npm test`                           | each package's `node --test` suite, type-stripped                      |
| `npm run build`                      | each package's `tsc` into its `dist/`                                  |
| `npm run llms && npm run docs:check` | each package's `llms.txt`, then the agent-docs checks                  |

Run before every commit, in CI's order:

```bash
npx biome check --write .
npm run check:repo && npm run check:types
npm test && npm run build
npm run llms && npm run docs:check
```

## Stack

- TypeScript, strict, ESM, erasable syntax only. Source uses `.ts` specifiers and runs unbuilt under Node's
  type stripping. Node >= 22.
- Tests use `node:test`, with no framework.
- Biome is the only linter and formatter. A logic check is negated with `=== false`, not `!`
  (`no-negation.grit`).
- Releases: `multi-semantic-release` from Conventional Commits. A commit releases only the packages whose
  folder it touches. Tags are `<package-name>@<version>`.

## Layout

```
packages/<name>/        one published package each
  src/                  source and *.test.ts beside it, in folders by concept
  _agents/docs/         the package's agent docs; llms.txt is generated from them at pack time
  .releaserc.json       extends the root's
scripts/check-repo.mjs  the repo rules
```

`packages/host/src/` holds the three entry points (`index.ts`, `stdio.ts`, `testing.ts`) and `test-helpers.ts`,
then one folder per concept:

| Folder        |                                                                      |
| ------------- | -------------------------------------------------------------------- |
| `core/`       | facts (`consts.ts`) and tunables (`defaults.ts`) every concept reads |
| `protocol/`   | the protocol revisions a server answers                              |
| `server/`     | the factory that builds a server instance, with its tool middleware  |
| `extensions/` | what an extension is and how it installs, and the session extension  |
| `http/`       | the HTTP handler, and recognising a `server/discover` request        |

## Upgrading the SDK

1. Renovate opens one PR that moves every `@modelcontextprotocol/*` range together (root and packages).
2. If the SDK now exports the 2026-07-28 revision, or a newer one, replace the literal in
   `packages/host/src/core/consts.ts` with a re-export. `protocol/versions.test.ts` checks it either way.
3. If the SDK now ships `ServerExtension`, back `McpExtension` with it in `packages/host/src/server/factory.ts`. The
   public shape stays the same.
4. Run the gate above. Every package's tests run on both eras.
5. Once mcp-host is released, move the SDK ranges in `cubicecho/graphql-mcp`, `cubicecho/agent-mcp-pool` and
   `cubicecho/mcp-daemon` to match, each in its own repo, then server-kit, then the apps.
