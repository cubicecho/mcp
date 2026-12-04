# AGENTS.md

`cubicecho/mcp`: an npm workspaces monorepo holding every cubicecho package that depends on the MCP SDK
(`@modelcontextprotocol/*`). See [README.md](README.md) for the packages and the rules.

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
  src/                  source and *.test.ts beside it
  _agents/docs/         the package's agent docs; llms.txt is generated from them at pack time
  .releaserc.json       extends the root's
scripts/check-repo.mjs  the repo rules
```

## Upgrading the SDK

1. Renovate opens one PR that moves every `@modelcontextprotocol/*` range together (root and packages).
2. If the SDK now exports the 2026-07-28 revision, or a newer one, replace the literal in
   `packages/host/src/consts.ts` with a re-export. `versions.test.ts` checks it either way.
3. If the SDK now ships `ServerExtension`, back `McpExtension` with it in `packages/host/src/server.ts`. The
   public shape stays the same.
4. Run the gate above. Every package's tests run on both eras.

## Moving a repo in

1. `git subtree add --prefix=packages/<name> <old remote> main`.
2. Tag the import commit `<npm name>@<current version>`, so the next release continues its version line.
3. Point its `repository.directory`, `homepage` and `bugs` here, replace its `.releaserc.json` with one that
   extends the root's, and move its SDK ranges to the root pin.
4. Archive the old repo with a pointer here, after moving its open issues across.
