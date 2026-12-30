/**
 * Talks to several public relays at once. Every report goes to all of them and
 * is read back from all of them, so losing one loses nothing.
 *
 * A relay can say yes to a report and still drop it. So this phone asks each one
 * to show its reports again, on every connection, and whoever doesn't have one
 * gets it once more. Only a report that was shown back counts as shared.
 */
import { ABOUT, KEEP_SECONDS, KIND } from '../engine/post.ts';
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
  /** This phone's own reports that it has shown back on this connection. */
  has: Set<string>;
  /** Ones it was asked for and didn't have. */
  lacks: Set<string>;
  /** Ones it was given on this connection, and how often it was asked to show them since. */
  given: Map<string, number>;
  /** Questions that are still open: their name, and the reports they're about. */
  looks: Map<string, string[]>;
}

interface Waiting {
  relays: Set<string>;
  kept: number;
  reasons: string[];
  done: () => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface PublishResult {
  /** How many relays really have it by now. The others are still being asked. */
  kept: number;
  reasons: string[];
}

const PUBLISH_MS = 10000;
const FIRST_RETRY_MS = 1500;
const LONGEST_RETRY_MS = 60000;
const MOST_EVENTS = 500;
/** A relay that said yes may need a moment before it can show a report. */
const LOOK_AGAIN_MS = 1500;
const MOST_LOOKS = 3;
const LOOK = 'own';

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
  /** This phone's own reports, which every relay should have. */
  private own: () => RelayEvent[];
  /** Whether one of them may be sent again without asking the person. */
  private mayGive: (id: string) => boolean;
  private looks = 0;

  constructor(urls: string[], open: (url: string) => Socket, onEvent: (event: unknown) => void, onChange: () => void, own: () => RelayEvent[] = () => [], mayGive: (id: string) => boolean = () => true) {
    this.relays = urls.map((url) => ({ url, socket: null, state: 'idle', tries: 0, timer: undefined, caughtUp: false, has: new Set(), lacks: new Set(), given: new Map(), looks: new Map() }));
    this.open = open;
    this.onEvent = onEvent;
    this.onChange = onChange;
    this.own = own;
    this.mayGive = mayGive;
  }

  /** Whether a relay has this report. Null while that isn't known: they haven't all answered yet. */
  has(id: string): boolean | null {
    if (this.relays.some((r) => r.has.has(id))) return true;
    const open = this.relays.filter((r) => r.state === 'open');
    return open.length > 0 && open.every((r) => r.lacks.has(id)) && !this.relays.some((r) => r.state === 'connecting' && r.tries === 0) ? false : null;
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

  /**
   * Sends an event to every relay. Settles as soon as one has it for sure, when all have failed, or after ten seconds.
   * The rest get it all the same.
   */
  publish(event: RelayEvent): Promise<PublishResult> {
    this.start();
    return new Promise((resolve) => {
      const finish = () => {
        const w = this.waiting.get(event.id);
        if (!w) return;
        clearTimeout(w.timer);
        this.waiting.delete(event.id);
        resolve({ kept: w.kept, reasons: w.reasons });
      };
      this.waiting.set(event.id, {
        relays: new Set(this.relays.map((r) => r.url)),
        kept: 0,
        reasons: [],
        done: finish,
        timer: setTimeout(finish, PUBLISH_MS),
      });
      this.outbox.set(event.id, event);
      setTimeout(() => this.outbox.delete(event.id), PUBLISH_MS);
      for (const relay of this.relays) if (relay.state === 'open') this.give(relay, event);
    });
  }

  /** Events on their way out, also to a relay that's only just coming back. */
  private outbox = new Map<string, RelayEvent>();

  private give(relay: Relay, event: RelayEvent) {
    relay.given.set(event.id, 0);
    relay.socket?.send(JSON.stringify(['EVENT', event]));
  }

  private ours = (id: string) => this.outbox.get(id) ?? this.own().find((e) => e.id === id);

  /** Asks a relay to show these reports. */
  private look(relay: Relay, ids: string[]) {
    if (ids.length === 0) return;
    const name = `${LOOK}${++this.looks}`;
    relay.looks.set(name, ids);
    for (const id of ids) if (relay.given.has(id)) relay.given.set(id, (relay.given.get(id) ?? 0) + 1);
    relay.socket?.send(JSON.stringify(['REQ', name, { ids }]));
  }

  /** It has shown all it has of the reports it was asked for. What's missing, it gets. */
  private looked(relay: Relay, name: string, ids: string[]) {
    relay.looks.delete(name);
    relay.socket?.send(JSON.stringify(['CLOSE', name]));
    for (const id of ids) {
      const event = this.ours(id);
      if (!event || relay.has.has(id)) continue;
      relay.lacks.add(id);
      if (!this.outbox.has(id) && !this.mayGive(id)) continue;
      const looks = relay.given.get(id);
      const { socket } = relay;
      if (looks === undefined) this.give(relay, event);
      else if (looks < MOST_LOOKS) setTimeout(() => relay.socket === socket && !relay.has.has(id) && this.look(relay, [id]), LOOK_AGAIN_MS);
      else this.answered(id, relay.url, false, '');
    }
    this.onChange();
  }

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
      this.look(relay, [...new Set([...this.outbox.keys(), ...this.own().map((e) => e.id)])]);
      this.onChange();
    };
    socket.onmessage = (message) => this.hear(relay, message.data);
    socket.onclose = () => this.lost(relay);
    socket.onerror = () => this.lost(relay);
  }

  private drop(relay: Relay) {
    const socket = relay.socket;
    relay.socket = null;
    // The next connection starts from scratch: a relay can lose things while it's away.
    for (const list of [relay.has, relay.lacks, relay.given, relay.looks]) list.clear();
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
    for (const id of [...this.waiting.keys()]) this.answered(id, relay.url, false, '');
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
    // What people say about the stations themselves lasts longer than a price, so it's a question of its own.
    relay.socket?.send(JSON.stringify(['REQ', 'prices', { kinds: [KIND], ...where, since, limit: MOST_EVENTS }, { kinds: [KIND], '#t': [ABOUT], ...where, limit: MOST_EVENTS }]));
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
    if (message[0] === 'EVENT') {
      const id = String((message[2] as { id?: unknown } | null)?.id);
      if (this.ours(id)) this.shown(relay, id);
      this.onEvent(message[2]);
    } else if (message[0] === 'EOSE' || message[0] === 'CLOSED') {
      const name = String(message[1]);
      const ids = relay.looks.get(name);
      if (ids) this.looked(relay, name, ids);
      if (name.startsWith(LOOK)) return;
      relay.caughtUp = message[0] === 'EOSE';
      this.onChange();
    } else if (message[0] === 'OK') {
      const id = String(message[1]);
      const event = this.ours(id);
      if (message[2] !== true) this.answered(id, relay.url, false, String(message[3] ?? ''));
      // Relays needn't keep a note that asks to delete something, so there's nothing more to see.
      else if (event && event.kind !== KIND) this.answered(id, relay.url, true, '');
      else if (event && !relay.has.has(id)) this.look(relay, [id]);
    }
  }

  /** Here is one of this phone's own reports, so this relay really has it. */
  private shown(relay: Relay, id: string) {
    if (relay.has.has(id)) return;
    relay.has.add(id);
    relay.lacks.delete(id);
    this.answered(id, relay.url, true, '');
    this.onChange();
  }

  private answered(id: string, url: string, kept: boolean, reason: string) {
    const waiting = this.waiting.get(id);
    if (!waiting?.relays.delete(url)) return;
    if (kept) waiting.kept++;
    else if (reason) waiting.reasons.push(reason.slice(0, 120));
    if (kept || waiting.relays.size === 0) waiting.done();
  }
}
