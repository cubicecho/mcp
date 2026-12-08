/**
 * Serving over stdio, on its own entry because it reads the process's stdin and stdout.
 *
 * `serveStdio(createMcpServer({ ... }))` serves a 2026-07-28 client per connection and a 2025-era one
 * through its `initialize` handshake, from the same factory as the HTTP handler.
 *
 * `StdioServerTransport` is for a server that pins one era itself, such as a test fixture that answers only the
 * 2025 handshake: `(await factory({ era: ProtocolEra.Legacy })).connect(new StdioServerTransport())`.
 */
export {
  type ServeStdioOptions,
  type StdioServerHandle,
  StdioServerTransport,
  serveStdio,
} from '@modelcontextprotocol/server/stdio';
