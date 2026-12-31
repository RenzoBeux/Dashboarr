import { resetDigestSessions } from "@/lib/http-auth";
import { queryClient } from "@/lib/query-client";
import {
  isSeerrSessionEstablished,
  resetSeerrSessions,
  setSeerrSession,
  suspendSeerrLogins,
} from "@/lib/seerr-session";
import { SEERR_CSRF_MESSAGE, SEERR_LOGIN_DISABLED_MESSAGE, SEERR_NO_JELLYFIN_ROUTE_MESSAGE } from "@/lib/seerr-auth";
import {
  serviceRequest,
  pingService,
  lanGuardBlockReason,
  vpnGuardBlocked,
  urlBlock,
  resolveReachableUrl,
  UrlBlockedError,
  VPN_WAIT_MESSAGE,
  testServiceConnection,
  checkInstanceHealth,
  ensureSeerrSession,
  AuthProxyResponseError,
  HttpError,
  SeerrLoginError,
  isAbortError,
  type ConnectionTestResult,
} from "./http-client";

// jest.mock factories run before module-scope code; the only refs allowed
// inside are auto-imports + names prefixed with `mock`.
const mockStateRef: { current: any } = { current: null };

jest.mock("@/store/config-store", () => ({
  useConfigStore: {
    getState: () => mockStateRef.current,
  },
}));

// The VPN guard (#394) reads the tunnel live through detectVpnActive (the
// store's isVpnActive can be stale) and stands down on binaries without the
// native VpnStatus module. Jest has no native modules, so both are faked here;
// the stale-binary test flips `available` off.
const mockVpnModule = { available: true, active: false };
jest.mock("@/lib/vpn", () => ({
  isVpnModuleAvailable: () => mockVpnModule.available,
  detectVpnActive: () => mockVpnModule.active,
  getActiveTunnelInterfaces: () => [],
}));

// fetchWithDigestRetry caches the server nonce in module state shared by every
// suite in this file. Clear it between tests so no suite inherits another's
// session (and so ordering stops being load-bearing).
beforeEach(() => {
  resetDigestSessions();
  resetSeerrSessions();
  // Both guards read the tunnel live through this mock (see above); start
  // every test with no VPN and the native module present.
  mockVpnModule.active = false;
  mockVpnModule.available = true;
});

// The Seerr probe hands fresh /auth/me data to the identity query; the cache
// entry that creates carries a gc timer, which would otherwise keep the jest
// worker alive after the last test.
afterAll(() => {
  queryClient.clear();
});

interface FakeInstance {
  id: string;
  enabled: boolean;
  name: string;
  localUrl: string;
  remoteUrl: string;
  useRemote: boolean;
  // "Remote URL needs a VPN" (#394); absent means off.
  remoteRequiresVpn?: boolean;
  // Seerr sign-in mode (#332); absent means the admin API key.
  authMode?: "apiKey" | "plex" | "mediaServer" | "local";
  // rTorrent XML-RPC mount (#504); absent means /RPC2.
  rpcPath?: string;
}

interface FakeSecrets {
  apiKey?: string;
  username?: string;
  password?: string;
  customHeaders?: Record<string, string>;
}

// Mock the v13 multi-instance store shape. Each service kind owns an array of
// instances; secrets and the active-instance pointer are keyed by instance UUID.
// Convenience aliases (`secrets[serviceId]`) point at the active instance's
// secret bag so each test can write `mockStateRef.current.secrets.radarr.X`
// without having to know the synthetic UUID.
interface FakeState {
  demoMode: boolean;
  // Off-WiFi LAN guard input (#106/#185). Absent in most tests → undefined →
  // the guard never trips, same as the cold-start `null` in the real store.
  // (The VPN state is NOT read from the store: see mockVpnModule.)
  isOnLan?: boolean | null;
  // Opt-in that lets a VPN stand the guard down (#185). Falsy by default, so an
  // untrusted VPN does NOT make a private URL reachable off Wi-Fi.
  treatVpnAsHome?: boolean;
  // Slot resolution inputs for the VPN guard when both URL fields hold the
  // same address (#394). Defaults: auto-switch off, at home, no forced remote.
  autoSwitchNetwork?: boolean;
  resolveInstanceNetwork: (instanceId: string) => {
    away: boolean;
    forcesRemote: boolean;
  };
  serviceInstances: Record<string, FakeInstance[]>;
  instanceSecrets: Record<string, FakeSecrets>;
  activeInstance: Record<string, string | null>;
  // Active-instance projections kept in sync with the underlying maps.
  secrets: Record<string, FakeSecrets>;
  globalCustomHeaders: Record<string, string>;
  // Seerr sign-in (#332): hosts whose next login must post credentials.
  seerrStaleHosts: Record<string, string[]>;
  isSeerrHostStale: (instanceId: string, host: string) => boolean;
  clearSeerrStaleHost: (instanceId: string, host: string) => void;
  markSeerrHostsStale: (instanceId: string, hosts: string[]) => void;
  getActiveInstanceId: (id: string) => string | null;
  getInstance: (id: string, instanceId: string) => FakeInstance | undefined;
  getActiveUrl: (id: string, instanceId?: string) => string;
  getMergedHeaders: (id: string, instanceId?: string) => Record<string, string>;
}

const FIXTURE_KINDS = [
  { id: "radarr", url: "http://radarr.local:7878", secrets: { apiKey: "radarr-key" } },
  { id: "sonarr", url: "http://sonarr.local:8989", secrets: { apiKey: "sonarr-key" } },
  { id: "plex", url: "http://plex.local:32400", secrets: { apiKey: "plex-token" } },
  { id: "jellyfin", url: "http://jelly.local:8096", secrets: { apiKey: "jelly-token" } },
  { id: "emby", url: "http://emby.local:8096", secrets: { apiKey: "emby-token" } },
  { id: "glances", url: "http://glances.local:61208", secrets: { username: "u", password: "p" } },
  { id: "rtorrent", url: "http://seedbox.local/RPC2", secrets: { username: "u", password: "p" } },
  { id: "nzbget", url: "http://nzbget.local:6789", secrets: { username: "u", password: "p" } },
];

function makeState(overrides: Partial<FakeState> = {}): FakeState {
  const serviceInstances: Record<string, FakeInstance[]> = {};
  const instanceSecrets: Record<string, FakeSecrets> = {};
  const activeInstance: Record<string, string | null> = {};
  const secrets: Record<string, FakeSecrets> = {};

  for (const f of FIXTURE_KINDS) {
    const uuid = `${f.id}-uuid`;
    serviceInstances[f.id] = [
      {
        id: uuid,
        enabled: true,
        name: f.id,
        localUrl: f.url,
        remoteUrl: "",
        useRemote: false,
      },
    ];
    instanceSecrets[uuid] = { ...f.secrets };
    activeInstance[f.id] = uuid;
    secrets[f.id] = instanceSecrets[uuid];
  }

  const state: FakeState = {
    demoMode: false,
    serviceInstances,
    instanceSecrets,
    activeInstance,
    secrets,
    globalCustomHeaders: {},
    resolveInstanceNetwork: () => ({ away: false, forcesRemote: false }),
    seerrStaleHosts: {},
    isSeerrHostStale(instanceId, host) {
      return (this.seerrStaleHosts[instanceId] ?? []).includes(host);
    },
    clearSeerrStaleHost(instanceId, host) {
      const rest = (this.seerrStaleHosts[instanceId] ?? []).filter((h) => h !== host);
      this.seerrStaleHosts = { ...this.seerrStaleHosts, [instanceId]: rest };
    },
    markSeerrHostsStale(instanceId, hosts) {
      this.seerrStaleHosts = { ...this.seerrStaleHosts, [instanceId]: hosts };
    },
    getActiveInstanceId(id) {
      return this.activeInstance[id] ?? this.serviceInstances[id]?.[0]?.id ?? null;
    },
    getInstance(id, instanceId) {
      return this.serviceInstances[id]?.find((i) => i.id === instanceId);
    },
    getActiveUrl(id, instanceId) {
      const list = this.serviceInstances[id] ?? [];
      const targetId = instanceId ?? this.activeInstance[id] ?? list[0]?.id;
      const inst = list.find((i) => i.id === targetId);
      if (!inst) return "";
      return inst.useRemote ? inst.remoteUrl : inst.localUrl;
    },
    getMergedHeaders(id, instanceId) {
      const targetId =
        instanceId ?? this.activeInstance[id] ?? this.serviceInstances[id]?.[0]?.id;
      const perInstance = targetId
        ? this.instanceSecrets[targetId]?.customHeaders
        : undefined;
      return { ...this.globalCustomHeaders, ...(perInstance ?? {}) };
    },
    ...overrides,
  };
  return state;
}

function fetchMock(): jest.Mock {
  return jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    statusText: "OK",
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => ({}),
    text: async () => "",
    clone() {
      return this;
    },
  });
}

describe("Glances API version", () => {
  it("discovers v5 on a proxy path, then switches back to v4 after a rollback", async () => {
    const baseUrl = "http://glances-version.local/stats";
    const state = makeState({ getActiveUrl: () => baseUrl });
    mockStateRef.current = state;
    let version = 5;
    const fetchSpy = jest.spyOn(global, "fetch").mockImplementation(async (url) => {
      const matches = String(url).startsWith(`${baseUrl}/api/${version}/`);
      return new Response(JSON.stringify(matches ? { total: 12 } : {}), {
        status: matches ? 200 : 404,
        headers: { "content-type": "application/json" },
      });
    });

    try {
      await expect(testServiceConnection("glances", { url: baseUrl }))
        .resolves.toMatchObject({ kind: "ok" });
      await expect(serviceRequest("glances", "/mem")).resolves.toEqual({ total: 12 });
      version = 4;
      await expect(pingService("glances")).resolves.toEqual(expect.any(Number));
      await expect(serviceRequest("glances", "/fs")).resolves.toEqual({ total: 12 });
      expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([
        `${baseUrl}/api/4/cpu`,
        `${baseUrl}/api/5/cpu`,
        `${baseUrl}/api/5/mem`,
        `${baseUrl}/api/5/cpu`,
        `${baseUrl}/api/4/cpu`,
        `${baseUrl}/api/4/fs`,
      ]);
      expect(new Headers(fetchSpy.mock.calls[2][1]?.headers).get("Authorization"))
        .toBe(`Basic ${btoa("u:p")}`);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("serviceRequest — custom header injection", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = fetchMock();
    global.fetch = fetchSpy as any;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  function getSentHeaders(): Headers {
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const init = fetchSpy.mock.calls[0][1] as { headers: Headers };
    return init.headers;
  }

  function getSentUrl(): string {
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    return String(fetchSpy.mock.calls[0][0]);
  }

  it("attaches a per-service custom header on a Radarr request", async () => {
    mockStateRef.current.secrets.radarr.customHeaders = {
      "CF-Access-Client-Id": "id-1",
    };
    await serviceRequest("radarr", "/system/status");
    expect(getSentHeaders().get("CF-Access-Client-Id")).toBe("id-1");
  });

  it("attaches global custom headers on a service that has none of its own", async () => {
    mockStateRef.current.globalCustomHeaders = {
      "CF-Access-Client-Id": "g-id",
      "CF-Access-Client-Secret": "g-secret",
    };
    await serviceRequest("sonarr", "/system/status");
    const headers = getSentHeaders();
    expect(headers.get("CF-Access-Client-Id")).toBe("g-id");
    expect(headers.get("CF-Access-Client-Secret")).toBe("g-secret");
  });

  it("merges global + per-service with per-service winning on collision", async () => {
    mockStateRef.current.globalCustomHeaders = {
      "X-Shared": "global-value",
      Authorization: "Bearer global",
    };
    mockStateRef.current.secrets.radarr.customHeaders = {
      Authorization: "Bearer service",
    };
    await serviceRequest("radarr", "/system/status");
    const headers = getSentHeaders();
    expect(headers.get("X-Shared")).toBe("global-value");
    expect(headers.get("Authorization")).toBe("Bearer service");
  });

  it("never lets a custom header overwrite the service's X-Api-Key", async () => {
    mockStateRef.current.secrets.radarr.customHeaders = {
      "X-Api-Key": "user-typed-this-by-mistake",
    };
    await serviceRequest("radarr", "/system/status");
    expect(getSentHeaders().get("X-Api-Key")).toBe("radarr-key");
  });

  it("never lets a custom header overwrite the Plex token", async () => {
    mockStateRef.current.secrets.plex.customHeaders = {
      "X-Plex-Token": "spoofed",
    };
    await serviceRequest("plex", "/identity");
    expect(getSentHeaders().get("X-Plex-Token")).toBe("plex-token");
  });

  it("never lets a custom header overwrite the Jellyfin token", async () => {
    mockStateRef.current.secrets.jellyfin.customHeaders = {
      "X-Emby-Token": "spoofed",
    };
    await serviceRequest("jellyfin", "/System/Info/Public");
    expect(getSentHeaders().get("X-Emby-Token")).toBe("jelly-token");
  });

  // X-Emby-Token only reaches Jellyfin's AuthorizationContext when the server's
  // EnableLegacyAuthorization flag is on (off by default from 12.0), while the
  // Authorization: MediaBrowser shape is read unconditionally (#399).
  it("authenticates Jellyfin with an Authorization: MediaBrowser header", async () => {
    await serviceRequest("jellyfin", "/System/Info/Public");
    expect(getSentHeaders().get("Authorization")).toBe(
      'MediaBrowser Token="jelly-token"',
    );
  });

  // A custom Authorization header is a reverse proxy's Basic credential;
  // clobbering it locks the user out before Jellyfin ever sees the request.
  // Jellyfin discards any non-MediaBrowser scheme rather than falling through,
  // so the token has to move to the ApiKey query param or 12.0 answers 401.
  it("falls back to the ApiKey param when a proxy owns Authorization", async () => {
    mockStateRef.current.secrets.jellyfin.customHeaders = {
      Authorization: "Basic cHJveHk6cGFzcw==",
    };
    await serviceRequest("jellyfin", "/System/Info/Public");
    expect(getSentHeaders().get("Authorization")).toBe("Basic cHJveHk6cGFzcw==");
    expect(getSentUrl()).toContain("ApiKey=jelly-token");
  });

  it("keeps the key out of the URL when it can use the Authorization header", async () => {
    await serviceRequest("jellyfin", "/System/Info/Public");
    expect(getSentUrl()).not.toContain("ApiKey");
  });

  it("authenticates Emby with X-Emby-Token (the header Emby still documents)", async () => {
    mockStateRef.current.secrets.emby.customHeaders = {
      "X-Emby-Token": "spoofed",
    };
    await serviceRequest("emby", "/System/Info/Public");
    expect(getSentHeaders().get("X-Emby-Token")).toBe("emby-token");
    expect(getSentHeaders().get("Authorization")).toBeNull();
  });

  it("never lets a custom header overwrite Basic auth on Glances", async () => {
    mockStateRef.current.secrets.glances.customHeaders = {
      Authorization: "Bearer attacker",
    };
    await serviceRequest("glances", "/cpu");
    const auth = getSentHeaders().get("Authorization");
    expect(auth?.startsWith("Basic ")).toBe(true);
  });
});

describe("serviceRequest — empty success bodies", () => {
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    originalFetch = global.fetch;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  // Bazarr answers its action PATCHes with `204 NO CONTENT` while still
  // stamping `Content-Type: application/json` — parsing that empty body threw
  // "JSON Parse error: Unexpected end of input" on a request that succeeded.
  it("resolves a 204 labelled application/json without parsing the body", async () => {
    const json = jest.fn(async () => {
      throw new SyntaxError("JSON Parse error: Unexpected end of input");
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 204,
      statusText: "NO CONTENT",
      headers: new Headers({ "content-type": "application/json" }),
      json,
      text: async () => "",
      clone() {
        return this;
      },
    }) as any;

    await expect(
      serviceRequest("radarr", "/episodes/subtitles", { method: "PATCH" }),
    ).resolves.toBeUndefined();
    expect(json).not.toHaveBeenCalled();
  });
});

describe("pingService — custom header injection", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
    });
    global.fetch = fetchSpy as any;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("forwards merged headers on the ping (so the proxy lets it through)", async () => {
    mockStateRef.current.globalCustomHeaders = { "CF-Access-Client-Id": "g" };
    mockStateRef.current.secrets.radarr.customHeaders = {
      "X-Override": "svc",
    };
    await pingService("radarr");
    const init = fetchSpy.mock.calls[0][1] as { headers: Headers };
    expect(init.headers.get("CF-Access-Client-Id")).toBe("g");
    expect(init.headers.get("X-Override")).toBe("svc");
    // Service auth still wins on the ping path too.
    expect(init.headers.get("X-Api-Key")).toBe("radarr-key");
  });
});

// The fixtures use .local (mDNS) URLs, which isPrivateUrl flags — exactly the
// shape the guard exists for.
describe("off-WiFi LAN guard — VPN awareness (#185)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = fetchMock();
    global.fetch = fetchSpy as any;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("short-circuits a private URL off WiFi with no VPN (the #106 behavior)", async () => {
    mockStateRef.current.isOnLan = false;
    mockVpnModule.active = false;
    await expect(serviceRequest("radarr", "/system/status")).rejects.toThrow(
      "private LAN address not reachable off Wi-Fi",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await pingService("radarr")).toBeNull();
  });

  it("attempts a private URL off WiFi while a trusted VPN is up (the tunnel can route it)", async () => {
    mockStateRef.current.isOnLan = false;
    mockVpnModule.active = true;
    mockStateRef.current.treatVpnAsHome = true;
    await serviceRequest("radarr", "/system/status");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("still blocks a private URL off WiFi when a VPN is up but not opted-in (#185)", async () => {
    // Bug: without this, ANY VPN — even one to a hostile network the user never
    // chose to trust — would silently make the LAN URL "work" off Wi-Fi.
    mockStateRef.current.isOnLan = false;
    mockVpnModule.active = true;
    mockStateRef.current.treatVpnAsHome = false;
    await expect(serviceRequest("radarr", "/system/status")).rejects.toThrow(
      "private LAN address not reachable off Wi-Fi",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await pingService("radarr")).toBeNull();
  });

  it("blocks a private URL even in the remote slot with useRemote forced (no VPN)", async () => {
    // The reporter's workaround attempt in #185: LAN address in the Remote URL
    // field + "Always use Remote URL". The guard keys on the URL's host, not
    // the slot, so without a VPN it still trips.
    const inst = mockStateRef.current.serviceInstances.radarr[0];
    inst.remoteUrl = "http://192.168.1.50:7878";
    inst.useRemote = true;
    mockStateRef.current.isOnLan = false;
    mockVpnModule.active = false;
    await expect(serviceRequest("radarr", "/system/status")).rejects.toThrow(
      "private LAN address not reachable off Wi-Fi",
    );

    mockVpnModule.active = true;
    mockStateRef.current.treatVpnAsHome = true;
    await serviceRequest("radarr", "/system/status");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("attempts a private REMOTE URL off WiFi on a live VPN without the opt-in (#356)", async () => {
    // The ZimaOS-VPN setup: the Remote URL is the tunnel-side address (10.x /
    // routed LAN), reachable only while the VPN is up. The user declared it as
    // their away address, so a live tunnel voids the "private ⇒ unreachable"
    // premise for that slot — no `treatVpnAsHome` needed (which would resolve to
    // the LOCAL URL instead, the one the tunnel can't reach).
    const inst = mockStateRef.current.serviceInstances.radarr[0];
    inst.remoteUrl = "http://10.147.20.4:7878";
    inst.useRemote = true;
    mockStateRef.current.isOnLan = false;
    mockVpnModule.active = true;
    mockStateRef.current.treatVpnAsHome = false;

    await serviceRequest("radarr", "/system/status");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(await pingService("radarr")).not.toBeNull();
  });

  it("keeps blocking the private LOCAL URL on a live VPN without the opt-in (#356)", async () => {
    // Same live tunnel, but the resolved URL came from the Local slot — that one
    // still needs the explicit "Treat VPN as home" trust (#185).
    const inst = mockStateRef.current.serviceInstances.radarr[0];
    inst.remoteUrl = "http://10.147.20.4:7878";
    inst.useRemote = false;
    mockStateRef.current.isOnLan = false;
    mockVpnModule.active = true;
    mockStateRef.current.treatVpnAsHome = false;

    await expect(serviceRequest("radarr", "/system/status")).rejects.toThrow(
      "private LAN address not reachable off Wi-Fi",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("names the real reason when a VPN is up but not trusted (#356)", async () => {
    // "(no VPN detected)" used to print unconditionally — the exact opposite of
    // what the user sees in Network diagnostics.
    mockStateRef.current.isOnLan = false;
    mockVpnModule.active = true;
    mockStateRef.current.treatVpnAsHome = false;
    await expect(serviceRequest("radarr", "/system/status")).rejects.toThrow(
      "Treat VPN as home is off",
    );

    mockVpnModule.active = false;
    await expect(serviceRequest("radarr", "/system/status")).rejects.toThrow(
      "(no VPN detected)",
    );
  });

  it("reports the guard verdict to the UI via lanGuardBlockReason (#356)", async () => {
    // Test Connection skips the guard, so the settings screen asks for the
    // verdict separately to explain a green toast sitting next to a red dot.
    mockStateRef.current.isOnLan = false;
    mockVpnModule.active = false;
    expect(lanGuardBlockReason("http://192.168.1.50:7878")).toBe(
      "no VPN detected",
    );

    mockVpnModule.active = true;
    expect(lanGuardBlockReason("http://192.168.1.50:7878")).toBe(
      "VPN detected, but Treat VPN as home is off",
    );

    // Judged against the IN-PROGRESS remote URL from the form, not the saved
    // one, and a public host is never blocked.
    expect(
      lanGuardBlockReason("http://192.168.1.50:7878", {
        remoteUrl: "192.168.1.50:7878",
      }),
    ).toBeNull();
    expect(lanGuardBlockReason("https://media.example.com")).toBeNull();
  });

  it("never short-circuits while WiFi state is still unknown (cold start)", async () => {
    mockStateRef.current.isOnLan = null;
    mockVpnModule.active = false;
    await serviceRequest("radarr", "/system/status");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe("Remote URL needs a VPN (#394)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  // A tailnet-only Radarr: tunnel address in the Remote URL, "Always use
  // Remote URL" on, flag on. The fake getActiveUrl resolves useRemote → remote.
  const vpnOnlyRadarr = () => {
    const inst = mockStateRef.current.serviceInstances.radarr[0];
    inst.remoteUrl = "http://100.64.0.5:7878";
    inst.useRemote = true;
    inst.remoteRequiresVpn = true;
    return inst;
  };

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = fetchMock();
    global.fetch = fetchSpy as any;
    mockStateRef.current = makeState();
    mockStateRef.current.isOnLan = true;
    mockVpnModule.available = true;
    mockVpnModule.active = false;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    mockVpnModule.available = true;
    mockVpnModule.active = false;
  });

  it("skips a VPN-only Remote URL while no VPN is connected, with a 'waiting' verdict", async () => {
    const inst = vpnOnlyRadarr();
    await expect(serviceRequest("radarr", "/system/status")).rejects.toThrow(
      "Waiting for VPN",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await pingService("radarr")).toBeNull();
    expect(await checkInstanceHealth("radarr", "radarr-uuid")).toEqual({
      kind: "unreachable",
      message: VPN_WAIT_MESSAGE,
    });
    expect(vpnGuardBlocked(inst.remoteUrl, inst)).toBe(true);
  });

  it("probes it as soon as a VPN is up, with no treatVpnAsHome needed", async () => {
    const inst = vpnOnlyRadarr();
    mockVpnModule.active = true;
    mockStateRef.current.treatVpnAsHome = false;
    await serviceRequest("radarr", "/system/status");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(vpnGuardBlocked(inst.remoteUrl, inst)).toBe(false);
  });

  it("reads the tunnel live, not the store flag that starts false and can lag", async () => {
    const inst = vpnOnlyRadarr();
    // Cold start: the store still says "no VPN" while one is up. Must probe.
    mockStateRef.current.isVpnActive = false;
    mockVpnModule.active = true;
    await serviceRequest("radarr", "/system/status");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    // The tunnel just dropped and the store still says "up". Must skip, and
    // the offline watcher must read it as blocked rather than as a server
    // going down.
    mockStateRef.current.isVpnActive = true;
    mockVpnModule.active = false;
    await expect(serviceRequest("radarr", "/system/status")).rejects.toThrow(
      "Waiting for VPN",
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(vpnGuardBlocked(inst.remoteUrl, inst)).toBe(true);
  });

  it("lets a private tunnel address through on a live VPN while the store flag lags (reconnect)", async () => {
    // Cellular, WireGuard 10.x in the Remote URL, flag on: the VPN came back
    // but the store's isVpnActive hasn't caught up. Both guards read the SAME
    // live snapshot, so neither blocks; with the LAN guard still on the store
    // flag this was "private LAN address not reachable off Wi-Fi (no VPN
    // detected)" and, via the watcher, a false "Service offline".
    const inst = vpnOnlyRadarr();
    inst.remoteUrl = "http://10.147.20.4:7878";
    mockStateRef.current.isOnLan = false;
    mockStateRef.current.isVpnActive = false;
    mockVpnModule.active = true;
    await serviceRequest("radarr", "/system/status");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(urlBlock(inst.remoteUrl, inst)).toBeNull();
    expect(await checkInstanceHealth("radarr", "radarr-uuid")).toMatchObject({
      kind: "ok",
    });
  });

  it("throws a non-retryable UrlBlockedError so queries settle at once", async () => {
    vpnOnlyRadarr();
    await expect(serviceRequest("radarr", "/system/status")).rejects.toMatchObject({
      name: "UrlBlockedError",
      blocked: true,
      block: { kind: "vpn" },
    });
    expect(() => resolveReachableUrl("radarr", "radarr-uuid")).toThrow(
      UrlBlockedError,
    );
  });

  it("leaves the Local URL alone: at home the LAN needs no tunnel", async () => {
    // The fast-at-home setup: LAN address local, tunnel address remote, and
    // auto-switch picked local. Only the Remote slot carries the requirement.
    const inst = mockStateRef.current.serviceInstances.radarr[0];
    inst.remoteUrl = "http://100.64.0.5:7878";
    inst.remoteRequiresVpn = true;
    inst.useRemote = false;
    await serviceRequest("radarr", "/system/status");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(vpnGuardBlocked(inst.localUrl, inst)).toBe(false);
  });

  it("resolves the slot when both fields hold the same address", async () => {
    // A VPN that routes the home LAN: the same 192.168.x in both fields. At
    // home under auto-switch that is the Local slot, tried directly with no
    // VPN. Away, or with "Always use Remote URL", it is the Remote slot and
    // the requirement applies. URL equality alone would block it at home.
    const inst = mockStateRef.current.serviceInstances.radarr[0];
    inst.localUrl = "http://192.168.1.50:7878";
    inst.remoteUrl = "http://192.168.1.50:7878";
    inst.remoteRequiresVpn = true;
    inst.useRemote = false;
    mockStateRef.current.autoSwitchNetwork = true;
    mockStateRef.current.resolveInstanceNetwork = () => ({
      away: false,
      forcesRemote: false,
    });
    await serviceRequest("radarr", "/system/status");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(vpnGuardBlocked(inst.localUrl, inst)).toBe(false);

    mockStateRef.current.resolveInstanceNetwork = () => ({
      away: true,
      forcesRemote: false,
    });
    await expect(serviceRequest("radarr", "/system/status")).rejects.toThrow(
      "Waiting for VPN",
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    mockStateRef.current.resolveInstanceNetwork = () => ({
      away: false,
      forcesRemote: false,
    });
    inst.useRemote = true;
    await expect(serviceRequest("radarr", "/system/status")).rejects.toThrow(
      "Waiting for VPN",
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("is the one resolver for transports that fetch on their own", async () => {
    // qBittorrent, AdGuard, Plex, ... pick their URL through
    // resolveReachableUrl, which carries both guards and throws like
    // serviceRequest does, so they fail fast too instead of hanging.
    const inst = vpnOnlyRadarr();
    expect(() => resolveReachableUrl("radarr", "radarr-uuid")).toThrow(
      "radarr: Waiting for VPN",
    );
    mockVpnModule.active = true;
    expect(resolveReachableUrl("radarr", "radarr-uuid")).toBe(
      "http://100.64.0.5:7878",
    );
    // The LAN guard rides along (#106): a private address off Wi-Fi, no VPN.
    mockVpnModule.active = false;
    inst.remoteRequiresVpn = false;
    inst.remoteUrl = "http://192.168.1.50:7878";
    mockStateRef.current.isOnLan = false;
    expect(() => resolveReachableUrl("radarr", "radarr-uuid")).toThrow(
      "private LAN address not reachable off Wi-Fi",
    );
    // No URL at all is the caller's "No URL configured" case, not a block.
    inst.remoteUrl = "";
    inst.localUrl = "";
    expect(resolveReachableUrl("radarr", "radarr-uuid")).toBe("");
  });

  it("wins over the LAN guard for a private tunnel address off Wi-Fi", async () => {
    // A WireGuard/ZeroTier-assigned 10.x in the Remote URL (#356) with the
    // flag on: off Wi-Fi with no VPN both guards apply, and "waiting for VPN"
    // is the useful answer, not "private LAN address".
    const inst = vpnOnlyRadarr();
    inst.remoteUrl = "http://10.147.20.4:7878";
    mockStateRef.current.isOnLan = false;
    await expect(serviceRequest("radarr", "/system/status")).rejects.toThrow(
      "Waiting for VPN",
    );
    expect(await checkInstanceHealth("radarr", "radarr-uuid")).toMatchObject({
      kind: "unreachable",
      message: VPN_WAIT_MESSAGE,
    });
  });

  it("does nothing without the flag, and nothing in demo mode", async () => {
    const inst = mockStateRef.current.serviceInstances.radarr[0];
    inst.remoteUrl = "http://100.64.0.5:7878";
    inst.useRemote = true;
    await serviceRequest("radarr", "/system/status");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(vpnGuardBlocked(inst.remoteUrl, inst)).toBe(false);

    inst.remoteRequiresVpn = true;
    mockStateRef.current.demoMode = true;
    expect(vpnGuardBlocked(inst.remoteUrl, inst)).toBe(false);
  });

  it("stands down on a binary without the VpnStatus module and probes like before", async () => {
    // An OTA'd bundle on an old build can never see a VPN; skipping there
    // would mean never probing the instance again.
    const inst = vpnOnlyRadarr();
    mockVpnModule.available = false;
    await serviceRequest("radarr", "/system/status");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(vpnGuardBlocked(inst.remoteUrl, inst)).toBe(false);
  });
});

// An auth proxy (Authentik/Authelia/…) in front of a service answers the app's
// API-key-only requests with its own HTML login page. serviceRequest must throw
// an actionable error instead of returning the HTML string, which would crash
// downstream array methods with "undefined is not a function" (#239).
describe("serviceRequest — auth-proxy HTML detection (#239)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = fetchMock();
    global.fetch = fetchSpy as any;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  // A mock Response with sensible defaults; pass overrides per test.
  function respond(over: Record<string, any>) {
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      headers: new Headers(),
      json: async () => ({}),
      text: async () => "",
      clone() {
        return this;
      },
      ...over,
    };
  }

  it("throws AuthProxyResponseError on a 2xx text/html login page", async () => {
    fetchSpy.mockResolvedValueOnce(
      respond({
        headers: new Headers({ "content-type": "text/html" }),
        text: async () => "<!DOCTYPE html><html><body>Sign in</body></html>",
      }),
    );
    await expect(serviceRequest("radarr", "/movie")).rejects.toBeInstanceOf(
      AuthProxyResponseError,
    );
  });

  it("sniffs the body when the content-type is missing or wrong", async () => {
    fetchSpy.mockResolvedValueOnce(
      respond({
        headers: new Headers(),
        text: async () =>
          '  <html lang="en"><head><title>authentik</title></head></html>',
      }),
    );
    await expect(serviceRequest("radarr", "/movie")).rejects.toThrow(
      /authentication proxy/i,
    );
  });

  it("treats an HTML body on a 401 as an auth proxy too", async () => {
    fetchSpy.mockResolvedValueOnce(
      respond({
        ok: false,
        status: 401,
        statusText: "Unauthorized",
        headers: new Headers({ "content-type": "text/html" }),
        json: async () => {
          throw new Error("not json");
        },
        text: async () => "<html>login</html>",
      }),
    );
    await expect(serviceRequest("sonarr", "/series")).rejects.toBeInstanceOf(
      AuthProxyResponseError,
    );
  });

  it("still returns rtorrent's XML-RPC string (not mistaken for HTML)", async () => {
    const xml =
      '<?xml version="1.0"?><methodResponse><params><param><value><array><data></data></array></value></param></params></methodResponse>';
    fetchSpy.mockResolvedValueOnce(
      respond({
        headers: new Headers({ "content-type": "text/xml" }),
        text: async () => xml,
      }),
    );
    await expect(
      serviceRequest<string>("rtorrent", "", {
        method: "POST",
        headers: { "Content-Type": "text/xml" },
        body: '<?xml version="1.0"?><methodCall></methodCall>',
      }),
    ).resolves.toBe(xml);
  });

  it("still parses a normal JSON response", async () => {
    fetchSpy.mockResolvedValueOnce(
      respond({
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ version: "5.0" }),
      }),
    );
    await expect(serviceRequest("radarr", "/system/status")).resolves.toEqual({
      version: "5.0",
    });
  });
});

// The connection test / health dots must not show green for a proxied service:
// a 2xx that isn't JSON means we reached the proxy's login page, not the API.
describe("testServiceConnection — auth-proxy detection (#239)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = fetchMock();
    global.fetch = fetchSpy as any;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("reports unreachable when the *arr probe gets HTML instead of JSON", async () => {
    fetchSpy.mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: "OK",
      headers: new Headers({ "content-type": "text/html" }),
      json: async () => ({}),
      text: async () => "<html></html>",
      clone() {
        return this;
      },
    });
    const result = await testServiceConnection("radarr", {
      url: "http://radarr.local:7878",
      apiKey: "k",
    });
    expect(result.kind).toBe("unreachable");
  });

  it("reports ok when the *arr probe gets JSON (the default mock)", async () => {
    const result = await testServiceConnection("radarr", {
      url: "http://radarr.local:7878",
      apiKey: "k",
    });
    expect(result.kind).toBe("ok");
  });
});

describe("testServiceConnection — qBittorrent API key", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;
  const input = {
    url: "http://qb.local/qbt",
    apiKey: "  qbt_example  ",
    username: "admin",
    password: "secret",
    customHeaders: { Authorization: "Basic proxy", Cookie: "SID=previous", "X-Proxy": "extra" },
  };

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = fetchMock();
    global.fetch = fetchSpy;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("probes the version with only the bearer key as its credential", async () => {
    fetchSpy.mockResolvedValueOnce({ ok: true, status: 200, text: async () => "v5.2.0" });
    await expect(testServiceConnection("qbittorrent", input)).resolves.toMatchObject({ kind: "ok" });

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("http://qb.local/qbt/api/v2/app/version");
    expect(init).toMatchObject({ method: "GET", credentials: "omit" });
    expect(init.headers.get("Authorization")).toBe("Bearer qbt_example");
    expect(init.headers.get("X-Proxy")).toBe("extra");
    expect(init.headers.has("Cookie")).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.each([
    { status: 401, body: "Unauthorized", kind: "auth_failed" },
    { status: 403, body: "Forbidden", kind: "auth_failed" },
    { status: 200, body: "v5.1.4", kind: "auth_failed" },
    { status: 200, body: "<html>proxy sign in</html>", kind: "unreachable" },
  ])("classifies status $status with body $body as $kind", async ({ status, body, kind }) => {
    fetchSpy.mockResolvedValueOnce({ ok: status === 200, status, text: async () => body });
    await expect(testServiceConnection("qbittorrent", input)).resolves.toMatchObject({ kind });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("uses the existing password login when the key is blank", async () => {
    fetchSpy.mockResolvedValueOnce({ ok: true, status: 204 });
    await expect(testServiceConnection("qbittorrent", {
      ...input,
      apiKey: " ",
    })).resolves.toMatchObject({ kind: "ok" });
    expect(fetchSpy).toHaveBeenCalledWith(
      "http://qb.local/qbt/api/v2/auth/login",
      expect.objectContaining({ method: "POST", body: "username=admin&password=secret" }),
    );
  });
});

describe("testServiceConnection — TLS hint on transport failure", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = fetchMock();
    global.fetch = fetchSpy as any;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  // React Native rejects with a bare TypeError for every pre-HTTP failure —
  // DNS, refused connection, cleartext block and untrusted certificate alike —
  // so this is the shape the real failure arrives in.
  const networkFailure = () => new TypeError("Network request failed");

  // The `ok` variant carries no `message`, and Jest transpiles without
  // type-checking, so reading it unnarrowed passes the suite and fails tsc.
  const unreachable = (
    result: ConnectionTestResult,
  ): Extract<ConnectionTestResult, { kind: "unreachable" }> => {
    if (result.kind !== "unreachable") {
      throw new Error(`expected unreachable, got ${result.kind}`);
    }
    return result;
  };

  it("names the host and mentions certificates for an https URL", async () => {
    fetchSpy.mockRejectedValue(networkFailure());
    const result = await testServiceConnection("radarr", {
      url: "https://radarr.example.com:7878",
      apiKey: "k",
    });
    const { message } = unreachable(result);
    expect(message).toContain("radarr.example.com");
    expect(message).toContain("Allow invalid certificates");
    // The mismatched-hostname case is the one a generic "check connectivity"
    // message hides: the server answers, the certificate just names another host.
    expect(message).toContain("hostname mismatch");
  });

  // #357 caps these at 160 chars because toasts clamp to 4 lines. This one is
  // additionally prefixed by service-editor before display, so the budget has
  // to be measured against the string the user actually sees, or the tail —
  // the part naming the fix — is what gets cut.
  it("stays inside the toast budget once service-editor prefixes it", async () => {
    fetchSpy.mockRejectedValue(networkFailure());
    const result = await testServiceConnection("radarr", {
      url: "https://a-fairly-long-service-hostname.example.com:7878",
      apiKey: "k",
    });
    const { message } = unreachable(result);
    expect(message.length).toBeLessThanOrEqual(160);
    const toasted = `Could not reach Remote URL: ${message}`;
    expect(toasted.length).toBeLessThanOrEqual(200);
    expect(message).toContain("hostname mismatch");
  });

  it("does not mention certificates for an http URL", async () => {
    fetchSpy.mockRejectedValue(networkFailure());
    const result = await testServiceConnection("radarr", {
      url: "http://radarr.local:7878",
      apiKey: "k",
    });
    const { message } = unreachable(result);
    expect(message).not.toContain("certificate");
    expect(message).toBe("Network error — check URL and connectivity");
  });

  it("leaves the timeout message alone", async () => {
    const abort = new Error("Aborted");
    abort.name = "AbortError";
    fetchSpy.mockRejectedValue(abort);
    const result = await testServiceConnection("radarr", {
      url: "https://radarr.example.com:7878",
      apiKey: "k",
    });
    expect(result).toMatchObject({ message: "Request timed out" });
  });

  it("keeps the Tdarr port hint, which is more specific than the TLS one", async () => {
    fetchSpy.mockRejectedValue(networkFailure());
    const result = await testServiceConnection("tdarr", {
      url: "https://tdarr.example.com:8265",
      apiKey: "k",
    });
    const { message } = unreachable(result);
    expect(message).toContain("8266");
    // The port hint replaces the TLS one rather than concatenating with it.
    expect(message).not.toContain("certificates");
  });
});

describe("testServiceConnection — rTorrent authentication diagnostics (#352)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  function respond(overrides: Record<string, any>) {
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      headers: new Headers({ "content-type": "text/xml" }),
      text: async () => "",
      clone() {
        return this;
      },
      ...overrides,
    };
  }

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = jest.fn();
    global.fetch = fetchSpy as any;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("accepts a successful XML-RPC response", async () => {
    fetchSpy.mockResolvedValueOnce(
      respond({
        text: async () =>
          '<?xml version="1.0"?><methodResponse><params></params></methodResponse>',
      }),
    );

    await expect(
      testServiceConnection("rtorrent", {
        url: "http://seedbox.local",
        username: "u",
        password: "p",
      }),
    ).resolves.toMatchObject({ kind: "ok" });
  });

  // Each Digest test uses its own host: a successful handshake caches the
  // server nonce per URL, and a shared host would leak that into the next test.
  function digestChallenge(over: Record<string, string> = {}) {
    const params = {
      realm: "rtorrent",
      nonce: "6a86bf8d:bd53276335efdadd3e6bf5bc9b3a2584",
      algorithm: "MD5",
      qop: "auth",
      ...over,
    };
    return respond({
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      headers: new Headers({
        "www-authenticate": `Digest realm="${params.realm}", charset="UTF-8", algorithm=${params.algorithm}, nonce="${params.nonce}", qop="${params.qop}"`,
      }),
    });
  }

  // The reported lighttpd setup (#352): Basic is refused, Digest succeeds.
  it("answers a Digest challenge and retries the request", async () => {
    fetchSpy.mockResolvedValueOnce(digestChallenge()).mockResolvedValueOnce(
      respond({
        text: async () =>
          '<?xml version="1.0"?><methodResponse><params></params></methodResponse>',
      }),
    );

    await expect(
      testServiceConnection("rtorrent", {
        url: "http://digest-ok.local",
        username: "u",
        password: "p",
      }),
    ).resolves.toMatchObject({ kind: "ok" });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const [, retry] = fetchSpy.mock.calls;
    const auth = (retry[1].headers as Headers).get("authorization") ?? "";
    expect(auth).toMatch(/^Digest /);
    expect(auth).toContain('username="u"');
    expect(auth).toContain('realm="rtorrent"');
    // The digested uri must be the request target actually sent, and the first
    // use of a nonce is count 1.
    expect(auth).toContain('uri="/RPC2"');
    expect(auth).toContain("qop=auth");
    expect(auth).toContain("nc=00000001");
    expect(auth).toMatch(/response="[0-9a-f]{32}"/);
    // The retry has to replay the XML-RPC body, not send an empty POST.
    expect(retry[1].method).toBe("POST");
    expect(retry[1].body).toContain("system.listMethods");
  });

  it("blames the credentials when the Digest answer is also rejected", async () => {
    fetchSpy
      .mockResolvedValueOnce(digestChallenge())
      .mockResolvedValueOnce(digestChallenge({ nonce: "second" }));

    await expect(
      testServiceConnection("rtorrent", {
        url: "http://digest-bad.local",
        username: "u",
        password: "wrong",
      }),
    ).resolves.toEqual({
      kind: "auth_failed",
      message: "Wrong username or password",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("explains a Digest variant it cannot compute instead of retrying", async () => {
    fetchSpy.mockResolvedValueOnce(digestChallenge({ qop: "auth-int" }));

    const result = await testServiceConnection("rtorrent", {
      url: "http://digest-authint.local",
      username: "u",
      password: "p",
    });

    expect(result).toMatchObject({
      kind: "auth_failed",
      message: expect.stringContaining("auth-int"),
    });
    // No point re-sending a challenge we cannot answer.
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("does not attempt Digest without credentials", async () => {
    fetchSpy.mockResolvedValueOnce(digestChallenge());

    await expect(
      testServiceConnection("rtorrent", { url: "http://digest-anon.local" }),
    ).resolves.toEqual({
      kind: "auth_failed",
      message: "Server requires credentials",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("reports rejected credentials for a Basic challenge", async () => {
    fetchSpy.mockResolvedValueOnce(
      respond({
        ok: false,
        status: 401,
        statusText: "Unauthorized",
        headers: new Headers({ "www-authenticate": 'Basic realm="rTorrent"' }),
      }),
    );

    await expect(
      testServiceConnection("rtorrent", {
        url: "http://seedbox.local",
        username: "u",
        password: "wrong",
      }),
    ).resolves.toEqual({
      kind: "auth_failed",
      message: "Wrong username or password",
    });
  });

  it("asks for credentials instead of blaming them when none were entered", async () => {
    fetchSpy.mockResolvedValueOnce(
      respond({
        ok: false,
        status: 401,
        statusText: "Unauthorized",
        headers: new Headers({ "www-authenticate": 'Basic realm="rTorrent"' }),
      }),
    );

    await expect(
      testServiceConnection("rtorrent", { url: "http://seedbox.local" }),
    ).resolves.toEqual({
      kind: "auth_failed",
      message: "Server requires credentials",
    });
  });

  it("falls back to a credential failure when no challenge header is sent", async () => {
    // Reverse proxies routinely strip WWW-Authenticate from the response.
    fetchSpy.mockResolvedValueOnce(
      respond({
        ok: false,
        status: 401,
        statusText: "Unauthorized",
        headers: new Headers(),
      }),
    );

    await expect(
      testServiceConnection("rtorrent", {
        url: "http://seedbox.local",
        username: "u",
        password: "p",
      }),
    ).resolves.toEqual({
      kind: "auth_failed",
      message: "Wrong username or password",
    });
  });

  it("treats multiple challenges containing Basic as supported", async () => {
    fetchSpy.mockResolvedValueOnce(
      respond({
        ok: false,
        status: 401,
        statusText: "Unauthorized",
        headers: new Headers({
          "www-authenticate":
            'Digest realm="rTorrent", qop="auth", Basic realm="rTorrent"',
        }),
      }),
    );

    await expect(
      testServiceConnection("rtorrent", {
        url: "http://seedbox.local",
        username: "u",
        password: "wrong",
      }),
    ).resolves.toEqual({
      kind: "auth_failed",
      message: "Wrong username or password",
    });
  });

  it("reports forbidden RPC access without blaming credentials", async () => {
    fetchSpy.mockResolvedValueOnce(
      respond({
        ok: false,
        status: 403,
        statusText: "Forbidden",
      }),
    );

    await expect(
      testServiceConnection("rtorrent", {
        url: "http://seedbox.local",
        username: "u",
        password: "p",
      }),
    ).resolves.toEqual({
      kind: "auth_failed",
      message:
        "RPC access forbidden — check /RPC2 server or reverse-proxy access rules",
    });
  });
});

// External signal (TanStack Query's queryFn signal) composed with the internal
// timeout controller — either firing must abort the fetch (#290).
describe("serviceRequest — signal composition (#290)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  // A fetch that never resolves on its own and rejects the way RN does when
  // its signal aborts: a plain Error named "AbortError" (no DOMException).
  function hangingFetch(): jest.Mock {
    return jest.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          const fail = () =>
            reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
          if (init.signal.aborted) fail();
          else init.signal.addEventListener("abort", fail);
        }),
    );
  }

  beforeEach(() => {
    originalFetch = global.fetch;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  it("aborts the fetch when the external signal fires mid-flight", async () => {
    fetchSpy = hangingFetch();
    global.fetch = fetchSpy as any;
    const external = new AbortController();
    const promise = serviceRequest("radarr", "/release", {
      signal: external.signal,
    });
    const expectation = expect(promise).rejects.toMatchObject({
      name: "AbortError",
    });
    external.abort();
    await expectation;
  });

  it("rejects immediately when the external signal is already aborted", async () => {
    fetchSpy = hangingFetch();
    global.fetch = fetchSpy as any;
    const external = new AbortController();
    external.abort();
    await expect(
      serviceRequest("radarr", "/release", { signal: external.signal }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("still times out with an unfired external signal attached", async () => {
    jest.useFakeTimers();
    fetchSpy = hangingFetch();
    global.fetch = fetchSpy as any;
    const external = new AbortController();
    const promise = serviceRequest("radarr", "/release", {
      timeout: 5000,
      signal: external.signal,
    });
    const expectation = expect(promise).rejects.toMatchObject({
      name: "AbortError",
    });
    jest.advanceTimersByTime(5001);
    await expectation;
  });

  it("resolves normally with an external signal attached; a later abort is a no-op", async () => {
    fetchSpy = fetchMock();
    global.fetch = fetchSpy as any;
    const external = new AbortController();
    await expect(
      serviceRequest("radarr", "/system/status", { signal: external.signal }),
    ).resolves.toEqual({});
    // The abort listener was removed in the finally — firing it now must not
    // surface an unhandled rejection or throw.
    external.abort();
  });
});

describe("isAbortError", () => {
  it("matches RN's abort rejection shape", () => {
    expect(
      isAbortError(Object.assign(new Error("Aborted"), { name: "AbortError" })),
    ).toBe(true);
  });

  it("rejects everything else", () => {
    expect(isAbortError(new Error("boom"))).toBe(false);
    expect(isAbortError(new HttpError(500, "Internal", "http://x.local"))).toBe(
      false,
    );
    expect(isAbortError("AbortError")).toBe(false);
    expect(isAbortError(undefined)).toBe(false);
  });
});

// Digest is not an rTorrent quirk: every service Dashboarr fronts with HTTP
// auth can sit behind the same realm (#352).
describe("Digest across the HTTP-auth services (#352)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  function challenge() {
    return {
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      headers: new Headers({
        "www-authenticate":
          'Digest realm="svc", algorithm=MD5, nonce="n1", qop="auth"',
      }),
      json: async () => {
        throw new Error("not json");
      },
      text: async () => "",
      clone() {
        return this;
      },
    };
  }

  function ok(over: Record<string, any> = {}) {
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ result: "ok" }),
      text: async () => "",
      clone() {
        return this;
      },
      ...over,
    };
  }

  function authOf(call: any[]): string {
    return (call[1].headers as Headers).get("authorization") ?? "";
  }

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = jest.fn();
    global.fetch = fetchSpy as any;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("authenticates the NZBGet probe with Digest", async () => {
    fetchSpy.mockResolvedValueOnce(challenge()).mockResolvedValueOnce(ok());

    await expect(
      testServiceConnection("nzbget", {
        url: "http://nzbget-digest.local:6789",
        username: "u",
        password: "p",
      }),
    ).resolves.toMatchObject({ kind: "ok" });
    expect(authOf(fetchSpy.mock.calls[1])).toMatch(/^Digest /);
  });

  it("authenticates the Glances probe with Digest", async () => {
    fetchSpy
      .mockResolvedValueOnce(challenge())
      .mockResolvedValueOnce(ok({ json: async () => ({}) }));

    await expect(
      testServiceConnection("glances", {
        url: "http://glances-digest.local:61208",
        username: "u",
        password: "p",
      }),
    ).resolves.toMatchObject({ kind: "ok" });
    expect(authOf(fetchSpy.mock.calls[1])).toMatch(/^Digest /);
  });

  it("authenticates the Transmission probe with Digest before the CSRF challenge", async () => {
    fetchSpy.mockResolvedValueOnce(challenge()).mockResolvedValueOnce(
      ok({
        ok: false,
        status: 409,
        headers: new Headers({ "x-transmission-session-id": "sid-1" }),
      }),
    );

    await expect(
      testServiceConnection("transmission", {
        url: "http://transmission-digest.local:9091",
        username: "u",
        password: "p",
      }),
    ).resolves.toMatchObject({ kind: "ok" });
    expect(authOf(fetchSpy.mock.calls[1])).toMatch(/^Digest /);
  });

  it("asks NZBGet users for credentials rather than blaming them", async () => {
    fetchSpy.mockResolvedValueOnce(challenge());

    await expect(
      testServiceConnection("nzbget", { url: "http://nzbget-anon.local:6789" }),
    ).resolves.toEqual({
      kind: "auth_failed",
      message: "Server requires credentials",
    });
  });

  it.each([
    ["glances", "http://glances.local:61208"],
    ["nzbget", "http://nzbget.local:6789"],
  ])(
    "sends %s Basic auth with only a password set, matching its probe",
    async (serviceId) => {
      // Requiring BOTH fields made Test Connection pass while every real
      // request went out unauthenticated and 401'd.
      mockStateRef.current.secrets[serviceId].username = "";
      mockStateRef.current.secrets[serviceId].password = "token";
      fetchSpy.mockResolvedValueOnce(ok());

      await serviceRequest(serviceId as any, "/x");
      expect(authOf(fetchSpy.mock.calls[0])).toBe(`Basic ${btoa(":token")}`);
    },
  );

  it.each(["glances", "nzbget", "rtorrent"])(
    "sends %s Basic auth for a stored token whose username field is absent",
    async (serviceId) => {
      // updateInstanceSecrets deletes an empty field from SecureStore, so the
      // instance reloads with username === undefined, not "". Encoding that
      // straight into a template literal sends the text "undefined" as the
      // username and the setup breaks on the first restart after being saved.
      delete mockStateRef.current.secrets[serviceId].username;
      mockStateRef.current.secrets[serviceId].password = "token";
      fetchSpy.mockResolvedValueOnce(ok());

      await serviceRequest(serviceId as any, "/x");
      expect(authOf(fetchSpy.mock.calls[0])).toBe(`Basic ${btoa(":token")}`);
    },
  );

  it.each(["glances", "nzbget", "rtorrent", "transmission"])(
    "pings %s with the same credential rule as its real requests",
    async (serviceId) => {
      // pingService kept the old `username && password` guard, so the same
      // token-in-password instance was pinged completely unauthenticated —
      // and a permanently-401ing server still read as reachable.
      mockStateRef.current.serviceInstances[serviceId] = [
        {
          id: `${serviceId}-ping-uuid`,
          enabled: true,
          name: serviceId,
          localUrl: `http://${serviceId}-ping.local`,
          remoteUrl: "",
          useRemote: false,
        },
      ];
      mockStateRef.current.instanceSecrets[`${serviceId}-ping-uuid`] = {
        password: "token",
      };
      mockStateRef.current.activeInstance[serviceId] = `${serviceId}-ping-uuid`;
      fetchSpy.mockResolvedValueOnce(ok());

      await pingService(serviceId as any);
      expect(authOf(fetchSpy.mock.calls[0])).toBe(`Basic ${btoa(":token")}`);
    },
  );

  it("carries the nonce count forward when the server re-issues a stale nonce", async () => {
    // Apache's AuthDigestNcCheck and nginx auth_digest's replay window reject
    // a count that does not increase, so a re-challenge on the SAME nonce must
    // not restart at 00000001.
    const staleSameNonce = {
      ...challenge(),
      headers: new Headers({
        "www-authenticate":
          'Digest realm="svc", algorithm=MD5, nonce="n1", qop="auth", stale=true',
      }),
    };
    fetchSpy
      .mockResolvedValueOnce(challenge())
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce(staleSameNonce)
      .mockResolvedValueOnce(ok());

    await serviceRequest("glances", "/x");
    expect(authOf(fetchSpy.mock.calls[1])).toContain("nc=00000001");

    await serviceRequest("glances", "/x");
    // Third call reuses the cached session at nc=2, is told the nonce is
    // stale, and the retry must go out at nc=3 rather than back to 1.
    expect(authOf(fetchSpy.mock.calls[2])).toContain("nc=00000002");
    expect(authOf(fetchSpy.mock.calls[3])).toContain("nc=00000003");
  });

  it("stops retrying when the same nonce comes back without a stale flag", async () => {
    // Same nonce, no `stale`: the credentials were refused, and recomputing
    // against an identical nonce can only produce an identical verdict.
    fetchSpy
      .mockResolvedValueOnce(challenge())
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce(challenge());

    await serviceRequest("glances", "/x");
    await expect(serviceRequest("glances", "/x")).rejects.toThrow(HttpError);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("shares one session between a health check and the requests that follow", async () => {
    // The probe used to key its cache by full probe URL while serviceRequest
    // keyed by instance + base URL, so a successful Test Connection never
    // spared the first real request its 401.
    fetchSpy
      .mockResolvedValueOnce(challenge())
      .mockResolvedValueOnce(ok())
      .mockResolvedValueOnce(ok());

    await expect(
      testServiceConnection("glances", {
        url: "http://glances.local:61208",
        username: "u",
        password: "p",
        instanceId: "glances-uuid",
      }),
    ).resolves.toMatchObject({ kind: "ok" });

    await serviceRequest("glances", "/x");
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(authOf(fetchSpy.mock.calls[2])).toMatch(/^Digest /);
    expect(authOf(fetchSpy.mock.calls[2])).toContain("nc=00000002");
  });
});

// A successful handshake caches the server nonce for the instance + URL. The
// file-level beforeEach clears that cache, so these can sit anywhere.
describe("serviceRequest — Digest nonce reuse (#352)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  const XML = '<?xml version="1.0"?><methodResponse><params></params></methodResponse>';

  function xmlOk() {
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      headers: new Headers({ "content-type": "text/xml" }),
      text: async () => XML,
      clone() {
        return this;
      },
    };
  }

  function challenge() {
    return {
      ok: false,
      status: 401,
      statusText: "Unauthorized",
      headers: new Headers({
        "www-authenticate":
          'Digest realm="rtorrent", algorithm=MD5, nonce="abc123", qop="auth"',
      }),
      json: async () => {
        throw new Error("not json");
      },
      text: async () => "",
      clone() {
        return this;
      },
    };
  }

  function authOf(call: any[]): string {
    return (call[1].headers as Headers).get("authorization") ?? "";
  }

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = jest.fn();
    global.fetch = fetchSpy as any;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("reuses the server nonce with an incrementing count instead of re-challenging", async () => {
    fetchSpy
      .mockResolvedValueOnce(challenge())
      .mockResolvedValueOnce(xmlOk())
      .mockResolvedValueOnce(xmlOk());

    const call = () =>
      serviceRequest<string>("rtorrent", "", {
        method: "POST",
        headers: { "Content-Type": "text/xml" },
        body: "<methodCall/>",
      });

    await expect(call()).resolves.toBe(XML);
    // First request: Basic, refused, answered with Digest.
    expect(authOf(fetchSpy.mock.calls[0])).toMatch(/^Basic /);
    expect(authOf(fetchSpy.mock.calls[1])).toContain("nc=00000001");

    await expect(call()).resolves.toBe(XML);
    // Second request goes straight out authenticated: no second 401 round trip.
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    const third = authOf(fetchSpy.mock.calls[2]);
    expect(third).toMatch(/^Digest /);
    expect(third).toContain('nonce="abc123"');
    expect(third).toContain("nc=00000002");
  });

  it("drops the cached nonce when the credentials stop working", async () => {
    // A rejected retry must not leave a session behind, or every later request
    // would ship a doomed Authorization header and hide the real challenge.
    fetchSpy.mockResolvedValueOnce(challenge()).mockResolvedValueOnce(challenge());

    await expect(
      serviceRequest<string>("rtorrent", "", { method: "POST", body: "<methodCall/>" }),
    ).rejects.toThrow(HttpError);

    fetchSpy.mockResolvedValueOnce(xmlOk());
    await serviceRequest<string>("rtorrent", "", { method: "POST", body: "<methodCall/>" });
    expect(authOf(fetchSpy.mock.calls[2])).toMatch(/^Basic /);
  });
});


// ---------------------------------------------------------------------------
// Seerr sign-in modes (#332)
// ---------------------------------------------------------------------------

const SEERR_ID = "seerr-uuid";
const SEERR_URL = "http://seerr.local:5055";
const SEERR_ME = { id: 7, displayName: "Sarah", permissions: 32 };

/** A state with one Seerr instance in the given mode holding the given secrets. */
function withSeerr(
  authMode: FakeInstance["authMode"],
  secrets: FakeSecrets,
): FakeState {
  const base = makeState();
  return makeState({
    serviceInstances: {
      ...base.serviceInstances,
      overseerr: [
        {
          id: SEERR_ID,
          enabled: true,
          name: "Seerr",
          localUrl: SEERR_URL,
          remoteUrl: "",
          useRemote: false,
          ...(authMode ? { authMode } : {}),
        },
      ],
    },
    instanceSecrets: { ...base.instanceSecrets, [SEERR_ID]: { ...secrets } },
    activeInstance: { ...base.activeInstance, overseerr: SEERR_ID },
  });
}

function seerrResponse(
  status: number,
  body: unknown,
  contentType = "application/json",
) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    headers: new Headers({ "content-type": contentType }),
    json: async () => {
      if (typeof body === "string") throw new SyntaxError("not json");
      return body;
    },
    text: async () => text,
    clone() {
      return this;
    },
  };
}

const requestOf = (spy: jest.Mock, n: number) => {
  const [url, init] = spy.mock.calls[n] as [string, RequestInit];
  const headers = init.headers as Headers;
  return {
    url,
    method: init.method ?? "GET",
    headers,
    body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
  };
};

describe("serviceRequest — Seerr session modes (#332)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = fetchMock();
    global.fetch = fetchSpy as any;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("keeps sending X-Api-Key in the default (API key) mode", async () => {
    mockStateRef.current = withSeerr(undefined, { apiKey: "admin-key" });
    await serviceRequest("overseerr", "/request");
    expect(requestOf(fetchSpy, 0).headers.get("X-Api-Key")).toBe("admin-key");
  });

  // Seerr's checkUser gives X-API-Key precedence over the session, and
  // updateInstanceSecrets merges, so a key left behind from before the mode
  // switch would silently turn a signed-in user back into the admin.
  it("never sends X-Api-Key in a session mode, even with a stale key stored", async () => {
    mockStateRef.current = withSeerr("local", {
      apiKey: "stale-admin-key",
      username: "me@example.com",
      password: "pw",
    });
    await serviceRequest("overseerr", "/request");
    expect(requestOf(fetchSpy, 0).headers.get("X-Api-Key")).toBeNull();
  });

  it("treats the Plex token in the apiKey slot as a token, not a key", async () => {
    mockStateRef.current = withSeerr("plex", { apiKey: "plex-token" });
    await serviceRequest("overseerr", "/request");
    expect(requestOf(fetchSpy, 0).headers.get("X-Api-Key")).toBeNull();
  });

  // Custom headers merge first. One named X-Api-Key would authenticate every
  // session-mode call as the admin, bypassing the signed-in account entirely.
  it("drops a user-supplied X-Api-Key header in a session mode", async () => {
    mockStateRef.current = withSeerr("local", {
      username: "me@example.com",
      password: "pw",
      customHeaders: { "X-Api-Key": "pasted-admin-key", "X-Proxy": "1" },
    });
    await serviceRequest("overseerr", "/request");
    const { headers } = requestOf(fetchSpy, 0);
    expect(headers.get("X-Api-Key")).toBeNull();
    expect(headers.get("X-Proxy")).toBe("1");
  });

  it("drops a user-supplied Cookie header so the jar's session wins", async () => {
    mockStateRef.current = withSeerr("local", {
      username: "me@example.com",
      password: "pw",
      customHeaders: { Cookie: "connect.sid=stale", "X-Proxy": "1" },
    });
    await serviceRequest("overseerr", "/request");
    const { headers } = requestOf(fetchSpy, 0);
    expect(headers.get("Cookie")).toBeNull();
    expect(headers.get("X-Proxy")).toBe("1");
  });
});

describe("testServiceConnection — Seerr sign-in modes (#332)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = jest.fn();
    global.fetch = fetchSpy as any;
    mockStateRef.current = withSeerr("local", {});
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  const noSession = () => seerrResponse(403, { status: 403, error: "Please sign in." });

  it("signs in with email + password from an unsaved form, then logs out", async () => {
    // No instanceId: the typed credentials are what is under test, so the
    // probe must not consult the jar first (a cookie from another account
    // would make a wrong password look right). Login, then logout.
    fetchSpy
      .mockResolvedValueOnce(seerrResponse(200, SEERR_ME))
      .mockResolvedValueOnce(seerrResponse(200, { status: "ok" }));
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "me@example.com",
      password: "pw",
      apiKey: "stale-admin-key",
      seerrAuthMode: "local",
    });
    expect(result.kind).toBe("ok");
    const login = requestOf(fetchSpy, 0);
    expect(login.url).toBe(`${SEERR_URL}/api/v1/auth/local`);
    expect(login.method).toBe("POST");
    expect(login.body).toEqual({ email: "me@example.com", password: "pw" });
    expect(login.headers.get("X-Api-Key")).toBeNull();
    const logout = requestOf(fetchSpy, 1);
    expect(logout.url).toBe(`${SEERR_URL}/api/v1/auth/logout`);
    expect(logout.method).toBe("POST");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("posts exactly username + password for Jellyfin and Emby", async () => {
    fetchSpy
      .mockResolvedValueOnce(seerrResponse(200, SEERR_ME))
      .mockResolvedValueOnce(seerrResponse(200, { status: "ok" }));
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "sarah",
      password: "pw",
      seerrAuthMode: "mediaServer",
    });
    expect(result.kind).toBe("ok");
    const login = requestOf(fetchSpy, 0);
    expect(login.url).toBe(`${SEERR_URL}/api/v1/auth/jellyfin`);
    expect(Object.keys(login.body).sort()).toEqual(["password", "username"]);
  });

  it("posts the plex.tv token as authToken", async () => {
    fetchSpy
      .mockResolvedValueOnce(seerrResponse(200, SEERR_ME))
      .mockResolvedValueOnce(seerrResponse(200, { status: "ok" }));
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      apiKey: "plex-token",
      seerrAuthMode: "plex",
    });
    expect(result.kind).toBe("ok");
    const login = requestOf(fetchSpy, 0);
    expect(login.url).toBe(`${SEERR_URL}/api/v1/auth/plex`);
    expect(login.body).toEqual({ authToken: "plex-token" });
  });

  it("asks for the credential before touching the network", async () => {
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "me@example.com",
      seerrAuthMode: "local",
    });
    expect(result).toEqual({ kind: "auth_failed", message: "Enter your Seerr email and password" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reports wrong credentials on a 403", async () => {
    fetchSpy.mockResolvedValueOnce(
      seerrResponse(403, { status: 403, message: "Access denied." }),
    );
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "me@example.com",
      password: "nope",
      seerrAuthMode: "local",
    });
    expect(result).toEqual({ kind: "auth_failed", message: "Wrong email or password" });
  });

  // csurf sits before the session middleware and answers with express's HTML
  // error page. That must not read as an auth proxy or as a bad password.
  it("recognises a CSRF rejection and names the fix", async () => {
    fetchSpy.mockResolvedValueOnce(
      seerrResponse(
        403,
        "<html><body><pre>ForbiddenError: invalid csrf token</pre></body></html>",
        "text/html; charset=utf-8",
      ),
    );
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "me@example.com",
      password: "pw",
      seerrAuthMode: "local",
    });
    expect(result).toEqual({ kind: "unreachable", message: SEERR_CSRF_MESSAGE });
  });

  it("maps a disabled sign-in method to an actionable failure", async () => {
    fetchSpy.mockResolvedValueOnce(seerrResponse(500, { error: "Jellyfin login is disabled" }));
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "sarah",
      password: "pw",
      seerrAuthMode: "mediaServer",
    });
    expect(result).toEqual({
      kind: "auth_failed",
      message: SEERR_LOGIN_DISABLED_MESSAGE.mediaServer,
    });
  });

  it("explains a 404 on /auth/jellyfin as an Overseerr server", async () => {
    fetchSpy.mockResolvedValueOnce(
      seerrResponse(404, "<html>Cannot POST /api/v1/auth/jellyfin</html>", "text/html"),
    );
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "sarah",
      password: "pw",
      seerrAuthMode: "mediaServer",
    });
    expect(result).toEqual({ kind: "auth_failed", message: SEERR_NO_JELLYFIN_ROUTE_MESSAGE });
  });

  it("reports an auth proxy when the login answers with an HTML page", async () => {
    fetchSpy.mockResolvedValueOnce(
      seerrResponse(200, "<html><form>proxy login</form></html>", "text/html"),
    );
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "me@example.com",
      password: "pw",
      seerrAuthMode: "local",
    });
    expect(result.kind).toBe("unreachable");
  });

  // The 30-second health poll: an established session is validated with one
  // GET and no login, so polling never churns server-side sessions.
  it("validates an established saved session with a single GET /auth/me", async () => {
    setSeerrSession(SEERR_ID, "seerr.local", SEERR_ME);
    fetchSpy.mockResolvedValueOnce(seerrResponse(200, SEERR_ME));
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "me@example.com",
      password: "pw",
      instanceId: SEERR_ID,
      seerrAuthMode: "local",
    });
    expect(result.kind).toBe("ok");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const me = requestOf(fetchSpy, 0);
    expect(me.url).toBe(`${SEERR_URL}/api/v1/auth/me`);
    expect(me.method).toBe("GET");
    expect(me.headers.get("X-Api-Key")).toBeNull();
  });

  it("re-logs in a saved instance whose session went stale, without logging out", async () => {
    setSeerrSession(SEERR_ID, "seerr.local", SEERR_ME);
    fetchSpy
      .mockResolvedValueOnce(noSession()) // validate: stale
      .mockResolvedValueOnce(noSession()) // shared login fn re-checks the jar
      .mockResolvedValueOnce(seerrResponse(200, SEERR_ME)); // POST /auth/local
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "me@example.com",
      password: "pw",
      instanceId: SEERR_ID,
      seerrAuthMode: "local",
    });
    expect(result.kind).toBe("ok");
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(requestOf(fetchSpy, 2).url).toBe(`${SEERR_URL}/api/v1/auth/local`);
  });

  it("reuses a jar cookie on a cold start instead of logging in again", async () => {
    // Not established in memory (fresh launch), but the platform jar still
    // holds a live cookie: the first GET answers with the user.
    fetchSpy.mockResolvedValueOnce(seerrResponse(200, SEERR_ME));
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "me@example.com",
      password: "pw",
      instanceId: SEERR_ID,
      seerrAuthMode: "local",
    });
    expect(result.kind).toBe("ok");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(requestOf(fetchSpy, 0).method).toBe("GET");
  });

  it("never lets a custom X-Api-Key header reach a sign-in probe", async () => {
    fetchSpy
      .mockResolvedValueOnce(seerrResponse(200, SEERR_ME))
      .mockResolvedValueOnce(seerrResponse(200, { status: "ok" }));
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "me@example.com",
      password: "pw",
      customHeaders: { "x-api-key": "pasted-admin-key" },
      seerrAuthMode: "local",
    });
    expect(result.kind).toBe("ok");
    expect(requestOf(fetchSpy, 0).headers.get("X-Api-Key")).toBeNull();
  });

  // After a credential change the jar may still hold the previous account's
  // cookie on this host; validate-first would adopt it. The host is marked
  // stale (persisted, per host) until a credential login succeeds there.
  it("posts credentials without consulting the jar while the host is stale, then lifts the mark", async () => {
    mockStateRef.current.seerrStaleHosts = { [SEERR_ID]: ["seerr.local", "seerr.example.com"] };
    fetchSpy.mockResolvedValueOnce(seerrResponse(200, SEERR_ME));
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "me@example.com",
      password: "pw",
      instanceId: SEERR_ID,
      seerrAuthMode: "local",
    });
    expect(result.kind).toBe("ok");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const login = requestOf(fetchSpy, 0);
    expect(login.method).toBe("POST");
    expect(login.url).toBe(`${SEERR_URL}/api/v1/auth/local`);
    // Only THIS host is cleared; the remote host still needs its own login.
    expect(mockStateRef.current.seerrStaleHosts[SEERR_ID]).toEqual(["seerr.example.com"]);
  });

  it("still probes /auth/me with the key in API-key mode", async () => {
    fetchSpy.mockResolvedValueOnce(seerrResponse(200, { ...SEERR_ME, id: 1, permissions: 2 }));
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      apiKey: "admin-key",
      instanceId: SEERR_ID,
    });
    expect(result.kind).toBe("ok");
    const me = requestOf(fetchSpy, 0);
    expect(me.headers.get("X-Api-Key")).toBe("admin-key");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("reports an auth proxy in API-key mode instead of a green dot over an HTML 200", async () => {
    fetchSpy.mockResolvedValueOnce(
      seerrResponse(200, "<!doctype html><html><body>Sign in</body></html>", "text/html"),
    );
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      apiKey: "admin-key",
    });
    expect(result.kind).toBe("unreachable");
  });

  // Testing edited credentials logs the typed account in, which takes over
  // the host's cookie. The saved instance that had a session there gets it
  // back with a credential login of its own (never validate-first, which
  // would adopt the typed account), and nothing is logged out: in
  // mediaServer mode a logout also deletes a Jellyfin/Emby device.
  it("hands the host back to the saved instance after an unsaved-form test", async () => {
    mockStateRef.current = withSeerr("local", { username: "me@example.com", password: "saved-pw" });
    setSeerrSession(SEERR_ID, "seerr.local", SEERR_ME);
    fetchSpy
      .mockResolvedValueOnce(seerrResponse(200, { ...SEERR_ME, id: 9 })) // typed account
      .mockResolvedValueOnce(seerrResponse(200, SEERR_ME)); // saved account, restored
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "other@example.com",
      password: "typed-pw",
      seerrAuthMode: "local",
    });
    expect(result.kind).toBe("ok");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(requestOf(fetchSpy, 0).body).toEqual({ email: "other@example.com", password: "typed-pw" });
    const restore = requestOf(fetchSpy, 1);
    expect(restore.url).toBe(`${SEERR_URL}/api/v1/auth/local`);
    expect(restore.body).toEqual({ email: "me@example.com", password: "saved-pw" });
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).endsWith("/auth/logout"))).toBe(false);
    expect(isSeerrSessionEstablished(SEERR_ID, "seerr.local")).toBe(true);
    expect(mockStateRef.current.seerrStaleHosts[SEERR_ID]).toEqual([]);
  });

  // The jar outlives the process while the session cache does not. After a
  // cold start the saved instance is typically running on a cookie the cache
  // has never seen, and a cache-driven restore would find nothing and log
  // the host out (in mediaServer mode: delete the Jellyfin/Emby device). The
  // targets therefore come from the saved configuration.
  it("restores a saved instance on the host after a cold start, when the cache is empty", async () => {
    mockStateRef.current = withSeerr("mediaServer", { username: "sarah", password: "saved-pw" });
    expect(isSeerrSessionEstablished(SEERR_ID, "seerr.local")).toBe(false);
    fetchSpy
      .mockResolvedValueOnce(seerrResponse(200, { ...SEERR_ME, id: 9 })) // typed account
      .mockResolvedValueOnce(seerrResponse(200, SEERR_ME)); // saved account, restored
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "other",
      password: "typed-pw",
      seerrAuthMode: "mediaServer",
    });
    expect(result.kind).toBe("ok");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const restore = requestOf(fetchSpy, 1);
    expect(restore.url).toBe(`${SEERR_URL}/api/v1/auth/jellyfin`);
    expect(restore.body).toEqual({ username: "sarah", password: "saved-pw" });
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).endsWith("/auth/logout"))).toBe(false);
    expect(isSeerrSessionEstablished(SEERR_ID, "seerr.local")).toBe(true);
  });

  it("logs out when the saved sign-in instance lives on another host", async () => {
    mockStateRef.current = withSeerr("local", { username: "me@example.com", password: "saved-pw" });
    fetchSpy
      .mockResolvedValueOnce(seerrResponse(200, { ...SEERR_ME, id: 9 }))
      .mockResolvedValueOnce(seerrResponse(200, { status: "ok" }));
    const result = await testServiceConnection("overseerr", {
      url: "http://other.example.com:5055",
      username: "other@example.com",
      password: "typed-pw",
      seerrAuthMode: "local",
    });
    expect(result.kind).toBe("ok");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(requestOf(fetchSpy, 1).url).toBe("http://other.example.com:5055/api/v1/auth/logout");
  });

  it("still marks the host stale when the restore fails, so the next login posts credentials", async () => {
    mockStateRef.current = withSeerr("local", { username: "me@example.com", password: "saved-pw" });
    setSeerrSession(SEERR_ID, "seerr.local", SEERR_ME);
    fetchSpy
      .mockResolvedValueOnce(seerrResponse(200, { ...SEERR_ME, id: 9 }))
      .mockRejectedValueOnce(new TypeError("Network request failed"));
    const result = await testServiceConnection("overseerr", {
      url: SEERR_URL,
      username: "other@example.com",
      password: "typed-pw",
      seerrAuthMode: "local",
    });
    expect(result.kind).toBe("ok");
    expect(isSeerrSessionEstablished(SEERR_ID, "seerr.local")).toBe(false);
    expect(mockStateRef.current.seerrStaleHosts[SEERR_ID]).toEqual(["seerr.local"]);
  });

  it("marks a refused credential so the query retry policy stops (status 401)", () => {
    expect(new SeerrLoginError({ kind: "auth_failed", message: "no" }).status).toBe(401);
    expect(new SeerrLoginError({ kind: "unreachable", message: "no" }).status).toBeUndefined();
  });
});

describe("ensureSeerrSession — guards (#332)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = fetchMock();
    global.fetch = fetchSpy as any;
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  // The session bootstrap runs BEFORE serviceRequest and what it sends is
  // the account's password or Plex token, so serviceRequest's LAN guard has
  // to hold here too: local URLs are for the home network only.
  it("never posts credentials to a private address off Wi-Fi", async () => {
    mockStateRef.current = withSeerr("local", { username: "me@example.com", password: "pw" });
    mockStateRef.current.serviceInstances.overseerr[0].localUrl = "http://192.168.1.10:5055";
    mockStateRef.current.isOnLan = false;
    mockVpnModule.active = false;
    await expect(ensureSeerrSession(SEERR_ID)).rejects.toThrow(
      "private LAN address not reachable off Wi-Fi",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("does nothing for a disabled instance", async () => {
    mockStateRef.current = withSeerr("local", { username: "me@example.com", password: "pw" });
    mockStateRef.current.serviceInstances.overseerr[0].enabled = false;
    await expect(ensureSeerrSession(SEERR_ID)).rejects.toThrow("not enabled");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("checkInstanceHealth — Seerr logins suspended (#332)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = jest.fn();
    global.fetch = fetchSpy as any;
    mockStateRef.current = withSeerr("local", { username: "me@example.com", password: "pw" });
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  // A save or import holds the logins suspended for its span; a probe that
  // lands then must not turn the dot red (the health watcher would push a
  // "Service offline" notification for a settings edit).
  it("repeats the last verdict instead of reporting offline", async () => {
    fetchSpy.mockResolvedValueOnce(seerrResponse(200, SEERR_ME));
    const before = await checkInstanceHealth("overseerr", SEERR_ID);
    expect(before.kind).toBe("ok");

    const release = suspendSeerrLogins(SEERR_ID);
    try {
      const during = await checkInstanceHealth("overseerr", SEERR_ID);
      expect(during.kind).toBe("ok");
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      release();
    }
  });

  it("maps a login rejected mid-probe by the suspension the same way", async () => {
    // Not established, jar empty: the probe needs a login, which the
    // suspension refuses. No prior verdict, so the honest answer is the
    // suspension's own message, not a fabricated ok.
    fetchSpy.mockResolvedValueOnce(seerrResponse(403, { error: "Please sign in." }));
    const release = suspendSeerrLogins("other-instance");
    try {
      const result = await testServiceConnection("overseerr", {
        url: SEERR_URL,
        username: "me@example.com",
        password: "pw",
        instanceId: SEERR_ID,
        seerrAuthMode: "local",
      });
      // Only "other-instance" is suspended: this one logs in normally.
      expect(result.kind).not.toBe("ok");
    } finally {
      release();
    }
  });
});

describe("rTorrent XML-RPC path (#504)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  const XML_OK =
    '<?xml version="1.0"?><methodResponse><params></params></methodResponse>';

  function respond(over: Record<string, any> = {}) {
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      headers: new Headers({ "content-type": "text/xml" }),
      text: async () => XML_OK,
      clone() {
        return this;
      },
      ...over,
    };
  }

  // The rtorrent fixture with a bare origin and the given mount override.
  function stateWithRpcPath(rpcPath?: string): FakeState {
    const state = makeState();
    state.serviceInstances.rtorrent = [
      { ...state.serviceInstances.rtorrent[0], localUrl: "https://box.example", rpcPath },
    ];
    return state;
  }

  const post = () =>
    serviceRequest<string>("rtorrent", "", {
      method: "POST",
      headers: { "Content-Type": "text/xml" },
      body: "<methodCall/>",
    });

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = jest.fn().mockResolvedValue(respond());
    global.fetch = fetchSpy as any;
    resetDigestSessions();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("posts to /RPC2 when no path is set", async () => {
    mockStateRef.current = stateWithRpcPath(undefined);
    await post();
    expect(fetchSpy.mock.calls[0][0]).toBe("https://box.example/RPC2");
  });

  it("posts to the instance's own mount", async () => {
    mockStateRef.current = stateWithRpcPath("/xmlrpc");
    await post();
    expect(fetchSpy.mock.calls[0][0]).toBe("https://box.example/xmlrpc");
  });

  it('treats "/" as XML-RPC at the root of the base URL', async () => {
    mockStateRef.current = stateWithRpcPath("/");
    await post();
    expect(fetchSpy.mock.calls[0][0]).toBe("https://box.example");
  });

  it("probes the form's path in Test Connection", async () => {
    mockStateRef.current = makeState();
    await expect(
      testServiceConnection("rtorrent", { url: "https://box.example", rpcPath: "/xmlrpc" }),
    ).resolves.toMatchObject({ kind: "ok" });
    expect(fetchSpy.mock.calls[0][0]).toBe("https://box.example/xmlrpc");
  });

  it("points a 404 at the XML-RPC path setting", async () => {
    mockStateRef.current = makeState();
    fetchSpy.mockResolvedValueOnce(
      respond({ ok: false, status: 404, statusText: "Not Found", text: async () => "" }),
    );
    const result = await testServiceConnection("rtorrent", { url: "https://box.example" });
    expect(result).toEqual({
      kind: "unreachable",
      message:
        "Nothing at /RPC2. If your server mounts XML-RPC elsewhere (e.g. /xmlrpc), set the XML-RPC path",
    });
  });
});

describe("AdGuard Home connection probe (#575)", () => {
  let originalFetch: typeof global.fetch;
  let fetchSpy: jest.Mock;

  const HTML_LOGIN =
    "<!DOCTYPE html><html><head><title>Sign in</title></head><body>Cloudflare Access</body></html>";

  function respond(
    status: number,
    body: string,
    contentType = "text/plain; charset=utf-8",
  ) {
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: status === 200 ? "OK" : "Error",
      headers: new Headers({ "content-type": contentType }),
      text: async () => body,
      json: async () => JSON.parse(body),
    };
  }

  beforeEach(() => {
    originalFetch = global.fetch;
    fetchSpy = jest.fn();
    global.fetch = fetchSpy as any;
    mockStateRef.current = makeState();
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("rejects a 200 HTML login page on credentialed /control/login", async () => {
    fetchSpy.mockResolvedValueOnce(respond(200, HTML_LOGIN, "text/html; charset=utf-8"));
    const result = await testServiceConnection("adguard", {
      url: "https://adguard.example.com",
      username: "admin",
      password: "secret",
    });
    expect(result).toEqual({
      kind: "unreachable",
      message: expect.stringMatching(/authentication proxy/i),
    });
  });

  it("rejects a 403 HTML proxy page on credentialed /control/login as unreachable", async () => {
    fetchSpy.mockResolvedValueOnce(respond(403, HTML_LOGIN, "text/html; charset=utf-8"));
    const result = await testServiceConnection("adguard", {
      url: "https://adguard.example.com",
      username: "admin",
      password: "secret",
    });
    expect(result).toEqual({
      kind: "unreachable",
      message: expect.stringMatching(/authentication proxy/i),
    });
  });

  it("accepts a plain-text OK on credentialed /control/login", async () => {
    fetchSpy.mockResolvedValueOnce(respond(200, "OK", "text/plain; charset=utf-8"));
    const result = await testServiceConnection("adguard", {
      url: "https://adguard.example.com",
      username: "admin",
      password: "secret",
    });
    expect(result).toMatchObject({ kind: "ok" });
  });

  it("reports plain-text 403 from /control/login as auth_failed", async () => {
    fetchSpy.mockResolvedValueOnce(
      respond(403, "invalid username or password\n", "text/plain; charset=utf-8"),
    );
    const result = await testServiceConnection("adguard", {
      url: "https://adguard.example.com",
      username: "admin",
      password: "wrong",
    });
    expect(result).toEqual({
      kind: "auth_failed",
      message: "invalid username or password",
    });
  });

  it("rejects a 200 HTML page on userless /control/status", async () => {
    fetchSpy.mockResolvedValueOnce(respond(200, HTML_LOGIN, "text/html; charset=utf-8"));
    const result = await testServiceConnection("adguard", {
      url: "https://adguard.example.com",
    });
    expect(result).toEqual({
      kind: "unreachable",
      message: expect.stringMatching(/authentication proxy/i),
    });
  });

  it("rejects non-AdGuard JSON on userless /control/status", async () => {
    fetchSpy.mockResolvedValueOnce(respond(200, "{}", "application/json"));
    const result = await testServiceConnection("adguard", {
      url: "https://adguard.example.com",
    });
    expect(result.kind).toBe("unreachable");
  });

  it("accepts valid /control/status JSON on a userless instance", async () => {
    fetchSpy.mockResolvedValueOnce(
      respond(200, JSON.stringify({ version: "v1.0.1", running: true }), "application/json"),
    );
    const result = await testServiceConnection("adguard", {
      url: "https://adguard.example.com",
    });
    expect(result).toMatchObject({ kind: "ok" });
  });
});
