import type { ContentBlock } from '@modelcontextprotocol/server';
import { MODERN_PROTOCOL_VERSION } from './core/consts.ts';

/** One 2026-era JSON-RPC request, as a client sends it over HTTP. */
export interface ModernRequest {
  /** The headers a 2026-07-28 client sends with it. */
  headers: Record<string, string>;
  /** The JSON-RPC request, with the per-request `_meta` the revision requires. */
  body: { jsonrpc: '2.0'; id: number; method: string; params: { _meta: Record<string, unknown> } };
}

/**
 * Builds a 2026-07-28 request for one method, headers and body together.
 *
 * @param method - The JSON-RPC method.
 * @returns The request's headers and body.
 */
export function modernRequest(method: string): ModernRequest {
  return {
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': MODERN_PROTOCOL_VERSION,
      'mcp-method': method,
    },
    body: {
      jsonrpc: '2.0',
      id: 1,
      method,
      params: {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN_PROTOCOL_VERSION,
          'io.modelcontextprotocol/clientInfo': { name: 'mcp-host-tests', version: '1.0.0' },
          'io.modelcontextprotocol/clientCapabilities': {},
        },
      },
    },
  };
}

/**
 * Joins the text of a tool result's text blocks.
 *
 * @param blocks - The result's content.
 * @returns The text, with other kinds of block left out.
 */
export function textOf(blocks: readonly ContentBlock[]): string {
  return blocks.map((block) => (block.type === 'text' ? block.text : '')).join('');
}
