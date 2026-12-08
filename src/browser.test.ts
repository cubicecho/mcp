import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, test } from 'node:test';

describe('the browser entry', () => {
  test('imports nothing but the server SDK root, so no node: builtin reaches a bundle', async () => {
    const source = await readFile(new URL('./browser.ts', import.meta.url), 'utf8');
    const specifiers = new Set([...source.matchAll(/from '([^']+)'/g)].map((match) => match[1]));
    assert.deepEqual([...specifiers], ['@modelcontextprotocol/server']);
  });

  test('expands a resource template', async () => {
    const { UriTemplate } = await import('./browser.ts');
    assert.equal(
      new UriTemplate('notes://{folder}/{name}').expand({ folder: 'work', name: 'todo' }),
      'notes://work/todo',
    );
  });
});

describe('the stdio entry', () => {
  test('re-exports the transport, for a server that pins its own era', async () => {
    const stdio = await import('./stdio.ts');
    assert.equal(typeof stdio.StdioServerTransport, 'function');
    assert.equal(typeof stdio.serveStdio, 'function');
  });
});
