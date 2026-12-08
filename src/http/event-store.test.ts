import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { JSONRPCMessage } from '@modelcontextprotocol/server';
import { BoundedEventStore } from './event-store.ts';

const note = (method: string): JSONRPCMessage => ({ jsonrpc: '2.0', method });

/**
 * Replays after an event id into a list.
 *
 * @param store - The store.
 * @param lastEventId - The last id the client saw.
 * @returns The stream replayed and the methods sent.
 */
async function replay(store: BoundedEventStore, lastEventId: string) {
  const sent: string[] = [];
  const streamId = await store.replayEventsAfter(lastEventId, {
    send: async (_id, message) => {
      sent.push('method' in message ? message.method : '');
    },
  });
  return { streamId, sent };
}

describe('BoundedEventStore', () => {
  test("replays only the later messages of the event's own stream, skipping priming events", async () => {
    const store = new BoundedEventStore(10);
    const first = await store.storeEvent('get', note('a'));
    await store.storeEvent('post', note('other'));
    await store.storeEvent('get', {} as JSONRPCMessage);
    await store.storeEvent('get', note('b'));
    assert.equal(await store.getStreamIdForEventId(first), 'get');
    assert.deepEqual(await replay(store, first), { streamId: 'get', sent: ['b'] });
  });

  test('drops the oldest past its capacity, so its id is unknown', async () => {
    const store = new BoundedEventStore(2);
    const first = await store.storeEvent('get', note('a'));
    const second = await store.storeEvent('get', note('b'));
    await store.storeEvent('get', note('c'));
    assert.equal(await store.getStreamIdForEventId(first), undefined);
    assert.deepEqual(await replay(store, first), { streamId: '', sent: [] });
    assert.deepEqual(await replay(store, second), { streamId: 'get', sent: ['c'] });
  });
});
