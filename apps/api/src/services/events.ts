import { EventEmitter } from 'node:events';

/** Real-time signals. They carry no content, only what to refetch. */
export type LiveEvent =
  | { type: 'message'; conversationId: string }
  | { type: 'conversation'; conversationId: string }
  | { type: 'match' }
  | { type: 'request' };

export interface EventBus {
  publish(userId: string, event: LiveEvent): void;
  subscribe(userId: string, listener: (event: LiveEvent) => void): () => void;
}

/**
 * In-process bus: correct for a single API instance. Running several
 * instances needs a shared bus (for example PostgreSQL LISTEN/NOTIFY).
 */
export class LocalEventBus implements EventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(0);
  }

  publish(userId: string, event: LiveEvent): void {
    this.emitter.emit(userId, event);
  }

  subscribe(userId: string, listener: (event: LiveEvent) => void): () => void {
    this.emitter.on(userId, listener);
    return () => this.emitter.off(userId, listener);
  }
}
