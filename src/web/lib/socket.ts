type Handler = (data: unknown) => void;

const handlers = new Map<string, Set<Handler>>();
const statusListeners = new Set<(up: boolean) => void>();
let socket: WebSocket | undefined;
let retryMs = 1000;
let up = false;

const setUp = (value: boolean) => {
  up = value;
  statusListeners.forEach((l) => l(value));
};

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  socket = new WebSocket(`${proto}://${location.host}/ws`);
  socket.onopen = () => {
    retryMs = 1000;
    setUp(true);
  };
  socket.onmessage = (e) => {
    try {
      const { topic, data } = JSON.parse(String(e.data)) as { topic: string; data: unknown };
      handlers.get(topic)?.forEach((h) => h(data));
    } catch {
      // ignore malformed frames
    }
  };
  socket.onclose = () => {
    setUp(false);
    socket = undefined;
    if (handlers.size > 0 || statusListeners.size > 0) setTimeout(connect, (retryMs = Math.min(retryMs * 2, 15_000)));
  };
}

/** One shared WebSocket for the whole app; it reconnects with backoff and starts on first use. */
export function subscribe(topic: string, handler: Handler): () => void {
  if (!socket) connect();
  const set = handlers.get(topic) ?? new Set<Handler>();
  set.add(handler);
  handlers.set(topic, set);
  return () => void set.delete(handler);
}

export function onSocketStatus(listener: (up: boolean) => void): () => void {
  if (!socket) connect();
  statusListeners.add(listener);
  listener(up);
  return () => void statusListeners.delete(listener);
}
