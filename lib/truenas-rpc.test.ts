import { readTrueNasOverview, TrueNasAuthError } from "./truenas-rpc";

class MockSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static instances: MockSocket[] = [];

  readyState = MockSocket.CONNECTING;
  onopen: (() => void) | null = null;
  onmessage: ((message: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  send = jest.fn<void, [string]>();
  close = jest.fn();

  constructor(
    public url: string,
    _protocols?: string[],
    public options?: { headers: Record<string, string> },
  ) {
    MockSocket.instances.push(this);
  }

  open() {
    this.readyState = MockSocket.OPEN;
    this.onopen?.();
  }

  receive(message: object) {
    this.onmessage?.({ data: JSON.stringify({ jsonrpc: "2.0", ...message }) });
  }

  get requests() {
    return this.send.mock.calls.map(([body]) => JSON.parse(body));
  }
}

const originalSocket = global.WebSocket;

beforeEach(() => {
  MockSocket.instances = [];
  global.WebSocket = MockSocket as unknown as typeof WebSocket;
});

afterEach(() => {
  global.WebSocket = originalSocket;
  jest.useRealTimers();
});

function request(signal?: AbortSignal) {
  const result = readTrueNasOverview(
    "https://nas.example/nas/",
    " monitoring ",
    " local-key ",
    { "X-Proxy-Token": "proxy-key" },
    signal,
  );
  return { result, socket: MockSocket.instances[0] };
}

it("authenticates and reads only system and pool information over WSS", async () => {
  const { result, socket } = request();
  expect(socket.url).toBe("wss://nas.example/nas/api/current");
  expect(socket.options?.headers).toEqual({ "X-Proxy-Token": "proxy-key" });
  expect(socket.send).not.toHaveBeenCalled();
  socket.open();
  expect(socket.requests).toEqual([{
    jsonrpc: "2.0", id: 1, method: "auth.login_ex",
    params: [{ mechanism: "API_KEY_PLAIN", username: "monitoring", api_key: "local-key", login_options: { user_info: false } }],
  }]);

  socket.receive({ id: 1, result: { response_type: "SUCCESS", user_info: null } });
  expect(socket.requests.slice(1)).toEqual([
    { jsonrpc: "2.0", id: 2, method: "system.info", params: [] },
    { jsonrpc: "2.0", id: 3, method: "pool.query", params: [[], {
      select: ["id", "name", "status", "warning", "healthy", "size", "allocated", "free"],
    }] },
  ]);

  socket.receive({ id: 3, result: [
    { id: 1, name: "data", status: "ONLINE", healthy: true, allocated: 0, size: 2048, free: 2048 },
    { id: 2, name: "archive", status: "OFFLINE", healthy: false, allocated: null, size: null, free: null },
  ] });
  socket.receive({ id: 2, result: {
    hostname: "nas", version: "25.04.2.6", model: "CPU",
    physmem: 32768, uptime: "2 days", system_serial: "not displayed",
  } });
  await expect(result).resolves.toEqual({
    system: { hostname: "nas", version: "25.04.2.6", model: "CPU", memory: 32768, uptime: "2 days" },
    pools: [
      { id: 1, name: "data", status: "ONLINE", warning: false, allocated: 0, size: 2048, free: 2048 },
      { id: 2, name: "archive", status: "OFFLINE", warning: true, allocated: null, size: null, free: null },
    ],
  });
  expect(socket.close).toHaveBeenCalledTimes(1);
});

it.each([
  "http://nas.example",
  "https://user:pass@nas.example",
  "https://nas.example/?key=secret",
  "https://nas.example/#fragment",
  "https://nas.example\\@other.example",
])("rejects %s before opening a socket", async (url) => {
  await expect(readTrueNasOverview(url, "monitoring", "local-key", {})).rejects.toThrow();
  expect(MockSocket.instances).toHaveLength(0);
});

it("reports a rejected key without requesting any data", async () => {
  const { result, socket } = request();
  socket.open();
  socket.receive({ id: 1, result: { response_type: "AUTH_ERR" } });
  await expect(result).rejects.toBeInstanceOf(TrueNasAuthError);
  expect(socket.send).toHaveBeenCalledTimes(1);
  expect(socket.close).toHaveBeenCalledTimes(1);
});

it("classifies permissions errors without surfacing the raw server response", async () => {
  const { result, socket } = request();
  socket.open();
  socket.receive({ id: 1, result: { response_type: "SUCCESS" } });
  socket.receive({ id: 3, error: { code: -32001, message: "secret error", data: { errname: "EPERM" } } });
  await expect(result).rejects.toEqual(new TrueNasAuthError(
    "The TrueNAS API key needs read access to system and pool information.",
  ));
  expect(socket.close).toHaveBeenCalledTimes(1);
});

it("cancels an incomplete connection and closes any late handshake", async () => {
  const controller = new AbortController();
  const { result, socket } = request(controller.signal);
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  socket.open();
  expect(socket.send).not.toHaveBeenCalled();
  expect(socket.close).toHaveBeenCalledTimes(1);
});

it("times out when the server leaves an opened socket unanswered", async () => {
  jest.useFakeTimers();
  const { result, socket } = request();
  socket.open();
  jest.advanceTimersByTime(8000);
  await expect(result).rejects.toThrow("TrueNAS request timed out.");
  expect(socket.close).toHaveBeenCalledTimes(1);
});
