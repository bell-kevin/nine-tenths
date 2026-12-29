/**
 * A small stand-in for a public relay: keeps the newest event per key and
 * station, answers questions about an area and passes new events on. The tests
 * use it so they never touch the real relays.
 */
import { WebSocketServer } from 'ws';

export function startRelay({ port = 0, refuse = '', deaf = false } = {}) {
  const server = new WebSocketServer({ port });
  const events = new Map();
  const asked = new Map();
  const heard = [];
  const tag = (e, name) => e.tags.find((t) => t[0] === name)?.[1];
  const fits = (e, f) =>
    (!f.kinds || f.kinds.includes(e.kind)) && (!f.since || e.created_at >= f.since) && (!f['#g'] || e.tags.some((t) => t[0] === 'g' && f['#g'].includes(t[1])));
  server.on('connection', (socket) => {
    socket.on('message', (data) => {
      const [type, ...rest] = JSON.parse(String(data));
      heard.push([type, ...rest]);
      if (deaf) return;
      const say = (...message) => socket.send(JSON.stringify(message));
      if (type === 'REQ') {
        const [name, filter] = rest;
        asked.set(socket, { name, filter });
        for (const e of events.values()) if (fits(e, filter)) say('EVENT', name, e);
        say('EOSE', name);
      } else if (type === 'EVENT') {
        const [e] = rest;
        if (refuse) return say('OK', e.id, false, refuse);
        if (e.kind === 5) {
          for (const [slot, old] of events) if (old.pubkey === e.pubkey && e.tags.some((t) => t[0] === 'e' && t[1] === old.id)) events.delete(slot);
        } else {
          const slot = `${e.kind}:${e.pubkey}:${tag(e, 'd')}`;
          const old = events.get(slot);
          if (!old || e.created_at > old.created_at) events.set(slot, e);
          for (const [other, { name, filter }] of asked) if (other.readyState === 1 && fits(e, filter)) other.send(JSON.stringify(['EVENT', name, e]));
        }
        say('OK', e.id, true, '');
      }
    });
  });
  return new Promise((resolve) => {
    server.on('listening', () =>
      resolve({
        url: `ws://127.0.0.1:${server.address().port}`,
        events,
        heard,
        hangUp: () => server.clients.forEach((c) => c.terminate()),
        stop: () => new Promise((done) => {
          server.clients.forEach((c) => c.terminate());
          server.close(done);
        }),
      }),
    );
  });
}
