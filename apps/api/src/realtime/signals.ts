import { randomUUID } from "node:crypto";

export const SIGNAL_TYPES = ["queue", "appointments", "patients", "org", "catalog", "layout", "signout"] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];

/** Who hears a signal. */
export const topic = {
  chamber: (id: string) => `chamber:${id}`,
  user: (id: string) => `user:${id}`,
  clinic: (id: string) => `clinic:${id}`,
  session: (id: string) => `session:${id}`,
  all: "all",
};

type Listener = (type: SignalType) => void;
type Wire = { from: string; topics: string[]; types: SignalType[] };

/**
 * Hands signals to the devices connected to this server, and to the other
 * servers through `send`. A signal says only what kind of thing changed:
 * devices reload it through the normal API, which checks what they may see.
 */
export class SignalHub {
  private readonly listeners = new Map<string, Set<Listener>>();
  /** Random, so a server knows its own messages when they come back. */
  private readonly me = randomUUID();

  constructor(private readonly send: (message: string) => void = () => undefined) {}

  publish(topics: string[], types: SignalType[]) {
    const to = [...new Set(topics)];
    if (!to.length || !types.length) return;
    this.deliver(to, types);
    this.send(JSON.stringify({ from: this.me, topics: to, types } satisfies Wire));
  }

  /** A message from the other servers. */
  receive(message: string) {
    let m: Partial<Wire>;
    try {
      m = JSON.parse(message) as Partial<Wire>;
    } catch {
      return;
    }
    if (m.from === this.me || !Array.isArray(m.topics) || !Array.isArray(m.types)) return;
    this.deliver(m.topics, m.types.filter((t) => SIGNAL_TYPES.includes(t)));
  }

  listen(topics: string[], listener: Listener): () => void {
    for (const t of topics) {
      if (!this.listeners.has(t)) this.listeners.set(t, new Set());
      this.listeners.get(t)!.add(listener);
    }
    return () => {
      for (const t of topics) {
        const set = this.listeners.get(t);
        set?.delete(listener);
        if (!set?.size) this.listeners.delete(t);
      }
    };
  }

  /** Tells only this server's devices, for changes each server detects itself. */
  publishLocal(topics: string[], types: SignalType[]) {
    this.deliver([...new Set(topics)], types);
  }

  /** A device listening to several of the topics is told once. */
  private deliver(topics: string[], types: SignalType[]) {
    const who = new Set(topics.flatMap((t) => [...(this.listeners.get(t) ?? [])]));
    for (const listener of who) for (const type of types) listener(type);
  }
}
