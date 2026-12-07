/**
 * Serving over stdio, on its own entry because it reads the process's stdin and stdout.
 *
 * `serveStdio(createMcpServer({ ... }))` serves a 2026-07-28 client per connection and a 2025-era one
 * through its `initialize` handshake, from the same factory as the HTTP handler.
 */
export { type ServeStdioOptions, type StdioServerHandle, serveStdio } from '@modelcontextprotocol/server/stdio';
