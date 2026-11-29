import { AuthProxyResponseError, testServiceConnection } from "@/lib/http-client";
import {
  dozzleActions, getDozzleCapabilities, getDozzleContainers, runDozzleAction, streamDozzleLogs,
  type DozzleContainer,
} from "@/services/dozzle-api";
import { fetch } from "expo/fetch";

const base = "https://example.com/dozzle";
const instanceId = "dozzle-instance";
const container: DozzleContainer = {
  host: "test-host", id: "abcdef", name: "Media", image: "test/media:latest", state: "running",
};
const mockStore = {
  demoMode: false,
  getInstance: () => ({ enabled: true }),
  getActiveUrl: () => "https://example.com/dozzle",
  getMergedHeaders: () => ({ "traefik-auth-bypass-key": "proxy-test-key" }),
};

jest.mock("@/store/config-store", () => ({
  useConfigStore: { getState: () => mockStore },
}));
jest.mock("expo/fetch", () => ({ fetch: jest.fn() }));

const fetchMock = jest.mocked(fetch);

function reply(response: Response) {
  fetchMock.mockResolvedValueOnce(response as Awaited<ReturnType<typeof fetch>>);
}

function events(...chunks: string[]) {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  }), { headers: { "Content-Type": "text/event-stream" } });
}

beforeEach(() => fetchMock.mockReset());

it("uses the configured proxy path and headers for the initial container snapshot", async () => {
  reply(events("retry: 3000\n\nevent: server-version\ndata: {}\n\nevent: contain",
    `ers-changed\r\ndata: ${JSON.stringify([container])}\r\n\r\n`,
    "event: containers-changed\ndata: []\n\n"));

  await expect(getDozzleContainers(instanceId, base)).resolves.toEqual([container]);
  expect(fetchMock).toHaveBeenCalledWith(`${base}/api/events/stream`, expect.objectContaining({
    headers: { accept: "text/event-stream", "traefik-auth-bypass-key": "proxy-test-key" },
    credentials: "omit",
    redirect: "manual",
  }));
});

it("reads effective Dozzle permissions and respects host restrictions and container state", async () => {
  const config = { mode: "server", enableActions: true, enableUpdates: false,
    hosts: [{ id: "readonly", name: "Read only", actionsDisabled: true }] };
  reply(new Response(`<script type="application/json" id="config__json">${JSON.stringify(config)}</script>`));
  const capabilities = await getDozzleCapabilities(instanceId, base);
  expect(dozzleActions(container, capabilities)).toEqual(["restart", "stop"]);
  expect(dozzleActions({ ...container, host: "readonly" }, capabilities)).toEqual([]);
  expect(dozzleActions({ ...container, state: "exited" }, capabilities)).toEqual(["start"]);
  expect(dozzleActions(container, { ...config, enableUpdates: true })).toContain("update");
});

it("sends a single confirmed command with JSON content type and requires a Dozzle response", async () => {
  reply(new Response(null, { status: 204 }));
  await expect(runDozzleAction(instanceId, base, container, "restart", jest.fn())).resolves.toBeUndefined();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith(`${base}/api/hosts/test-host/containers/abcdef/actions/restart`,
    expect.objectContaining({ method: "POST", headers: expect.objectContaining({ "content-type": "application/json" }) }));

  await expect(runDozzleAction(instanceId, "https://other.example.com", container, "stop", jest.fn()))
    .rejects.toThrow("URL changed");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("distinguishes a finished update from rollback or a lost connection", async () => {
  const progress = jest.fn();
  reply(events('event: update-progress\ndata: {"status":"pulling"}\n\nevent: update-progress\ndata: {"status":"done"}\n\n'));
  reply(events('event: update-progress\ndata: {"status":"rolled-back"}\n\n'));
  reply(events('event: update-progress\ndata: {"status":"recreating"}\n\n'));

  await expect(runDozzleAction(instanceId, base, container, "update", progress)).resolves.toBe("done");
  expect(progress).toHaveBeenCalledWith("pulling");
  await expect(runDozzleAction(instanceId, base, container, "update", progress)).rejects.toThrow("rolled back");
  await expect(runDozzleAction(instanceId, base, container, "update", progress)).rejects.toThrow("before confirming");
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it("streams stdout and stderr from Dozzle's host-qualified log endpoint", async () => {
  reply(events(':ping\n\ndata: {"ts":123,"m":"caf', 'é &lt;ready&gt;","s":"stdout","id":7}\nid: 7\n\n',
    'event: container-event\ndata: {}\n\ndata: {"ts":124,"rm":"Traceback","s":"stderr"}\n\n'));
  const opened = jest.fn();
  const line = jest.fn();

  await streamDozzleLogs(instanceId, base, container, new AbortController().signal, { opened, line });
  expect(opened).toHaveBeenCalled();
  expect(line.mock.calls.map(([log]) => [log.text, log.stream])).toEqual([
    ["café <ready>", "stdout"],
    ["Traceback", "stderr"],
  ]);
  expect(fetchMock).toHaveBeenCalledWith(
    `${base}/api/containers/logs/stream?container=test-host%2Fabcdef&stdout=1&stderr=1`,
    expect.anything(),
  );
});

it("rejects a proxy login page and accepts Dozzle's version response", async () => {
  reply(new Response("<html>Sign in</html>", { headers: { "Content-Type": "text/html" } }));
  await expect(getDozzleContainers(instanceId, base)).rejects.toBeInstanceOf(AuthProxyResponseError);

  reply(new Response("<pre>v11.5.0</pre>", { headers: { "Content-Type": "text/html" } }));
  await expect(testServiceConnection("dozzle", { url: base })).resolves.toMatchObject({ kind: "ok" });
});
