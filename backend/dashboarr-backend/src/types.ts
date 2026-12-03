import { z } from "zod";
import { WEB_SLOT_ID } from "./ui/overview-types.js";

// Keep this list in sync with the app's SERVICE_IDS (lib/constants.ts). The app
// pushes a config entry for every kind it knows about, so any kind missing here
// is rejected by `kind`'s enum below — and because one bad entry fails the whole
// `PUT /config`, that silently disables ALL push notifications, not just the
// unknown service. `configPayloadSchema` now drops unknown kinds defensively
// (see dropUnknownKinds), but this list should still mirror the app.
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
  "autobrr",
  "cleanuparr",
  "pihole",
  "tdarr",
  "maintainerr",
  "profilarr",
  "adguard",
  "beszel",
] as const;

export type ServiceId = (typeof SERVICE_IDS)[number];

export const serviceIdSchema = z.enum(SERVICE_IDS);

/**
 * Empty string or a real http(s) URL. Reject other schemes (file://, gopher://,
 * javascript:) so a compromised / misconfigured paired device can't turn the
 * backend's pollers into an SSRF primitive against internal network resources.
 */
const httpUrlOrEmpty = z.string().refine(
  (v) => {
    if (v === "") return true;
    try {
      const u = new URL(v);
      return u.protocol === "http:" || u.protocol === "https:";
    } catch {
      return false;
    }
  },
  { message: "must be empty or an http(s) URL" },
);

// Length caps are belt-and-suspenders against a misbehaving or malicious
// paired device writing multi-MB blobs into SQLite. Real API keys / creds
// are orders of magnitude smaller than these limits.
const sharedServiceFields = {
  enabled: z.boolean(),
  name: z.string().max(200),
  localUrl: httpUrlOrEmpty.default(""),
  remoteUrl: httpUrlOrEmpty.default(""),
  useRemote: z.boolean().default(false),
  apiKey: z.string().max(4096).optional(),
  username: z.string().max(256).optional(),
  password: z.string().max(256).optional(),
  wolMac: z.string().max(32).optional(),
  pollMs: z.number().int().positive().max(24 * 60 * 60 * 1000).optional(),
};

/**
 * Legacy single-instance shape (pre-multi-instance app). One entry per
 * service kind; `id` is the ServiceId. Still accepted by PUT /config so a
 * backend upgrade doesn't strand users running an older app build.
 */
export const serviceConfigSchema = z.object({
  id: serviceIdSchema,
  ...sharedServiceFields,
});

export type ServiceConfigPayload = z.infer<typeof serviceConfigSchema>;

/**
 * Multi-instance shape. `id` is the app-side instance UUID (stable across
 * config pushes); `kind` is the service kind. Two Radarrs from one app would
 * arrive as two entries with kind="radarr" and different `id`s.
 */
/**
 * rTorrent's XML-RPC mount (#504); absent means /RPC2. Mirrors isValidRpcPath
 * in the app's lib/url-validation.ts. A malformed value is dropped rather than
 * failing the whole PUT /config, which would silently stop every push.
 */
const rpcPathSchema = z
  .string()
  .max(256)
  .regex(/^\/[A-Za-z0-9\-._~!$&'()*+,;=:@%/]*$/)
  .refine((p) => !p.includes("//"))
  .optional()
  .catch(undefined);

export const serviceInstanceSchema = z.object({
  id: z.string().min(1).max(128),
  kind: serviceIdSchema,
  ...sharedServiceFields,
  rpcPath: rpcPathSchema,
});

export type ServiceInstancePayload = z.infer<typeof serviceInstanceSchema>;

// v21: per-instance overrides keyed by instance UUID. A category absent from
// an instance's record falls through to the global category toggle above.
// Sent as `undefined` by older clients; defaulted to an empty record so the
// dispatcher can always read `settings.perInstance?.[id]` safely.
export const notifCategoryEnum = z.enum([
  "torrentCompleted",
  "sabnzbdCompleted",
  "nzbgetCompleted",
  "radarrDownloaded",
  "sonarrDownloaded",
  // A release sent to the download client (#464): the Radarr/Sonarr "Grab"
  // webhook plus the history poller's "grabbed" records. Off by default.
  "radarrGrabbed",
  "sonarrGrabbed",
  "serviceOffline",
  "overseerrNewRequest",
  // Tracearr webhook events. Surfaced per-instance only (no global toggle),
  // so a Tracearr push only respects these when the webhook URL carries
  // ?instance=<uuid>; otherwise the global defaults below apply.
  "tracearrViolation",
  "tracearrNewDevice",
  "tracearrTrustScore",
  "tracearrServerDown",
  "tracearrServerUp",
  "tracearrStreamStarted",
  "tracearrStreamStopped",
  // Cleanuparr events poller (#486): QueueItemDeleted (a QueueCleaner or
  // MalwareBlocker removal) and DownloadCleaned (a seeding rule cleanup).
  // Surfaced per-instance only, like the Tracearr ones.
  "cleanuparrRemoved",
  "cleanuparrCleaned",
]);

export type NotifCategory = z.infer<typeof notifCategoryEnum>;

const KNOWN_NOTIF_CATEGORIES = new Set<string>(notifCategoryEnum.options);

/**
 * Drop per-instance override keys for categories this backend doesn't know,
 * keeping the rest. A strict key enum made a single unknown category (a newer
 * app's "Always notify" on a category added after this build) fail the whole
 * `PUT /config` with a 400, which silently froze every notification setting:
 * the #230 failure class that dropUnknownKinds below guards for service kinds.
 * Anything that isn't a plain object passes through untouched, so a malformed
 * value (or a non-boolean override) still fails validation.
 */
export function dropUnknownNotifCategories(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [instanceId, overrides] of Object.entries(value)) {
    if (overrides === null || typeof overrides !== "object" || Array.isArray(overrides)) {
      out[instanceId] = overrides;
      continue;
    }
    out[instanceId] = Object.fromEntries(
      Object.entries(overrides).filter(([cat]) => KNOWN_NOTIF_CATEGORIES.has(cat)),
    );
  }
  return out;
}

// Each instance maps to a subset of category booleans (records in Zod are
// inherently partial — omitted keys mean "no override for that category").
export const perInstanceOverridesSchema = z.preprocess(
  dropUnknownNotifCategories,
  z.record(z.string().min(1), z.record(notifCategoryEnum, z.boolean())).optional(),
);

// Apprise (issue #220): a second notification sink alongside Expo push. We use
// the persistent config-key model — the user saves their service URLs in the
// caronc/apprise server's own config UI under a key, and stores only the full
// notify endpoint here (e.g. http://host:8000/notify/dashboarr) plus an optional
// tag filter. Secrets never touch this DB. Persisted as a JSON blob in `kv`
// (key "notification.apprise"), like perInstance, since notification_settings is
// strictly key→boolean.
export const appriseConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    // Same http(s)-or-empty guard as every service URL (httpUrlOrEmpty above):
    // this is the one stored URL the backend itself fetch()es, so a compromised
    // or misconfigured paired device must not be able to point it at another
    // scheme (SSRF guard). Length-capped like sharedServiceFields against a
    // multi-MB blob being JSON-stringified into the `kv` table.
    url: httpUrlOrEmpty.pipe(z.string().max(2048)).default(""),
    tags: z.string().max(256).default(""),
  })
  .optional();

export type AppriseConfig = NonNullable<z.infer<typeof appriseConfigSchema>>;

// Issue #310: per-qBittorrent-instance category mute list for torrentCompleted.
// Keyed by instance UUID; values are exact qBittorrent category names ("" means
// uncategorized, hence no .min(1) on the element). Absent/empty = notify for
// everything. Persisted as a JSON blob in `kv` (key
// "notification.qbtMutedCategories"), like perInstance and apprise.
export const qbtMutedCategoriesSchema = z
  .record(z.string().min(1).max(128), z.array(z.string().max(256)).max(200))
  .optional();

export type QbtMutedCategories = NonNullable<z.infer<typeof qbtMutedCategoriesSchema>>;

export const notificationSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  torrentCompleted: z.boolean().default(true),
  sabnzbdCompleted: z.boolean().default(true),
  nzbgetCompleted: z.boolean().default(true),
  radarrDownloaded: z.boolean().default(true),
  sonarrDownloaded: z.boolean().default(true),
  // Grabs are much chattier than imports (RSS grabs, upgrades, retries), so
  // they are opt-in. Also what an older app that never sends the key gets.
  radarrGrabbed: z.boolean().default(false),
  sonarrGrabbed: z.boolean().default(false),
  serviceOffline: z.boolean().default(true),
  overseerrNewRequest: z.boolean().default(true),
  // Tracearr — defaults mirror Tracearr's own webhook-channel routing.
  tracearrViolation: z.boolean().default(true),
  tracearrNewDevice: z.boolean().default(true),
  tracearrTrustScore: z.boolean().default(false),
  tracearrServerDown: z.boolean().default(true),
  tracearrServerUp: z.boolean().default(true),
  tracearrStreamStarted: z.boolean().default(false),
  tracearrStreamStopped: z.boolean().default(false),
  // Cleanuparr: removals are what users ask for; seeding cleanups are routine
  // housekeeping, so they are opt-in.
  cleanuparrRemoved: z.boolean().default(true),
  cleanuparrCleaned: z.boolean().default(false),
  perInstance: perInstanceOverridesSchema,
  apprise: appriseConfigSchema,
  qbtMutedCategories: qbtMutedCategoriesSchema,
});

export type NotificationSettings = z.infer<typeof notificationSettingsSchema>;

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  enabled: true,
  torrentCompleted: true,
  sabnzbdCompleted: true,
  nzbgetCompleted: true,
  radarrDownloaded: true,
  sonarrDownloaded: true,
  radarrGrabbed: false,
  sonarrGrabbed: false,
  serviceOffline: true,
  overseerrNewRequest: true,
  tracearrViolation: true,
  tracearrNewDevice: true,
  tracearrTrustScore: false,
  tracearrServerDown: true,
  tracearrServerUp: true,
  tracearrStreamStarted: false,
  tracearrStreamStopped: false,
  cleanuparrRemoved: true,
  cleanuparrCleaned: false,
};

const KNOWN_SERVICE_IDS = new Set<string>(SERVICE_IDS);

/**
 * Drop array entries whose service kind this backend doesn't recognize instead
 * of rejecting the whole config payload. The app sends a default entry for EVERY
 * kind it knows about (enabled or not), so when a newer app adds a service this
 * backend version predates, a strict `kind` enum would fail the entire
 * `PUT /config` and silently disable ALL push notifications — not just the
 * unknown service. (That is exactly how rtorrent/lidarr/jellystat bricked
 * notifications before they were added to SERVICE_IDS.) Unknown kinds are
 * harmless to drop: the scheduler has no poller for them anyway. The kind lives
 * in `id` for the legacy `services` shape and in `kind` for `instances`.
 */
function dropUnknownKinds(keyField: "id" | "kind") {
  return (value: unknown): unknown => {
    if (!Array.isArray(value)) return value;
    return value.filter((entry) => {
      if (entry === null || typeof entry !== "object") return false;
      const kind = (entry as Record<string, unknown>)[keyField];
      return typeof kind === "string" && KNOWN_SERVICE_IDS.has(kind);
    });
  };
}

/**
 * Either shape is accepted: the new app sends `instances`, older builds send
 * `services`. The route handler normalizes both to ServiceInstancePayload[]
 * before persisting (see routes/config.ts). Unknown service kinds are filtered
 * out first (see dropUnknownKinds) so a newer app never 400s the whole config.
 */
export const configPayloadSchema = z
  .object({
    services: z.preprocess(dropUnknownKinds("id"), z.array(serviceConfigSchema).optional()),
    instances: z.preprocess(dropUnknownKinds("kind"), z.array(serviceInstanceSchema).optional()),
    notifications: notificationSettingsSchema,
  })
  .refine((p) => p.services !== undefined || p.instances !== undefined, {
    message: "must include either `services` or `instances`",
  });

export type ConfigPayload = z.infer<typeof configPayloadSchema>;

/**
 * The app's passphrase-encrypted export envelope (lib/config-crypto.ts in the
 * app). Validated structurally only: the backend never decrypts it. Bounds
 * mirror the app's own limits (iterations 10k..10M) plus a ciphertext cap
 * that matches the per-route bodyLimit on PUT /config/backup.
 */
export const MAX_BACKUP_CIPHERTEXT_CHARS = 4 * 1024 * 1024;

export const encryptedEnvelopeSchema = z
  .object({
    format: z.literal("dashboarr-encrypted-v1"),
    kdf: z
      .object({
        name: z.literal("pbkdf2-sha256"),
        iterations: z.number().int().min(10_000).max(10_000_000),
        salt: z.string().regex(/^[0-9a-f]{32}$/),
      })
      .strict(),
    cipher: z
      .object({
        name: z.literal("aes-256-gcm"),
        nonce: z.string().regex(/^[0-9a-f]{24}$/),
        ciphertext: z
          .string()
          .min(32)
          .max(MAX_BACKUP_CIPHERTEXT_CHARS)
          .regex(/^(?:[0-9a-f]{2})+$/),
      })
      .strict(),
  })
  .strict();

export type EncryptedEnvelope = z.infer<typeof encryptedEnvelopeSchema>;

export const configBackupPutSchema = z
  .object({
    envelope: encryptedEnvelopeSchema,
    configVersion: z.number().int().min(1).max(100_000),
    exportedAt: z.number().int().positive(),
    appVersion: z.string().max(64).optional(),
  })
  .strict();

export type ConfigBackupPutRequest = z.infer<typeof configBackupPutSchema>;

/** A phone's slot (its device UUID) or the web editor's reserved slot. */
export const backupSlotIdSchema = z.union([z.literal(WEB_SLOT_ID), z.string().uuid()]);

/**
 * The web editor's write. `expectedRevision` is the slot revision the editor
 * loaded (null = the slot must not exist yet); the write is refused with 409
 * when the stored revision differs, so two tabs cannot silently overwrite
 * each other. `appVersion` is fixed server-side to "web".
 */
export const uiBackupPutSchema = configBackupPutSchema
  .omit({ appVersion: true })
  .extend({ expectedRevision: z.number().int().min(0).nullable() })
  .strict();

export type UiBackupPutRequest = z.infer<typeof uiBackupPutSchema>;

export const pairClaimSchema = z.object({
  token: z.string().min(1),
  expoPushToken: z.string().min(1),
  platform: z.enum(["ios", "android"]),
  appVersion: z.string().optional(),
});

export type PairClaimRequest = z.infer<typeof pairClaimSchema>;

export const deviceRegisterSchema = z.object({
  expoPushToken: z.string().min(1),
  platform: z.enum(["ios", "android"]),
  appVersion: z.string().optional(),
});

export const SERVICE_API_BASE: Record<ServiceId, string> = {
  qbittorrent: "/api/v2",
  // The conventional mount; an instance's rpcPath replaces it (#504).
  rtorrent: "/RPC2",
  transmission: "/transmission/rpc",
  // Deluge's Web UI is JSON-RPC over a single POST /json endpoint.
  deluge: "/json",
  sabnzbd: "/api",
  nzbget: "/jsonrpc",
  radarr: "/api/v3",
  sonarr: "/api/v3",
  lidarr: "/api/v1",
  // Bindery is the Go successor to Readarr, not an *arr fork — /api/v1 is its
  // own native API and there is no v3.
  bindery: "/api/v1",
  overseerr: "/api/v1",
  tautulli: "/api/v2",
  tracearr: "/api/v1/public",
  jellystat: "",
  prowlarr: "/api/v1",
  jackett: "/api/v2.0",
  nzbhydra2: "",
  plex: "",
  jellyfin: "",
  emby: "",
  // Navidrome serves three roots (/rest Subsonic, /api native, /auth/login), so
  // there is no single base to prefix — paths self-prefix, and the ping below
  // is root-relative. Mirrors lib/constants.ts.
  navidrome: "",
  glances: "/api/4",
  bazarr: "/api",
  // unRAID's official API is GraphQL-only at the webgui root (POST /graphql).
  unraid: "",
  autobrr: "/api",
  // Cleanuparr's anonymous /health is root-mounted; API paths self-prefix /api.
  cleanuparr: "",
  // Pi-hole v6's REST API, served by FTL itself.
  pihole: "/api",
  tdarr: "/api/v2",
  maintainerr: "",
  profilarr: "/api/v1",
  // AdGuard Home's API is root-mounted under /control on the same process as
  // its web UI (never /admin — that's Pi-hole's mount).
  adguard: "/control",
  beszel: "/api",
};

export const SERVICE_PING_PATH: Record<ServiceId, string> = {
  qbittorrent: "/app/version",
  // rTorrent is XML-RPC over its mount (/RPC2 or the instance's rpcPath,
  // #504); there is no GET ping path, pingService POSTs system.listMethods
  // to the mount itself, like the app.
  rtorrent: "",
  // Transmission is JSON-RPC over /transmission/rpc; the ping POSTs session-get
  // (see pingService), so there is no GET ping path.
  transmission: "",
  // Deluge is JSON-RPC over /json and has no GET ping path; the ping POSTs
  // auth.check_session (see pingService).
  deluge: "",
  // SAB has no path-based ping endpoint — pingService synthesises ?mode=version.
  sabnzbd: "",
  // NZBGet uses JSON-RPC POST to /jsonrpc; ping logic POSTs the version method.
  nzbget: "",
  radarr: "/system/status",
  sonarr: "/system/status",
  // Lidarr is an *arr sibling on the v1 API; same status ping as Radarr/Sonarr.
  lidarr: "/system/status",
  // Bindery's /health is on its unauthenticated allowlist and answers 200
  // without a key, so it would report a wrong API key as healthy.
  // /system/status is the cheapest endpoint that actually validates it.
  bindery: "/system/status",
  overseerr: "/status",
  tautulli: "/home",
  // Tracearr's /health is Bearer-authed, so it doubles as a reachability +
  // auth probe (mirrors the app's runConnectionProbe).
  tracearr: "/health",
  // JellyStat's REST API is root-mounted; a cheap authenticated GET doubles as
  // the reachability probe (mirrors the app). No backend poller uses this today.
  jellystat: "/stats/getLibraryOverview",
  prowlarr: "/system/status",
  // Jackett's apikey is a QUERY PARAM; pingService adds ?t=indexers&apikey=…
  // to this Torznab meta endpoint — the only cheap apikey-validated GET
  // Jackett has (its admin REST API wants the admin-password cookie).
  jackett: "/indexers/all/results/torznab/api",
  // Anonymous liveness probe (permitAll in NZBHydra2's SecurityConfig).
  // It can't validate the key, which is fine — offline/online is all the
  // health poller asks. apiBasePath is empty so this is root-relative.
  nzbhydra2: "/actuator/health/ping",
  plex: "/identity",
  jellyfin: "/System/Info/Public",
  emby: "/System/Info/Public",
  // The one Subsonic route registered outside Navidrome's auth group, so it
  // answers without credentials. It can't validate them, which is fine — the
  // health poller only asks offline/online.
  navidrome: "/rest/getOpenSubsonicExtensions",
  glances: "/cpu",
  bazarr: "/system/status",
  // unRAID's /graphql rejects GET — pingService POSTs a minimal GraphQL query
  // to this path (mirrors the nzbget/transmission POST pings).
  unraid: "/graphql",
  // Autobrr's liveness probe is anonymous (auth for real calls is the
  // X-API-Token header — see applyAuth in services/http.ts).
  autobrr: "/healthz/liveness",
  // Cleanuparr's /health is anonymous and root-mounted (api base is "").
  cleanuparr: "/health",
  // Pi-hole's /api/info/login is registered auth-not-required in FTL, which is
  // exactly what a reachability poll wants — and why the backend needs none of
  // the app's session handling. It cannot validate the password, but the
  // backend never needs to: it only asks whether the host is up.
  pihole: "/info/login",
  tdarr: "/status",
  maintainerr: "/api/health/live",
  profilarr: "/health",
  // /control/status sits behind AGH's global auth like every other route (no
  // dedicated anonymous ping the way Pi-hole has), so this answers 401/403
  // when the instance has users configured. That is still <500 — fine for
  // pingService's reachability-only check, which never validates credentials.
  adguard: "/status",
  // PocketBase's own anonymous health route — reachable with or without
  // credentials, so this can't validate them either. That's fine for
  // pingService's reachability-only check: there is no dedicated Beszel
  // poller (the app already validates credentials on every poll, mirroring
  // Pi-hole/AdGuard), so this ping is the only backend-side signal.
  beszel: "/health",
};

// Notification category labels sent to the device as `data.type`
export type NotificationCategory =
  | "torrentCompleted"
  | "sabnzbdCompleted"
  | "nzbgetCompleted"
  | "radarrDownloaded"
  | "sonarrDownloaded"
  | "radarrGrabbed"
  | "sonarrGrabbed"
  | "serviceOffline"
  | "overseerrNewRequest"
  | "tracearrViolation"
  | "tracearrNewDevice"
  | "tracearrTrustScore"
  | "tracearrServerDown"
  | "tracearrServerUp"
  | "tracearrStreamStarted"
  | "tracearrStreamStopped"
  | "cleanuparrRemoved"
  | "cleanuparrCleaned";

export interface PushEvent {
  category: NotificationCategory;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  /** Used for dedupe — if set, backend won't send duplicate pushes for the same key. */
  dedupeKey?: string;
  /**
   * For a dedupeKey whose event can legitimately recur (the same release
   * grabbed again later): when this occurrence happened (ms) and how close
   * another occurrence must be to count as the same one. Without it the key
   * is claimed for good.
   */
  dedupeOccurrence?: { at: number; windowMs: number };
  /**
   * Other keys the same event is known by, claimed together with dedupeKey:
   * if any of them was claimed already, the event was pushed already. Not
   * combined with dedupeOccurrence.
   */
  dedupeAliases?: string[];
  /**
   * Keys an older backend claimed the same event under. Only read: one
   * claimed within the last hour means the event was pushed already.
   */
  dedupeLegacyKeys?: string[];
  /**
   * Ignore the per-category notification toggle. Used by the "send test push"
   * button so the test works even when the chosen category is disabled.
   * The global `notifications.enabled` master flag is still respected.
   */
  bypassCategory?: boolean;
}
