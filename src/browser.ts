/**
 * What a web app bundles, on its own entry because the package root reaches the HTTP handler and through it
 * `node:http` and `node:async_hooks`, which a browser bundle can't load.
 *
 * Re-exports from `@modelcontextprotocol/server` only: its root runs in a browser, so a page shares the
 * server's SDK version rather than adding a client SDK of its own.
 */
export type {
  CallToolResult,
  ContentBlock,
  ReadResourceResult,
  ResourceLink,
  Tool,
  ToolAnnotations,
} from '@modelcontextprotocol/server';
export { isSpecType, UriTemplate } from '@modelcontextprotocol/server';
