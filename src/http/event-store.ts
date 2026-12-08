import type { EventId, EventStore, JSONRPCMessage, StreamId } from '@modelcontextprotocol/server';

/** One stored message, under the id its SSE event carried. */
interface StoredEvent {
  /** The SSE event id. */
  id: EventId;
  /** The stream it was written to: a POST's response stream, or the session's GET stream. */
  streamId: StreamId;
  /** The message. A priming event stores `{}`, which is never replayed. */
  message: JSONRPCMessage;
}

/**
 * One 2025-era session's replay buffer for `Last-Event-ID`, in memory and bounded: past `capacity`
 * messages the oldest is dropped, so a client that reconnects too late is told its event id is unknown.
 */
export class BoundedEventStore implements EventStore {
  readonly #capacity: number;
  readonly #events: StoredEvent[] = [];
  #next = 0;

  /**
   * @param capacity - The most messages kept; at least 1.
   */
  constructor(capacity: number) {
    this.#capacity = capacity;
  }

  /**
   * Keeps a message written to a stream.
   *
   * @param streamId - The stream it was written to.
   * @param message - The message.
   * @returns The id its SSE event carries.
   */
  async storeEvent(streamId: StreamId, message: JSONRPCMessage): Promise<EventId> {
    this.#next += 1;
    const id = `${this.#next}`;
    this.#events.push({ id, streamId, message });
    if (this.#events.length > this.#capacity) {
      this.#events.shift();
    }
    return id;
  }

  /**
   * The stream an event was written to.
   *
   * @param eventId - The event id a client sent as `Last-Event-ID`.
   * @returns The stream, or `undefined` when the id is unknown or has been dropped.
   */
  async getStreamIdForEventId(eventId: EventId): Promise<StreamId | undefined> {
    return this.#find(eventId)?.streamId;
  }

  /**
   * Sends what was written to an event's stream after it.
   *
   * @param lastEventId - The last event id the client saw.
   * @param sink - Where each replayed message goes.
   * @param sink.send - Writes one message under its event id.
   * @returns The stream replayed, or `''` when the id is unknown.
   */
  async replayEventsAfter(
    lastEventId: EventId,
    { send }: { send: (eventId: EventId, message: JSONRPCMessage) => Promise<void> },
  ): Promise<StreamId> {
    const last = this.#find(lastEventId);
    if (last === undefined) {
      return '';
    }
    const later = this.#events.slice(this.#events.indexOf(last) + 1);
    for (const event of later) {
      const isPriming = Object.hasOwn(event.message, 'jsonrpc') === false;
      if (event.streamId === last.streamId && isPriming === false) {
        await send(event.id, event.message);
      }
    }
    return last.streamId;
  }

  /**
   * Finds a stored event.
   *
   * @param eventId - Its id.
   * @returns The event, or `undefined`.
   */
  #find(eventId: EventId): StoredEvent | undefined {
    return this.#events.find((event) => event.id === eventId);
  }
}
