import type { DocumentEvent } from "../documents/document-dto.js";

type Listener = (event: DocumentEvent) => void;

/**
 * Open event streams in this API process, by user. An event published for a user
 * reaches only that user's streams.
 */
export class EventHub {
  readonly #listeners = new Map<string, Set<Listener>>();

  subscribe(userId: string, listener: Listener): () => void {
    let set = this.#listeners.get(userId);
    if (!set) {
      set = new Set();
      this.#listeners.set(userId, set);
    }
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.#listeners.delete(userId);
    };
  }

  publish(userId: string, event: DocumentEvent): void {
    for (const listener of this.#listeners.get(userId) ?? []) listener(event);
  }

  /** Only for events that carry no user data, such as "resync". */
  broadcast(event: Extract<DocumentEvent, { type: "resync" }>): void {
    for (const set of this.#listeners.values()) for (const listener of set) listener(event);
  }

  get connectionCount(): number {
    let count = 0;
    for (const set of this.#listeners.values()) count += set.size;
    return count;
  }
}
