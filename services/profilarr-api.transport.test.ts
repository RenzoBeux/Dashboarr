import { testServiceConnection } from "@/lib/http-client";
import { getProfilarrJob, getProfilarrStatus, startProfilarrSync } from "@/services/profilarr-api";

const mockStore = {
  demoMode: false,
  getActiveInstanceId: () => "profilarr-instance",
  getInstance: () => ({ enabled: true }),
  getActiveUrl: () => "https://example.com/profilarr",
  getMergedHeaders: () => ({ "traefik-auth-bypass-key": "proxy-test-key" }),
  instanceSecrets: { "profilarr-instance": { apiKey: "profilarr-test-key" } },
};

jest.mock("@/store/config-store", () => ({
  useConfigStore: { getState: () => mockStore },
}));

const status = { version: "2.0.0", databases: [], arrs: [] };

function json(body: unknown, statusCode = 200) {
  return new Response(JSON.stringify(body), {
    status: statusCode,
    headers: { "Content-Type": "application/json" },
  });
}

let originalFetch: typeof global.fetch;
let fetchMock: jest.Mock;

beforeEach(() => {
  originalFetch = global.fetch;
  fetchMock = jest.fn();
  global.fetch = fetchMock;
});

afterEach(() => {
  global.fetch = originalFetch;
});

it("keeps the reverse proxy path and sends both credentials when reading status and running a sync", async () => {
  const job = { status: "success", result: { status: "success", output: "Pulled 2 updates" } };
  fetchMock
    .mockResolvedValueOnce(json(status))
    .mockResolvedValueOnce(json({ jobId: 18 }, 202))
    .mockResolvedValueOnce(json(job));

  await expect(getProfilarrStatus()).resolves.toEqual(status);
  await expect(startProfilarrSync(7)).resolves.toEqual({ jobId: 18 });
  await expect(getProfilarrJob(18)).resolves.toEqual(job);

  expect(fetchMock.mock.calls.map(([url, init]) => [url, init.method ?? "GET"])).toEqual([
    ["https://example.com/profilarr/api/v1/status", "GET"],
    ["https://example.com/profilarr/api/v1/databases/7/sync", "POST"],
    ["https://example.com/profilarr/api/v1/jobs/18", "GET"],
  ]);
  for (const [, { headers }] of fetchMock.mock.calls) {
    expect(headers.get("X-Api-Key")).toBe("profilarr-test-key");
    expect(headers.get("traefik-auth-bypass-key")).toBe("proxy-test-key");
  }
});

it("preserves the API's permission error without resending the sync", async () => {
  fetchMock.mockResolvedValueOnce(json({ message: "Forbidden" }, 403));
  await expect(startProfilarrSync(7)).rejects.toMatchObject({ status: 403 });
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it("tests the Status endpoint with the custom headers from the connection form", async () => {
  fetchMock.mockResolvedValueOnce(json(status));

  await expect(testServiceConnection("profilarr", {
    url: mockStore.getActiveUrl(),
    apiKey: "profilarr-test-key",
    customHeaders: mockStore.getMergedHeaders(),
  })).resolves.toMatchObject({ kind: "ok" });

  const [[url, { headers }]] = fetchMock.mock.calls;
  expect(url).toBe("https://example.com/profilarr/api/v1/status");
  expect(headers.get("X-Api-Key")).toBe("profilarr-test-key");
  expect(headers.get("traefik-auth-bypass-key")).toBe("proxy-test-key");
});

it("reports a proxy sign-in page as a connection error", async () => {
  fetchMock.mockResolvedValueOnce(new Response("<html>Sign in</html>", {
    headers: { "Content-Type": "text/html" },
  }));

  await expect(testServiceConnection("profilarr", { url: mockStore.getActiveUrl() }))
    .resolves.toMatchObject({ kind: "unreachable", message: expect.stringContaining("proxy") });
});
