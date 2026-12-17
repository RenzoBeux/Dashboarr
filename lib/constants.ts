export const SERVICE_IDS = [
  "qbittorrent",
  "rtorrent",
  "transmission",
  "deluge",
  "sabnzbd",
  "nzbget",
  "radarr",
  "sonarr",
  "lidarr",
  "bindery",
  "overseerr",
  "tautulli",
  "tracearr",
  "jellystat",
  "prowlarr",
  "jackett",
  "nzbhydra2",
  "plex",
  "jellyfin",
  "emby",
  "navidrome",
  "glances",
  "bazarr",
  "unraid",
  "truenas",
  "tdarr",
  "autobrr",
  "cleanuparr",
  "pihole",
  "maintainerr",
  "adguard",
  "beszel",
] as const;

export type ServiceId = (typeof SERVICE_IDS)[number];

export const SERVICE_DEFAULTS: Record<
  ServiceId,
  {
    name: string;
    defaultPort: number;
    apiBasePath: string;
    pingPath: string;
    /**
     * The service authenticates with an HTTP auth mount (Basic, upgrading to
     * Digest when the server asks) rather than an API key or a cookie session.
     * lib/http-client.ts derives its credential handling from this flag, so a
     * new HTTP-auth service only has to set it here.
     */
    httpAuth?: true;
  }
> = {
  qbittorrent: {
    name: "qBittorrent",
    defaultPort: 8080,
    apiBasePath: "/api/v2",
    pingPath: "/app/version",
  },
  // rtorrent/ruTorrent speak XML-RPC over the SCGI HTTP mount, conventionally
  // /RPC2 (the mount ships in the standard ruTorrent web-server config and also
  // covers bare rtorrent). apiBasePath is that default mount; an instance's
  // `rpcPath` replaces it (#504, lib/http-client.ts apiBasePathFor), and users
  // with a nested /RPC2 can still include the prefix in their base URL. defaultPort is the web-server port in
  // front of rtorrent (not rtorrent's internal SCGI port). HTTP Basic auth.
  // The api module (services/rtorrent-api.ts) POSTs XML-RPC; there is no GET
  // ping endpoint, so pingPath is empty (the connection probe POSTs instead).
  rtorrent: {
    name: "rTorrent",
    defaultPort: 8080,
    apiBasePath: "/RPC2",
    pingPath: "",
    httpAuth: true,
  },
  // Transmission speaks JSON-RPC over a single POST /transmission/rpc endpoint.
  // Default web/RPC port is 9091. Auth is optional HTTP Basic; every request
  // also needs the X-Transmission-Session-Id CSRF token, fetched from the 409
  // response (handled in services/transmission-api.ts). No GET ping endpoint —
  // the connection probe and pingService POST session-get instead, so pingPath
  // is empty (mirrors nzbget/rtorrent).
  transmission: {
    name: "Transmission",
    defaultPort: 9091,
    apiBasePath: "/transmission/rpc",
    pingPath: "",
    httpAuth: true,
  },
  // Deluge's Web UI speaks JSON-RPC over a single POST /json endpoint. Default
  // web port is 8112. Auth is a WebUI *password* (no username) exchanged for a
  // `_session_id` cookie via the auth.login method — the qBittorrent model, not
  // an HTTP auth mount, so no httpAuth flag. There is no GET ping endpoint
  // (GET /json is not a JSON-RPC call), so pingPath is empty and both
  // pingService and the connection probe POST a method instead — mirrors
  // nzbget/rtorrent/transmission/unraid.
  deluge: {
    name: "Deluge",
    defaultPort: 8112,
    apiBasePath: "/json",
    pingPath: "",
  },
  // SAB has no REST routes — every call is /api?mode=<command>. The empty
  // pingPath combined with mode=version (injected as a param in pingService)
  // gives /api?mode=version&apikey=... at request time.
  sabnzbd: { name: "SABnzbd", defaultPort: 8080, apiBasePath: "/api", pingPath: "" },
  // NZBGet is JSON-RPC: every method is POST /jsonrpc with a JSON body. The
  // empty pingPath combined with the version method (issued as a POST in
  // pingService) gives /jsonrpc at request time.
  nzbget: {
    name: "NZBGet",
    defaultPort: 6789,
    apiBasePath: "/jsonrpc",
    pingPath: "",
    httpAuth: true,
  },
  radarr: { name: "Radarr", defaultPort: 7878, apiBasePath: "/api/v3", pingPath: "/system/status" },
  sonarr: { name: "Sonarr", defaultPort: 8989, apiBasePath: "/api/v3", pingPath: "/system/status" },
  // Lidarr is an *arr sibling but on the v1 API (not v3 like Radarr/Sonarr).
  lidarr: { name: "Lidarr", defaultPort: 8686, apiBasePath: "/api/v1", pingPath: "/system/status" },
  // Bindery is the Go rewrite that replaces the archived Readarr (books and
  // audiobooks). Despite the *arr-looking route names it is NOT an *arr fork
  // and has no /api/v3 — /api/v1 is its own native API. Note the probe path:
  // /api/v1/health is on the server's unauthenticated allowlist and answers
  // 200 without a key, so it would light the health dot green for a wrong API
  // key; /system/status is the cheapest endpoint that actually validates it.
  bindery: { name: "Bindery", defaultPort: 8787, apiBasePath: "/api/v1", pingPath: "/system/status" },
  overseerr: { name: "Seerr", defaultPort: 5055, apiBasePath: "/api/v1", pingPath: "/status" },
  tautulli: { name: "Tautulli", defaultPort: 8181, apiBasePath: "/api/v2", pingPath: "/home" },
  // Tracearr's read-only public API lives under /api/v1/public with Bearer-token
  // auth (Authorization: Bearer trr_pub_<token>). /health is the authenticated
  // ping/probe endpoint. Default Docker port is 3000.
  tracearr: {
    name: "Tracearr",
    defaultPort: 3000,
    apiBasePath: "/api/v1/public",
    pingPath: "/health",
  },
  // JellyStat is a Jellyfin statistics server (analogous to Tautulli for Plex).
  // Its REST API lives at the server root (/stats, /api, /proxy) — no version
  // prefix — and authenticates with an `x-api-token` header (see
  // services/jellystat-api.ts). Default Docker port is 3000. getLibraryOverview
  // is a cheap authenticated GET used as the ping/probe endpoint.
  jellystat: {
    name: "Jellystat",
    defaultPort: 3000,
    apiBasePath: "",
    pingPath: "/stats/getLibraryOverview",
  },
  prowlarr: { name: "Prowlarr", defaultPort: 9696, apiBasePath: "/api/v1", pingPath: "/system/status" },
  // Jackett authenticates with an `apikey` QUERY PARAM (not a header); its
  // admin REST endpoints (/indexers, /server/config) require the admin-password
  // cookie, so the only apikey-validated GETs are the results/Torznab routes.
  // pingPath is the Torznab meta endpoint — with t=indexers&configured=true
  // (injected as params in pingService) it lists configured indexers without
  // hitting any tracker, making it the cheapest authenticated probe.
  jackett: {
    name: "Jackett",
    defaultPort: 9117,
    apiBasePath: "/api/v2.0",
    pingPath: "/indexers/all/results/torznab/api",
  },
  // NZBHydra2's anonymous liveness probe (/actuator/health/ping, permitAll in
  // its SecurityConfig) is ROOT-mounted while everything we call lives under
  // /api — so apiBasePath is empty and every path in
  // services/nzbhydra2-api.ts carries its own /api prefix (the Cleanuparr /
  // JellyStat pattern). Auth is one install-wide key travelling as an `apikey`
  // QUERY PARAM (injected in lib/http-client.ts alongside Jackett's), plus a
  // copy inside the JSON body of the four POST stats/history endpoints.
  // The ping can't validate the key, so the connection probe uses t=caps.
  nzbhydra2: {
    name: "NZBHydra2",
    defaultPort: 5076,
    apiBasePath: "",
    pingPath: "/actuator/health/ping",
  },
  plex: { name: "Plex", defaultPort: 32400, apiBasePath: "", pingPath: "/identity" },
  jellyfin: { name: "Jellyfin", defaultPort: 8096, apiBasePath: "", pingPath: "/System/Info/Public" },
  // Emby shares Jellyfin's API surface (same default port, root API path, and
  // public System/Info endpoint). See lib/media-server-config.ts.
  emby: { name: "Emby", defaultPort: 8096, apiBasePath: "", pingPath: "/System/Info/Public" },
  // Navidrome speaks THREE roots on one host, so apiBasePath is empty and every
  // path in services/navidrome-api.ts carries its own prefix (the Cleanuparr /
  // JellyStat pattern): /rest/* is the Subsonic API, /api/* is the native
  // react-admin API (X-ND-Authorization: Bearer <jwt>), and /auth/login mints
  // that jwt. pingPath is getOpenSubsonicExtensions because it is the one
  // Subsonic route registered OUTSIDE the auth group (server/subsonic/api.go),
  // so it answers without credentials — which also means it cannot validate
  // them, and the connection probe uses /rest/ping instead.
  navidrome: {
    name: "Navidrome",
    defaultPort: 4533,
    apiBasePath: "",
    pingPath: "/rest/getOpenSubsonicExtensions",
  },
  glances: {
    name: "Glances",
    defaultPort: 61208,
    apiBasePath: "/api/4",
    pingPath: "/cpu",
    httpAuth: true,
  },
  bazarr: { name: "Bazarr", defaultPort: 6767, apiBasePath: "/api", pingPath: "/system/status" },
  // unRAID's official GraphQL API — native in unRAID 7.2+ (Settings →
  // Management Access), provided by the Unraid Connect plugin on older
  // versions. Everything is POST /graphql at the webgui root with X-Api-Key
  // auth; there is no GET ping endpoint (GET /graphql is rejected), so
  // pingService and the connection probe POST a minimal query instead
  // (mirrors nzbget/rtorrent/transmission). defaultPort is the webgui port.
  unraid: { name: "unRAID", defaultPort: 80, apiBasePath: "", pingPath: "/graphql" },
  // Versioned JSON-RPC over WSS, handled in lib/truenas-rpc.ts.
  truenas: { name: "TrueNAS", defaultPort: 443, apiBasePath: "", pingPath: "" },
  // Tdarr's REST API lives on the server process (port 8266), not the WebUI
  // (8265). Auth is optional (X-Api-Key when the server has it enabled — the
  // default X-Api-Key branch in http-client.ts covers it, no special case
  // needed). /status is a cheap always-available ping/probe endpoint.
  tdarr: { name: "Tdarr", defaultPort: 8266, apiBasePath: "/api/v2", pingPath: "/status" },
  // Autobrr's REST API authenticates with an X-API-Token header (not the
  // default X-Api-Key — see the branch in lib/http-client.ts). pingPath is the
  // anonymous liveness probe; the connection probe uses /release/stats instead
  // because liveness answers 200 regardless of the API key.
  autobrr: {
    name: "Autobrr",
    defaultPort: 7474,
    apiBasePath: "/api",
    pingPath: "/healthz/liveness",
  },
  // Cleanuparr's anonymous /health probe is ROOT-mounted while the REST API
  // lives under /api — so apiBasePath is empty and every path in
  // services/cleanuparr-api.ts carries its own /api prefix (the JellyStat
  // pattern). Auth is the default X-Api-Key header.
  cleanuparr: {
    name: "Cleanuparr",
    defaultPort: 11011,
    apiBasePath: "",
    pingPath: "/health",
  },
  // Pi-hole v6 ONLY. v6 replaced v5's PHP /admin/api.php with a real REST API
  // under /api served by FTL itself, and there is no compatibility shim — a v5
  // host 404s every path here, which runConnectionProbe detects and reports as
  // "requires Pi-hole v6 or newer" rather than as a bad password.
  //
  // Auth is one web password exchanged at POST /api/auth for a session id that
  // rides on every later call as X-FTL-SID (see services/pihole-api.ts). That
  // makes it the qBittorrent/Deluge shape — a login endpoint and a session —
  // not an API key and not an HTTP auth mount, so no httpAuth flag.
  //
  // pingPath is FTL's own unauthenticated endpoint (src/api/api.c registers
  // /info/login with auth-not-required), so it answers 200 with or without a
  // password: a fine reachability ping, and — the same trap as Autobrr's
  // /healthz/liveness and NZBHydra2's /actuator/health/ping — useless as a
  // credential probe. runConnectionProbe validates against /auth instead.
  //
  // defaultPort is v6's webserver.port default. The URL must be the web server
  // ROOT (http://pi.hole), never /admin — that is the single most common setup
  // mistake, and buildUrl would turn it into /admin/api/... 404s.
  pihole: {
    name: "Pi-hole",
    defaultPort: 80,
    apiBasePath: "/api",
    pingPath: "/info/login",
  },
  // apiBasePath is "" because Maintainerr's liveness ping and every data path
  // are root-mounted under their own /api prefix (the Cleanuparr pattern). The
  // API itself is unauthenticated; httpAuth carries optional reverse-proxy
  // Basic/Digest credentials, and nothing is sent on an open LAN.
  maintainerr: {
    name: "Maintainerr",
    defaultPort: 6246,
    apiBasePath: "",
    pingPath: "/api/health/live",
    httpAuth: true,
  },
  // AdGuard Home's API is served by the same process as its web UI, root-
  // mounted under /control (never /admin — that's Pi-hole's mount, not this
  // one). Auth is a username + password exchanged at POST /control/login for a
  // session carried in the `agh_session` cookie (internal/home/authhttp.go) —
  // the qBittorrent shape (login endpoint + cookie), not an API key and not
  // Pi-hole's header-SID, so no httpAuth flag. See services/adguard-api.ts.
  //
  // When an instance has zero users configured ("userless" mode), AGH's auth
  // middleware is bypassed entirely and every /control/* route answers with no
  // credentials at all — services/adguard-api.ts skips login in that case
  // rather than calling /control/login (which would 403 since there is no user
  // to match against).
  //
  // pingPath answers 401/403 rather than 200 when auth is required (unlike
  // Pi-hole's dedicated anonymous /info/login) — every /control/* route sits
  // behind the same global auth, per the OpenAPI security scheme. That's fine
  // for the generic <500-is-alive reachability check, but useless as a
  // credential probe; the actual session/health logic lives in
  // adguardHealthCheck (services/adguard-api.ts), mirroring how qBittorrent's
  // pingPath is bypassed by qbHealthCheck in hooks/use-service-health.ts.
  //
  // defaultPort is AGH's default web UI port (3000; first-run setup often
  // moves it to 80/443, which the user then sets explicitly).
  adguard: {
    name: "AdGuard Home",
    defaultPort: 3000,
    apiBasePath: "/control",
    pingPath: "/status",
  },
  // Beszel is a hub+agent server monitor backed by PocketBase — one hub
  // fans out to many monitored "systems" (see lib/types.ts's Beszel section
  // and services/beszel-api.ts). Auth is a PocketBase auth-token session
  // (POST /api/collections/{_superusers|users}/auth-with-password), the
  // qBittorrent/AdGuard shape (login endpoint + bearer token), so no
  // httpAuth flag — see lib/beszel-session.ts. pingPath is PocketBase's own
  // anonymous /api/health (confirmed live: 200 with or without credentials),
  // a fine reachability check but no credential probe — that's
  // runConnectionProbe's "beszel" case in lib/http-client.ts, which POSTs
  // the login itself.
  beszel: {
    name: "Beszel",
    defaultPort: 8090,
    apiBasePath: "/api",
    pingPath: "/health",
  },
};

export const POLLING_INTERVALS = {
  transferSpeed: 2000,
  activeTorrents: 5000,
  // Between two full reads of a torrent list, polls only read what changed. The
  // full one catches what those miss, such as a label edited elsewhere.
  torrentFullList: 5 * 60_000,
  serviceHealth: 30000,
  queue: 30000,
  calendar: 60000,
  diskSpace: 60000,
  // A library or Wanted list on screen: how often to look for a change, and the
  // age at which it is reloaded anyway (hooks/use-checked-list.ts).
  libraryCheck: 60_000,
  libraryReload: 10 * 60_000,
} as const;

// Live indexer searches (Sonarr/Radarr interactive search, Prowlarr and Jackett
// all-indexer fan-outs) query every configured tracker synchronously and often
// run past 30s. They need a far longer ceiling than http-client's 15s default,
// which otherwise aborts a search that was going to succeed.
export const INTERACTIVE_SEARCH_TIMEOUT = 90_000;

// Bazarr's manual subtitle search (GET /providers/movies|episodes) queries every
// enabled subtitle provider in turn, synchronously, and some throttle hard; two
// minutes is not unusual on a big provider list.
export const BAZARR_MANUAL_SEARCH_TIMEOUT = 180_000;

// POST /api/action/gravity shells out to `pihole -g`, which re-downloads every
// blocklist and rebuilds the database. Two to five minutes is normal on a Pi
// with many lists, so it needs its own ceiling well past the interactive-search
// one. Note the request cannot be cancelled: aborting only stops us reading the
// response, gravity keeps running server-side — which is why the caller treats
// a timeout as "still running" rather than as a failure, and confirms via
// stats/summary's gravity.last_update instead.
export const GRAVITY_UPDATE_TIMEOUT = 300_000;

export const DASHBOARD_WIDGET_IDS = [
  "server-stats",
  "speed-stats",
  "service-health",
  "downloads",
  "sabnzbd-queue",
  "nzbget-queue",
  "radarr-queue",
  "sonarr-queue",
  "lidarr-queue",
  "bindery-queue",
  "recently-downloaded",
  "calendar",
  "still-pending",
  "stream-monitor",
  "streaming-bandwidth",
  "overseerr-requests",
  "combined-now-playing",
  "plex-now-playing",
  "jellyfin-now-playing",
  "emby-now-playing",
  "navidrome-library",
  "prowlarr-stats",
  "jackett-indexers",
  "nzbhydra2-indexers",
  "bazarr-wanted",
  "wol-devices",
  "shortcuts",
  "disk-space",
  "arr-health",
  "unraid-array",
  "tdarr-queue",
  "autobrr-stats",
  "cleanuparr-stats",
  "pihole-status",
  "pihole-top-blocked",
  "adguard-status",
  "adguard-top-blocked",
  "beszel-systems",
] as const;

export type WidgetId = (typeof DASHBOARD_WIDGET_IDS)[number];

// Curated initial set of widgets for the Default dashboard on fresh installs.
// Users add more via the picker, or create extra dashboards.
export const DEFAULT_DASHBOARD_WIDGETS: WidgetId[] = [
  "service-health",
  "radarr-queue",
  "calendar",
];

// Display name for the auto-created first dashboard. Surfaced verbatim in the
// dashboard picker on fresh installs and after legacy migration.
export const DEFAULT_DASHBOARD_NAME = "Default";

// Cap on home-WiFi entries — applies both to the global list and to each
// dashboard's optional per-workspace override (v29). Enforced by the editors,
// the store, and the import schema so the three agree on one bound.
export const MAX_HOME_NETWORKS = 20;

// Old widget ids that have been renamed. Hydrate + import use this to remap
// stored values so users keep their dashboard layout across upgrades.
export const WIDGET_ID_RENAMES: Record<string, WidgetId> = {
  "sonarr-calendar": "calendar",
  // The Tautulli-only "Now Playing" widget was generalized into a unified
  // Tautulli + Tracearr stream monitor. Existing dashboards keep their slot.
  "tautulli-activity": "stream-monitor",
};

// MMKV key prefixes
export const STORAGE_KEYS = {
  services: "services",
  autoSwitchNetwork: "app.autoSwitchNetwork",
  // v32: opt-in "VPN connected counts as home" — while a VPN is up the app
  // behaves as on a confirmed home network (#185).
  treatVpnAsHome: "app.treatVpnAsHome",
  homeNetworks: "app.homeNetworks",
  // v14: per-user named dashboards, each with their own widget slots and
  // per-slot settings (so the same widget can appear with different instance
  // bindings on different dashboards).
  dashboards: "app.dashboards",
  activeDashboardId: "app.activeDashboardId",
  // Legacy keys — read-only fallback during one-time hydrate migration into
  // `dashboards`. Cleared after the migration runs.
  dashboardWidgetsLegacy: "app.dashboardWidgets",
  widgetSettingsLegacy: "app.widgetSettings",
  // Legacy key — read-only fallback for pre-widget-id dashboards.
  dashboardOrderLegacy: "app.dashboardOrder",
  notificationSettings: "app.notificationSettings",
  wolDevices: "app.wolDevices",
  // v56: user-defined web shortcuts for the Shortcuts widget (#344).
  shortcuts: "app.shortcuts",
  // Seerr sign-in (#332): per-instance list of hosts whose next login must
  // post credentials instead of trusting the platform cookie jar. Persisted
  // because the jar outlives the process while the in-memory session cache
  // (lib/seerr-session.ts) does not.
  seerrStaleHosts: "app.seerrStaleHosts",
  demoMode: "app.demoMode",
  hapticsEnabled: "app.hapticsEnabled",
  globalCustomHeaders: "app.globalCustomHeaders",
  uiScale: "app.uiScale",
  appTheme: "app.appTheme",
  weekStart: "app.weekStart",
  // v17: user-defined display order for the Services tab tiles. Stored as a
  // ServiceId[]; unknown ids in this list are ignored at render time, and
  // any SERVICE_IDS missing from the list are appended in their canonical
  // order — so adding a new service kind ships with a sensible default.
  servicesOrder: "app.servicesOrder",
  // (removed) persisted app.networkAwayFromHome — it is now EPHEMERAL runtime
  // state (config-store.networkAwayFromHome), recomputed each launch by
  // evaluateHomeNetwork() in lib/network.ts. Persisting a live network
  // observation caused the stale-cold-start half of #106; the orphaned key is
  // purged in hydrate.
  // v18 one-shot marker: pre-v18 builds clobbered useRemote with derived
  // network state. On first v18 launch the hydrate path resets useRemote
  // (only for installs that had auto-switch on) so the user starts from a
  // clean override; this flag prevents the reset from running twice.
  v18UseRemoteReset: "app.v18.useRemoteReset",
  // v22: one-shot flag for the multi-dashboard intro carousel. Set true on
  // first dismissal; the Settings → About → "Show workspace tour" row
  // resets it to false so users can replay.
  workspaceIntroSeen: "app.onboarding.workspaceIntroSeen",
  // One-shot flag for the Library tab's "swipe between Movies/TV" coachmark.
  // Set true once the hint has been dismissed (swipe, tap, or timeout) so it
  // never nags again.
  librarySwipeHintSeen: "app.onboarding.librarySwipeHintSeen",
  // Sticky hash→poster mapping for the Downloads widget. The *arr queue only
  // lists in-flight downloads, so without persistence the cover would vanish
  // the instant Radarr/Sonarr imports the file (#88). Populated additively
  // from queue + history; survives cold starts so seeding torrents still
  // render their posters on app open.
  torrentPosterCache: "app.torrentPosterCache",
  // Backend config backup (Refs #385). Hash of the last successfully uploaded
  // payload (minus exportedAt) so unchanged configs skip the upload, and the
  // server's timestamp for that upload so the Backend screen can show it
  // after a restart. Both non-secret; the key material lives in SecureStore.
  backendBackupLastHash: "app.backendBackup.lastHash",
  backendBackupLastAt: "app.backendBackup.lastAt",
  // Revision of the backend's "web" slot this phone last applied, so the
  // "edited on the web" prompt only fires for edits newer than that. Cleared
  // on unpair (a different backend's revisions are unrelated).
  backendWebSlotAppliedRevision: "app.backendBackup.webSlotAppliedRevision",
} as const;

// Whitelisted UI scale multipliers. Kept as a const so the schema and the
// settings UI agree on the allowed set.
export const UI_SCALES = [1, 1.15, 1.3] as const;
export type UiScale = (typeof UI_SCALES)[number];
export const DEFAULT_UI_SCALE: UiScale = 1;

// SecureStore key prefix
export const SECRET_PREFIX = "secrets";

// Standardized icon sizes
export const ICON = {
  XS: 12,
  SM: 16,
  MD: 20,
  LG: 24,
  XL: 32,
} as const;
