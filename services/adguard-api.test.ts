// Transport-level tests for AdGuard Home's cookie-session client (#575):
// reverse proxies / Cloudflare Access returning 200 or 403 HTML must surface
// as AuthProxyResponseError instead of handing raw HTML strings to callers.
const mockKeychain = new Map<string, string>();
const mockConfig = {
  url: "https://adguard.example.com",
  username: "admin",
  password: "secret",
};

jest.mock("@/store/config-store", () => ({
  useConfigStore: {
    getState: () => ({
      demoMode: false,
      isOnLan: true,
      treatVpnAsHome: false,
      serviceInstances: {
        adguard: [
          {
            id: "agh-1",
            enabled: true,
            name: "AdGuard Home",
            localUrl: mockConfig.url,
            remoteUrl: "",
            useRemote: false,
          },
        ],
      },
      activeInstance: { adguard: "agh-1" },
      globalCustomHeaders: {},
      getActiveInstanceId: () => "agh-1",
      getInstance: (_kind: string, id: string) =>
        id === "agh-1"
          ? {
              id,
              enabled: true,
              name: "AdGuard Home",
              localUrl: mockConfig.url,
              remoteUrl: "",
              useRemote: false,
            }
          : undefined,
      getActiveUrl: () => mockConfig.url,
      getMergedHeaders: () => ({}),
      instanceSecrets: {
        "agh-1": {
          username: mockConfig.username,
          password: mockConfig.password,
        },
      },
    }),
  },
}));
jest.mock("@/store/storage", () => ({
  getSecret: jest.fn(async (key: string) => mockKeychain.get(key) ?? null),
  setSecret: jest.fn(async (key: string, value: string) => {
    mockKeychain.set(key, value);
  }),
  deleteSecret: jest.fn(async (key: string) => {
    mockKeychain.delete(key);
  }),
}));

import { AuthProxyResponseError } from "@/lib/http-client";
import {
  AdguardHttpError,
  adguardClearSession,
  adguardHealthCheck,
  adguardLogin,
  getStats,
  setProtection,
} from "@/services/adguard-api";

const HTML_PROXY_PAGE =
  "<!DOCTYPE html><html><head><title>Sign in</title></head><body>Cloudflare Access</body></html>";

function mockResponse(
  status: number,
  body: string,
  contentType = "text/plain; charset=utf-8",
  extraHeaders: Record<string, string> = {},
) {
  const headers = new Headers({
    "content-type": contentType,
    ...extraHeaders,
  });
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers,
    text: async () => body,
    json: async () => JSON.parse(body),
  };
}

describe("services/adguard-api transport guards (#575)", () => {
  const originalFetch = global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(async () => {
    mockKeychain.clear();
    mockConfig.username = "admin";
    mockConfig.password = "secret";
    await adguardClearSession("agh-1");
    fetchSpy = jest.fn();
    global.fetch = fetchSpy as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it("throws AuthProxyResponseError when /control/login returns 200 HTML", async () => {
    fetchSpy.mockResolvedValueOnce(
      mockResponse(200, HTML_PROXY_PAGE, "text/html; charset=utf-8"),
    );

    await expect(adguardLogin("agh-1")).rejects.toBeInstanceOf(
      AuthProxyResponseError,
    );
    expect(mockKeychain.size).toBe(0);
  });

  it("throws AuthProxyResponseError when /control/stats returns 200 HTML", async () => {
    fetchSpy
      .mockResolvedValueOnce(
        mockResponse(200, "OK", "text/plain", {
          "set-cookie": "agh_session=tok123; Path=/; HttpOnly",
        }),
      )
      .mockResolvedValueOnce(
        mockResponse(200, HTML_PROXY_PAGE, "text/html; charset=utf-8"),
      );

    await expect(getStats(undefined, "agh-1")).rejects.toBeInstanceOf(
      AuthProxyResponseError,
    );
  });

  it("throws AuthProxyResponseError on 403 HTML without retrying login", async () => {
    mockConfig.username = "";
    mockConfig.password = "";
    fetchSpy.mockResolvedValueOnce(
      mockResponse(403, HTML_PROXY_PAGE, "text/html; charset=utf-8"),
    );

    await expect(getStats(undefined, "agh-1")).rejects.toBeInstanceOf(
      AuthProxyResponseError,
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("throws AdguardHttpError when /control/stats returns non-JSON plain text", async () => {
    mockConfig.username = "";
    mockConfig.password = "";
    fetchSpy.mockResolvedValueOnce(
      mockResponse(200, "unexpected plain text", "text/plain"),
    );

    await expect(getStats(undefined, "agh-1")).rejects.toBeInstanceOf(
      AdguardHttpError,
    );
  });

  it("parses valid JSON on /control/stats even when Content-Type is missing or plain", async () => {
    mockConfig.username = "";
    mockConfig.password = "";
    const payload = {
      time_units: "hours",
      num_dns_queries: 120,
      num_blocked_filtering: 15,
      num_replaced_safebrowsing: 0,
      num_replaced_safesearch: 0,
      num_replaced_parental: 0,
      avg_processing_time: 0.012,
      top_queried_domains: [],
      top_clients: [],
      top_blocked_domains: [],
      top_upstreams_responses: [],
      top_upstreams_avg_time: [],
      dns_queries: [120],
      blocked_filtering: [15],
      replaced_safebrowsing: [0],
      replaced_parental: [0],
    };
    fetchSpy.mockResolvedValueOnce(
      mockResponse(200, JSON.stringify(payload), "text/plain"),
    );

    await expect(getStats(undefined, "agh-1")).resolves.toEqual(payload);
  });

  it("accepts empty body on POST /control/protection but rejects HTML", async () => {
    mockConfig.username = "";
    mockConfig.password = "";
    fetchSpy.mockResolvedValueOnce(mockResponse(200, "", "text/plain"));

    await expect(setProtection(false, 60_000, "agh-1")).resolves.toEqual({
      enabled: false,
      duration: 60_000,
    });

    fetchSpy.mockResolvedValueOnce(
      mockResponse(200, HTML_PROXY_PAGE, "text/html; charset=utf-8"),
    );
    await expect(setProtection(true, 0, "agh-1")).rejects.toBeInstanceOf(
      AuthProxyResponseError,
    );
  });

  it("reports offline from adguardHealthCheck when /control/status returns HTML", async () => {
    mockConfig.username = "";
    mockConfig.password = "";
    fetchSpy.mockResolvedValueOnce(
      mockResponse(200, HTML_PROXY_PAGE, "text/html; charset=utf-8"),
    );

    await expect(adguardHealthCheck("agh-1")).resolves.toBe("offline");
  });
});
