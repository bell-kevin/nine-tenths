/**
 * A small stand-in for a public relay: keeps the newest event per key and
 * station, answers questions about an area and passes new events on. The tests
 * use it so they never touch the real relays. A forgetful one says yes to
 * every event and drops it, which real ones do too.
 */
import { WebSocketServer } from 'ws';

export function startRelay({ port = 0, refuse = '', deaf = false, forgetful = false } = {}) {
  const mood = { forgetful };
  const server = new WebSocketServer({ port });
  const events = new Map();
  const asked = new Map();
  const heard = [];
  const tag = (e, name) => e.tags.find((t) => t[0] === name)?.[1];
  const tagged = (e, f, name) => !f[`#${name}`] || e.tags.some((t) => t[0] === name && f[`#${name}`].includes(t[1]));
  const fits = (e, filters) => filters.some((f) =>
    (!f.ids || f.ids.includes(e.id)) && (!f.kinds || f.kinds.includes(e.kind)) && (!f.since || e.created_at >= f.since) && tagged(e, f, 'g') && tagged(e, f, 't'));
  server.on('connection', (socket) => {
    asked.set(socket, new Map());
    socket.on('message', (data) => {
      const [type, ...rest] = JSON.parse(String(data));
      heard.push([type, ...rest]);
      if (deaf) return;
      const say = (...message) => socket.send(JSON.stringify(message));
      if (type === 'REQ') {
        const [name, ...filters] = rest;
        asked.get(socket).set(name, filters);
        for (const e of events.values()) if (fits(e, filters)) say('EVENT', name, e);
        say('EOSE', name);
      } else if (type === 'CLOSE') {
        asked.get(socket).delete(rest[0]);
      } else if (type === 'EVENT') {
        const [e] = rest;
        if (refuse) return say('OK', e.id, false, refuse);
        if (mood.forgetful) return say('OK', e.id, true, '');
        if (e.kind === 5) {
          for (const [slot, old] of events) if (old.pubkey === e.pubkey && e.tags.some((t) => t[0] === 'e' && t[1] === old.id)) events.delete(slot);
        } else {
          const slot = `${e.kind}:${e.pubkey}:${tag(e, 'd')}`;
          const old = events.get(slot);
          if (!old || e.created_at > old.created_at) events.set(slot, e);
          for (const [other, questions] of asked) for (const [name, filters] of questions) if (other.readyState === 1 && fits(e, filters)) other.send(JSON.stringify(['EVENT', name, e]));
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
        mood,
        hangUp: () => server.clients.forEach((c) => c.terminate()),
        stop: () => new Promise((done) => {
          server.clients.forEach((c) => c.terminate());
          server.close(done);
        }),
      }),
    );
  });
}
