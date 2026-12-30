/**
 * Talks to several public relays at once. Every report goes to all of them and
 * is read back from all of them, so losing one loses nothing.
 */
import { KEEP_SECONDS, KIND } from '../engine/post.ts';
import type { RelayEvent } from '../engine/post.ts';

export type RelayState = 'idle' | 'connecting' | 'open' | 'closed';

/** The parts of WebSocket used here, so tests can stand in for it. */
export interface Socket {
  onopen: (() => void) | null;
  onmessage: ((message: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(text: string): void;
  close(): void;
}

interface Relay {
  url: string;
  socket: Socket | null;
  state: RelayState;
  tries: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** This relay has sent everything it had for the current area. */
  caughtUp: boolean;
}

interface Waiting {
  relays: Set<string>;
  accepted: number;
  reasons: string[];
  done: () => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface PublishResult {
  accepted: number;
  reasons: string[];
}

const PUBLISH_MS = 10000;
const FIRST_RETRY_MS = 1500;
const LONGEST_RETRY_MS = 60000;
const MOST_EVENTS = 500;

/** Instead of a list of squares: the newest prices from the whole country. */
export const EVERYWHERE = ['*'];

export class Relays {
  private relays: Relay[];
  private cells: string[] = [];
  private waiting = new Map<string, Waiting>();
  private running = false;
  private open: (url: string) => Socket;
  private onEvent: (event: unknown) => void;
  private onChange: () => void;

  constructor(urls: string[], open: (url: string) => Socket, onEvent: (event: unknown) => void, onChange: () => void) {
    this.relays = urls.map((url) => ({ url, socket: null, state: 'idle', tries: 0, timer: undefined, caughtUp: false }));
    this.open = open;
    this.onEvent = onEvent;
    this.onChange = onChange;
  }

  /** How many answer, and how many have sent all they had for this area. */
  status() {
    return {
      total: this.relays.length,
      open: this.relays.filter((r) => r.state === 'open').length,
      caughtUp: this.relays.filter((r) => r.state === 'open' && r.caughtUp).length,
      trying: this.relays.some((r) => r.state === 'connecting' && r.tries === 0),
    };
  }

  /** Ask for everything posted in these squares, or EVERYWHERE, and keep listening for more. */
  watch(cells: string[]) {
    if (cells.length === 0 || cells.join() === this.cells.join()) return;
    this.cells = cells;
    for (const relay of this.relays) {
      relay.caughtUp = false;
      if (relay.state === 'open') this.ask(relay);
    }
    this.start();
  }

  start() {
    this.running = true;
    for (const relay of this.relays) if (relay.state === 'idle' || relay.state === 'closed') this.connect(relay);
  }

  /** Hang up while nobody is looking, to spare the phone's battery and the relays. */
  stop() {
    this.running = false;
    for (const relay of this.relays) {
      clearTimeout(relay.timer);
      this.drop(relay);
      relay.state = 'idle';
      relay.tries = 0;
    }
  }

  /** Sends an event to every relay. Settles when all have answered, or after ten seconds. */
  publish(event: RelayEvent): Promise<PublishResult> {
    this.start();
    return new Promise((resolve) => {
      const finish = () => {
        const w = this.waiting.get(event.id);
        if (!w) return;
        clearTimeout(w.timer);
        this.waiting.delete(event.id);
        resolve({ accepted: w.accepted, reasons: w.reasons });
      };
      this.waiting.set(event.id, {
        relays: new Set(this.relays.map((r) => r.url)),
        accepted: 0,
        reasons: [],
        done: finish,
        timer: setTimeout(finish, PUBLISH_MS),
      });
      const text = JSON.stringify(['EVENT', event]);
      this.outbox.set(event.id, text);
      setTimeout(() => this.outbox.delete(event.id), PUBLISH_MS);
      for (const relay of this.relays) if (relay.state === 'open') relay.socket?.send(text);
    });
  }

  /** Events still waiting for a relay that's on its way back. */
  private outbox = new Map<string, string>();

  private connect(relay: Relay) {
    clearTimeout(relay.timer);
    this.drop(relay);
    relay.state = 'connecting';
    relay.caughtUp = false;
    let socket: Socket;
    try {
      socket = this.open(relay.url);
    } catch {
      this.lost(relay);
      return;
    }
    relay.socket = socket;
    socket.onopen = () => {
      relay.state = 'open';
      relay.tries = 0;
      this.ask(relay);
      for (const text of this.outbox.values()) socket.send(text);
      this.onChange();
    };
    socket.onmessage = (message) => this.hear(relay, message.data);
    socket.onclose = () => this.lost(relay);
    socket.onerror = () => this.lost(relay);
  }

  private drop(relay: Relay) {
    const socket = relay.socket;
    relay.socket = null;
    if (!socket) return;
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    try {
      socket.close();
    } catch {
      // It was already gone.
    }
  }

  private lost(relay: Relay) {
    this.drop(relay);
    relay.state = 'closed';
    for (const waiting of [...this.waiting.values()]) this.answered(waiting, relay.url, false, '');
    if (this.running) {
      const wait = Math.min(LONGEST_RETRY_MS, FIRST_RETRY_MS * 2 ** relay.tries);
      relay.tries++;
      relay.timer = setTimeout(() => this.connect(relay), wait * (0.75 + Math.random() / 2));
    }
    this.onChange();
  }

  private ask(relay: Relay) {
    if (this.cells.length === 0) return;
    const since = Math.floor(Date.now() / 1000) - KEEP_SECONDS;
    const where = this.cells[0] === EVERYWHERE[0] ? {} : { '#g': this.cells };
    relay.socket?.send(JSON.stringify(['REQ', 'prices', { kinds: [KIND], ...where, since, limit: MOST_EVENTS }]));
  }

  private hear(relay: Relay, data: unknown) {
    if (typeof data !== 'string' || data.length > 5000) return;
    let message: unknown;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    if (!Array.isArray(message)) return;
    if (message[0] === 'EVENT') this.onEvent(message[2]);
    else if (message[0] === 'EOSE' || message[0] === 'CLOSED') {
      relay.caughtUp = message[0] === 'EOSE';
      this.onChange();
    } else if (message[0] === 'OK') {
      const waiting = this.waiting.get(String(message[1]));
      if (waiting) this.answered(waiting, relay.url, message[2] === true, String(message[3] ?? ''));
    }
  }

  private answered(waiting: Waiting, url: string, ok: boolean, reason: string) {
    if (!waiting.relays.delete(url)) return;
    if (ok) waiting.accepted++;
    else if (reason) waiting.reasons.push(reason.slice(0, 120));
    if (waiting.relays.size === 0) waiting.done();
  }
}
