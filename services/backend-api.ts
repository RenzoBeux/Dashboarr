import { useBackendStore } from "@/store/backend-store";
import { useConfigStore } from "@/store/config-store";
import { SERVICE_IDS } from "@/lib/constants";
import { seerrAuthMode, seerrUsesSession } from "@/lib/seerr-auth";
import { isPrivateHost } from "@/lib/url-validation";
import { describeBackendTransportError } from "@/lib/backend-error";
import {
  LEGACY_BACKEND_NOTIF_CATEGORIES,
  restrictPerInstanceCategories,
} from "@/lib/notification-categories";
import type { EncryptedEnvelope } from "@/lib/config-crypto";
import type { NotificationSettings } from "@/lib/config-types";

const DEFAULT_TIMEOUT = 10000;

interface RequestOptions extends Omit<RequestInit, "signal"> {
  timeout?: number;
  baseUrl?: string;
  sharedSecret?: string | null;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const state = useBackendStore.getState();
  const baseUrl = options.baseUrl ?? state.url;
  const sharedSecret = options.sharedSecret !== undefined ? options.sharedSecret : state.sharedSecret;

  if (!baseUrl) throw new Error("Backend not paired");

  const headers = new Headers(options.headers);
  if (sharedSecret) headers.set("Authorization", `Bearer ${sharedSecret}`);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeout ?? DEFAULT_TIMEOUT);

  const url = `${baseUrl.replace(/\/$/, "")}${path}`;

  try {
    let res: Response;
    try {
      res = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
      });
    } catch (err) {
      // Connection-level failure (TLS / DNS / refused / timeout) — no HTTP
      // response exists. Translate it into something actionable; anything
      // carrying a `.status` is passed straight through, which is what keeps
      // `pairClaim`'s scheme fall-through correct.
      throw describeBackendTransportError(err, url);
    }
    if (!res.ok) {
      // Tag the status so callers can tell a real HTTP response (the endpoint
      // answered) apart from a connection-level failure (fetch rejects with no
      // `.status`). `pairClaim` relies on this to decide whether to retry a
      // different scheme. Existing catch sites only read `.message`, so this is
      // backwards-compatible.
      const err = new Error(`Backend ${path} HTTP ${res.status}`) as Error & {
        status?: number;
      };
      err.status = res.status;
      throw err;
    }
    const ct = res.headers.get("content-type");
    if (ct?.includes("application/json")) {
      return (await res.json()) as T;
    }
    return undefined as unknown as T;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Backend `/health` has two projections (backend v1.4.0+): anonymous callers
 * get liveness only (`ok`, `name`), a valid bearer gets everything. Every field
 * beyond `ok`/`name` is therefore optional — the app always sends a bearer, so
 * it sees the full body, but typing them as required would be a lie the moment
 * anything calls this unauthenticated.
 */
export interface BackendHealth {
  ok: boolean;
  name: string;
  version?: string;
  expoAuth?: string;
  // Multi-instance backends: `id` is the per-instance UUID, `kind` is the
  // service kind, `name` is the user-facing label. Older backends omit
  // `kind`/`name` and put the kind in `id`. `useBackendHealth` only reads
  // `ok` today, but the richer fields are available for any future UI that
  // wants to surface backend-side per-instance polling status.
  pollers?: {
    id: string;
    kind?: string;
    name?: string;
    intervalMs: number;
    lastRunAt: number | null;
    lastError: string | null;
  }[];
  uptimeMs?: number;
}

export function getBackendHealth(): Promise<BackendHealth> {
  // /health is bearer-protected; `request` picks up the stored secret by
  // default, so no explicit auth override is needed here.
  return request<BackendHealth>("/health");
}

interface PairClaimResult {
  deviceId: string;
  sharedSecret: string;
  /**
   * The base URL that actually answered. May differ from the one passed in:
   * for a public host typed as http:// we try https:// first (see
   * `pairingBaseCandidates`). The caller must persist this so later calls use
   * the same origin and don't hit the redirect that breaks pairing (#218).
   */
  baseUrl: string;
}

/**
 * Candidate base URLs to try when claiming, most-correct first.
 *
 * A backend behind Cloudflare/a reverse proxy is usually HTTPS-only. If the
 * user types a bare hostname, `normalizeServiceUrl` defaults it to http://, and
 * the edge answers our POST with a 301/302 to https://. React Native's fetch
 * follows that redirect by downgrading POST→GET and dropping the body (per the
 * WHATWG Fetch spec; only 307/308 preserve the method), so the backend receives
 * `GET /pair/claim` and 404s (#218). 301/302 leave GET/HEAD untouched, so
 * `res.url`/`res.redirected` are unreliable for detecting this in RN — instead
 * we avoid the redirect entirely by trying https:// first for PUBLIC http hosts.
 * Private/LAN hosts (192.168.x, 10.x, *.local, localhost) legitimately run plain
 * http with no TLS, so they are never upgraded.
 */
function pairingBaseCandidates(normalizedUrl: string): string[] {
  try {
    const u = new URL(normalizedUrl);
    if (u.protocol === "http:" && !isPrivateHost(u.hostname)) {
      return [normalizedUrl.replace(/^http:\/\//i, "https://"), normalizedUrl];
    }
  } catch {
    // unparseable — fall through to the single-candidate path
  }
  return [normalizedUrl];
}

export async function pairClaim(
  baseUrl: string,
  token: string,
  expoPushToken: string,
  platform: "ios" | "android",
  appVersion?: string,
): Promise<PairClaimResult> {
  const candidates = pairingBaseCandidates(baseUrl.replace(/\/$/, ""));
  const body = JSON.stringify({ token, expoPushToken, platform, appVersion });
  let lastErr: unknown;
  for (const candidate of candidates) {
    try {
      const data = await request<Omit<PairClaimResult, "baseUrl">>("/pair/claim", {
        baseUrl: candidate,
        sharedSecret: null,
        method: "POST",
        body,
      });
      return { ...data, baseUrl: candidate };
    } catch (err) {
      // A numeric `.status` means the endpoint answered (e.g. 401 invalid token,
      // 400 bad payload) — a real result, not a wrong-scheme guess — so surface
      // it. Only fall through to the next candidate on a connection-level
      // failure (TLS/DNS/refused/timeout), where https simply wasn't reachable.
      if (typeof (err as { status?: number } | null)?.status === "number") throw err;
      lastErr = err;
    }
  }
  throw lastErr;
}

export function registerDevice(expoPushToken: string, platform: "ios" | "android"): Promise<void> {
  return request<void>("/device/register", {
    method: "POST",
    body: JSON.stringify({ expoPushToken, platform }),
  });
}

export function unregisterDevice(): Promise<void> {
  return request<void>("/device/unregister", { method: "POST" });
}

export function testPush(): Promise<void> {
  return request<void>("/notifications/test", { method: "POST" });
}

/**
 * Fire an Apprise-only test from the backend. Unlike testPush this hits a
 * dedicated endpoint that returns the real success/failure, so the caller can
 * surface why it failed (unreachable server, unknown key, bad tag).
 */
export function testApprise(): Promise<void> {
  return request<void>("/notifications/apprise/test", { method: "POST" });
}

// --- Config backup slots (Refs #385, backend 1.6+) ---

export interface BackupMeta {
  deviceId: string;
  platform: string;
  appVersion: string | null;
  /** The device row still exists on the backend (false after unpair / rotate). */
  paired: boolean;
  sizeBytes: number;
  configVersion: number;
  exportedAt: number;
  updatedAt: number;
  /** Monotonic per-slot counter, bumped on every write (backend 1.7+; 0 on older rows). */
  revision: number;
  lastSeenAt: number | null;
  /** This slot belongs to the calling device. */
  mine: boolean;
}

/** The backend's reserved slot written by its web editor (Refs #385). */
export const WEB_SLOT_ID = "web";

export interface BackupPutBody {
  envelope: EncryptedEnvelope;
  configVersion: number;
  exportedAt: number;
  appVersion: string;
}

const BACKUP_TIMEOUT = 30000;

export function putConfigBackup(
  body: BackupPutBody,
): Promise<{ ok: true; updatedAt: number; sizeBytes: number }> {
  return request("/config/backup", {
    method: "PUT",
    body: JSON.stringify(body),
    timeout: BACKUP_TIMEOUT,
  });
}

export function listConfigBackups(): Promise<{ backups: BackupMeta[] }> {
  return request("/config/backups");
}

export function getConfigBackup(deviceId: string): Promise<BackupMeta & { envelope: EncryptedEnvelope }> {
  return request(`/config/backups/${encodeURIComponent(deviceId)}`, { timeout: BACKUP_TIMEOUT });
}

export function deleteConfigBackup(deviceId: string): Promise<void> {
  return request(`/config/backups/${encodeURIComponent(deviceId)}`, { method: "DELETE" });
}

/**
 * Build a config payload from the app stores and push it to the backend.
 * Called on pairing and debounced after any config/notification change.
 *
 * Sends the multi-instance shape (`instances: [{ id, kind, ... }]`). The
 * backend accepts both the new shape and the pre-multi-instance `services`
 * shape — see backend/dashboarr-backend/src/routes/config.ts — so a backend
 * that hasn't been upgraded yet won't reject this payload, it'll just
 * normalize legacy single-instance entries internally.
 *
 * Skipped in demo mode: the store then holds one fake instance per kind
 * (`http://demo.local`, no secrets), and PUT /config replaces the backend's
 * whole instance list, so a push would swap the user's real services out of
 * every poller. disableDemoMode re-hydrates the real config, and that store
 * change makes ConfigSyncBridge push it again.
 */
export async function pushConfigSnapshot(): Promise<void> {
  const configState = useConfigStore.getState();
  if (configState.demoMode) return;

  const instances = SERVICE_IDS.flatMap((kind) => {
    // TrueNAS accounts stay on-device. The backend has no WSS poller.
    if (kind === "truenas") return [];
    const list = configState.serviceInstances[kind] ?? [];
    return list.map((inst) => {
      // Pi-hole's password is not a read-only stats key: it grants
      // PUT /api/config/*, i.e. rewriting the DNS of the whole household. There
      // is no Pi-hole poller on the backend, so sending it would copy that
      // credential into a second host's SQLite for nothing. Send the instance so
      // the backend's offline poller still watches it, but never the secret.
      //
      // A Seerr signed in as a user (#332) is the same story: its secret is a
      // person's Plex token or media-server password, and the backend has no
      // session client to use it with. The backend skips its pending-request
      // poller for a Seerr instance without an API key; webhooks need none.
      //
      // Beszel is Pi-hole's case exactly: the credential is a PocketBase
      // superuser email/password, i.e. full admin over the hub, and the
      // backend has no Beszel poller at all — its only Beszel call is the
      // anonymous /api/health ping, so applyAuth deliberately sends nothing.
      const shareSecrets =
        kind !== "pihole" &&
        kind !== "beszel" &&
        !(kind === "overseerr" && seerrUsesSession(seerrAuthMode(inst)));
      const secrets = configState.instanceSecrets[inst.id] ?? {
        apiKey: "",
        username: "",
        password: "",
      };
      return {
        id: inst.id,
        kind,
        enabled: inst.enabled,
        name: inst.name,
        localUrl: inst.localUrl,
        remoteUrl: inst.remoteUrl,
        useRemote: inst.useRemote,
        apiKey: shareSecrets ? secrets.apiKey || undefined : undefined,
        username: shareSecrets ? secrets.username || undefined : undefined,
        password: shareSecrets ? secrets.password || undefined : undefined,
        // rTorrent's XML-RPC mount (#504), so the backend's offline poller
        // probes the same endpoint the app does. Absent means /RPC2.
        rpcPath: kind === "rtorrent" ? inst.rpcPath : undefined,
      };
    });
  });

  const {
    enabled,
    torrentCompleted,
    sabnzbdCompleted,
    nzbgetCompleted,
    radarrDownloaded,
    sonarrDownloaded,
    radarrGrabbed,
    sonarrGrabbed,
    serviceOffline,
    overseerrNewRequest,
    cleanuparrRemoved,
    cleanuparrCleaned,
    perInstance,
    apprise,
    qbtMutedCategories,
  } = configState.notificationSettings;

  const send = (overrides: NotificationSettings["perInstance"]) =>
    request<void>("/config", {
      method: "PUT",
      body: JSON.stringify({
        instances,
        notifications: {
          enabled,
          torrentCompleted,
          sabnzbdCompleted,
          nzbgetCompleted,
          radarrDownloaded,
          sonarrDownloaded,
          // v61 (#464). Older backends strip unknown top-level keys (zod v3).
          radarrGrabbed,
          sonarrGrabbed,
          serviceOffline,
          overseerrNewRequest,
          // v62 (#486): the defaults the per-instance Cleanuparr toggles
          // inherit. Older backends strip unknown top-level keys (zod v3).
          cleanuparrRemoved,
          cleanuparrCleaned,
          // v21: per-instance overrides. Sent as `undefined` when no overrides
          // exist so the backend treats it the same as a pre-v21 client.
          perInstance: overrides,
          // v34: Apprise sink config. Sent as `undefined` when unset so older
          // backends ignore it.
          apprise,
          // v42: per-qbt-instance muted categories (#310). Sent as `undefined`
          // when unset; older backends strip the unknown key (zod v3).
          qbtMutedCategories,
        },
      }),
    });

  // Backends up to v1.9.0 validate perInstance keys with a strict enum, so one
  // override for a category they predate (e.g. "Always notify" on Movie
  // grabbed) 400s the whole payload and the backend silently keeps its last
  // good config. Retry such a 400 once without those overrides so everything
  // else still lands; newer backends drop unknown categories themselves.
  const legacyPerInstance = restrictPerInstanceCategories(
    perInstance,
    LEGACY_BACKEND_NOTIF_CATEGORIES,
  );
  try {
    await send(perInstance);
  } catch (err) {
    const status = (err as { status?: number } | null)?.status;
    if (status !== 400 || overrideCount(legacyPerInstance) === overrideCount(perInstance)) {
      throw err;
    }
    await send(legacyPerInstance);
  }
}

function overrideCount(perInstance: NotificationSettings["perInstance"]): number {
  return Object.values(perInstance ?? {}).reduce(
    (n, overrides) => n + Object.keys(overrides ?? {}).length,
    0,
  );
}
