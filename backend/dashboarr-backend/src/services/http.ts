import type { StoredServiceConfig } from "../db/repos/config.js";
import { getEnv } from "../env.js";
import { activeUrlSide } from "./active-url.js";
import { SERVICE_API_BASE, SERVICE_PING_PATH } from "../types.js";
import type { ServiceId } from "../types.js";

const DEFAULT_TIMEOUT = 15000;
const PING_TIMEOUT = 5000;

// Mirrors the app's rTorrent probe (lib/http-client.ts pingService).
const RTORRENT_PING_BODY =
  '<?xml version="1.0"?><methodCall><methodName>system.listMethods</methodName><params></params></methodCall>';

export interface FetchOptions extends RequestInit {
  timeoutMs?: number;
  params?: Record<string, string | number | boolean>;
}

export class ServiceHttpError extends Error {
  constructor(
    public readonly serviceId: ServiceId,
    public readonly status: number,
    public readonly url: string,
  ) {
    super(`${serviceId} HTTP ${status} — ${url}`);
    this.name = "ServiceHttpError";
  }
}

/**
 * The API base for one instance: the kind's SERVICE_API_BASE, except rTorrent,
 * whose XML-RPC mount is per-instance (#504, mirrors the app's apiBasePathFor).
 * "/" means XML-RPC at the root of the base URL.
 */
export function apiBaseFor(config: Pick<StoredServiceConfig, "id" | "rpcPath">): string {
  if (config.id === "rtorrent" && config.rpcPath) {
    return config.rpcPath === "/" ? "" : config.rpcPath;
  }
  return SERVICE_API_BASE[config.id];
}

export function activeBaseUrl(config: StoredServiceConfig): string {
  // The app pushes its own `useRemote` based on the phone's WiFi state, but the
  // backend is a separate network citizen — usually on the LAN next to the
  // services — so we ignore the app flag and route via BACKEND_USE_REMOTE.
  // Fall back to the other URL when the preferred one is empty, so a user who
  // only filled in one of the two doesn't end up with every service stuck
  // unreachable from the backend.
  const side = activeUrlSide(config.localUrl, config.remoteUrl, getEnv().BACKEND_USE_REMOTE);
  if (side === null) return "";
  return side === "local" ? config.localUrl : config.remoteUrl;
}

// `new URL("/api/v3", base)` discards base.pathname per spec, which breaks
// reverse-proxy bases like http://host/radarr. Concatenate explicitly so the
// proxy prefix survives, then parse to attach searchParams.
export function buildUrl(
  baseUrl: string,
  apiBase: string,
  path: string,
  params?: Record<string, string | number | boolean>,
): string {
  const trimmedBase = baseUrl.replace(/\/+$/, "");
  const url = new URL(`${trimmedBase}${apiBase}${path}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

const glancesApiPaths = new Map<string, string>();

function isMissingGlancesRoute(response: Response): boolean {
  return response.status === 404 ||
    (response.ok && response.headers.get("content-type")?.includes("text/html") === true);
}

async function fetchGlances(
  baseUrl: string,
  path: string,
  init: RequestInit,
  params?: FetchOptions["params"],
): Promise<{ url: string; response: Response }> {
  const cacheKey = baseUrl.replace(/\/+$/, "");
  const knownPath = glancesApiPaths.get(cacheKey);
  const apiPath = knownPath ?? SERVICE_API_BASE.glances;
  let url = buildUrl(baseUrl, apiPath, path, params);
  let response = await fetch(url, init);

  // Rediscover the API through the CPU endpoint after a server upgrade.
  if (isMissingGlancesRoute(response) && (!knownPath || path === SERVICE_PING_PATH.glances)) {
    const alternatePath = apiPath === "/api/5" ? SERVICE_API_BASE.glances : "/api/5";
    const alternateUrl = buildUrl(baseUrl, alternatePath, path, params);
    const alternate = await fetch(alternateUrl, init);
    if (!isMissingGlancesRoute(alternate)) {
      url = alternateUrl;
      response = alternate;
      if (response.ok) glancesApiPaths.set(cacheKey, alternatePath);
    }
  } else if (response.ok && !isMissingGlancesRoute(response)) {
    glancesApiPaths.set(cacheKey, apiPath);
  }
  return { url, response };
}

/**
 * Injects credentials, returning any query params the caller must merge in.
 * Only Jellyfin uses the return value: see lib/media-server-config.ts in the app.
 */
function applyAuth(
  headers: Headers,
  config: StoredServiceConfig,
): Record<string, string> | undefined {
  const { id } = config;
  if (id === "qbittorrent") {
    // The key authenticates each request. Legacy login with a session cookie
    // stays in qbittorrent.ts.
    const apiKey = config.apiKey?.trim();
    if (apiKey) headers.set("Authorization", `Bearer ${apiKey}`);
    return;
  }
  if (id === "sabnzbd" || id === "jackett") {
    // apikey is injected as a query param in serviceFetch/pingService — no
    // header needed
    return;
  }
  if (id === "glances") {
    if (config.username && config.password) {
      const encoded = Buffer.from(`${config.username}:${config.password}`).toString("base64");
      headers.set("Authorization", `Basic ${encoded}`);
    }
    return;
  }
  if (id === "maintainerr") {
    // Maintainerr's own API is unauthenticated; credentials are optional Basic
    // for a reverse proxy in front of it. Send on EITHER field so a
    // token-in-password proxy setup authenticates too, matching the app's
    // http-client. Without this the poller falls through to the X-Api-Key
    // default (a no-op for a userPass service), so behind an nginx auth_basic
    // proxy the ping gets a 401 — which reads as online (status < 500) and the
    // offline push never fires even though the app's own dot goes red.
    if (config.username || config.password) {
      const encoded = Buffer.from(`${config.username ?? ""}:${config.password ?? ""}`).toString("base64");
      headers.set("Authorization", `Basic ${encoded}`);
    }
    return;
  }
  if (id === "nzbget") {
    if (config.username && config.password) {
      const encoded = Buffer.from(`${config.username}:${config.password}`).toString("base64");
      headers.set("Authorization", `Basic ${encoded}`);
    }
    headers.set("Content-Type", "application/json");
    return;
  }
  if (id === "transmission") {
    // Optional HTTP Basic auth in front of the JSON-RPC mount. The session-id
    // CSRF token is handled by services/transmission.ts, not here.
    if (config.username || config.password) {
      const encoded = Buffer.from(`${config.username ?? ""}:${config.password ?? ""}`).toString("base64");
      headers.set("Authorization", `Basic ${encoded}`);
    }
    headers.set("Content-Type", "application/json");
    return;
  }
  if (id === "deluge") {
    // Deluge authenticates with a JSON-RPC auth.login call carrying the Web UI
    // password, exchanged for a _session_id cookie — handled by
    // services/deluge.ts, not here. All this layer owes it is the content type,
    // which Deluge <= 2.0.5 string-compares (no charset suffix allowed).
    headers.set("Content-Type", "application/json");
    return;
  }
  if (id === "plex") {
    if (config.apiKey) {
      headers.set("X-Plex-Token", config.apiKey);
      headers.set("Accept", "application/json");
    }
    return;
  }
  if (id === "jellyfin" || id === "emby") {
    // Jellyfin gates the Emby-era X-Emby-Token header behind the server's
    // EnableLegacyAuthorization flag (off by default from 12.0), so it gets the
    // Authorization: MediaBrowser shape that every release reads, or the ApiKey
    // query param when something else already owns that header. Emby never
    // deprecated the header. Mirrors the app's lib/media-server-config.ts.
    if (config.apiKey) {
      headers.set("X-Emby-Token", config.apiKey);
      if (id !== "jellyfin") return undefined;
      if (headers.has("Authorization")) return { ApiKey: config.apiKey };
      headers.set("Authorization", `MediaBrowser Token="${config.apiKey}"`);
    }
    return;
  }
  if (id === "tracearr") {
    // Tracearr's public API uses a Bearer token (Authorization: Bearer
    // trr_pub_<token>), mirroring the app's http-client.
    if (config.apiKey) {
      headers.set("Authorization", `Bearer ${config.apiKey}`);
    }
    return;
  }
  if (id === "autobrr") {
    // Autobrr authenticates with X-API-Token, mirroring the app's http-client.
    // (The health poller's liveness ping is anonymous, but keep the wire shape
    // consistent for any future authenticated call.)
    if (config.apiKey) {
      headers.set("X-API-Token", config.apiKey);
    }
    return;
  }
  if (id === "pihole") {
    // Pi-hole's credential is a session (POST /api/auth -> X-FTL-SID), and FTL
    // implements no API key at all. The backend only ever pings
    // /api/info/login, which is anonymous, so there is nothing to send — and it
    // must NOT fall through to the X-Api-Key default below, which Pi-hole has
    // no concept of.
    return;
  }
  if (id === "adguard") {
    // AdGuard Home's credential is a username+password session (POST
    // /control/login -> agh_session cookie), handled the same way Deluge's and
    // qBittorrent's cookie sessions are: nowhere near this stateless header
    // injector. The backend only ever pings /control/status for reachability
    // (tolerating the 401/403 a configured instance answers with), never a
    // real authenticated call, so there is nothing to send here — and it must
    // NOT fall through to the X-Api-Key default below, which AGH has no
    // concept of.
    return;
  }
  if (id === "beszel") {
    // Beszel's credential is a PocketBase login (POST
    // /api/collections/{_superusers|users}/auth-with-password -> a bearer
    // token), not a static header, and the backend never performs that login:
    // the app already validates it on every poll, so duplicating the check
    // here would just be a second copy of the admin password sitting in the
    // backend's SQLite for no new signal (mirrors Pi-hole/AdGuard, which
    // deliberately don't share credentials with the backend either). The
    // backend only ever pings /api/health for reachability (PocketBase's own
    // anonymous health route, see SERVICE_PING_PATH), so there is nothing to
    // send here — and it must NOT fall through to the X-Api-Key default
    // below, which Beszel has no concept of.
    return;
  }
  if (config.apiKey) {
    headers.set("X-Api-Key", config.apiKey);
  }
}

export async function serviceFetch<T>(
  config: StoredServiceConfig,
  path: string,
  options: FetchOptions = {},
): Promise<T> {
  const baseUrl = activeBaseUrl(config);
  if (!baseUrl) throw new Error(`No URL configured for ${config.id}`);
  const apiBase = apiBaseFor(config);

  // SABnzbd and Jackett auth live in the query string, not headers.
  const finalParams =
    config.id === "sabnzbd"
      ? { ...(options.params ?? {}), apikey: config.apiKey ?? "", output: "json" }
      : config.id === "jackett"
        ? { ...(options.params ?? {}), apikey: config.apiKey ?? "" }
        : options.params;

  const headers = new Headers(options.headers);
  const authParams = applyAuth(headers, config);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }

  const requestParams = { ...(finalParams ?? {}), ...(authParams ?? {}) };
  const requestUrl = buildUrl(baseUrl, apiBase, path, requestParams);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT);

  try {
    const init = {
      method: options.method ?? "GET",
      headers,
      body: options.body,
      signal: controller.signal,
    };
    const { url, response: res } = config.id === "glances"
      ? await fetchGlances(baseUrl, path, init, requestParams)
      : { url: requestUrl, response: await fetch(requestUrl, init) };
    if (!res.ok) {
      throw new ServiceHttpError(config.id, res.status, url);
    }
    if (config.id === "glances" && isMissingGlancesRoute(res)) {
      throw new Error("Glances returned an HTML page instead of API data");
    }
    const ct = res.headers.get("content-type");
    if (ct?.includes("application/json")) {
      return (await res.json()) as T;
    }
    return (await res.text()) as unknown as T;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Lightweight reachability check — any <500 response means the service is alive.
 */
export async function pingService(config: StoredServiceConfig): Promise<boolean> {
  const baseUrl = activeBaseUrl(config);
  if (!baseUrl) return false;

  const apiBase = apiBaseFor(config);
  // SAB exposes its version through ?mode=version on the same /api endpoint.
  // Jackett's Torznab t=indexers listing is its cheapest apikey-validated GET
  // (apikey in the query string, mirroring the app's pingService).
  const pingParams: Record<string, string> | undefined =
    config.id === "sabnzbd"
      ? { mode: "version", apikey: config.apiKey ?? "", output: "json" }
      : config.id === "jackett"
        ? { t: "indexers", configured: "true", apikey: config.apiKey ?? "" }
        : undefined;
  const headers = new Headers();
  const authParams = applyAuth(headers, config);
  const url = buildUrl(baseUrl, apiBase, SERVICE_PING_PATH[config.id], {
    ...(pingParams ?? {}),
    ...(authParams ?? {}),
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PING_TIMEOUT);
  try {
    // NZBGet, Transmission, Deluge, unRAID and rTorrent reject GET on their
    // RPC mount — all POST. NZBGet posts a JSON-RPC version call; Transmission
    // posts session-get (a 409 CSRF challenge still counts as reachable since
    // it's < 500); Deluge posts auth.check_session, the one method it exposes
    // at AUTH_LEVEL_NONE; unRAID posts the cheapest valid GraphQL document;
    // rTorrent posts XML-RPC system.listMethods, the same probe the app sends,
    // so its SCGI mount answers as it would a real call.
    const isNzbget = config.id === "nzbget";
    const isTransmission = config.id === "transmission";
    const isDeluge = config.id === "deluge";
    const isUnraid = config.id === "unraid";
    const isRtorrent = config.id === "rtorrent";
    const usePost = isNzbget || isTransmission || isDeluge || isUnraid || isRtorrent;
    if (isUnraid) headers.set("Content-Type", "application/json");
    if (isRtorrent) headers.set("Content-Type", "text/xml");
    const init = {
      method: usePost ? "POST" : "GET",
      body: isNzbget
        ? JSON.stringify({ version: "1.1", method: "version", params: [] })
        : isTransmission
          ? JSON.stringify({ method: "session-get" })
          : isDeluge
            ? JSON.stringify({ method: "auth.check_session", params: [], id: 1 })
            : isUnraid
              ? JSON.stringify({ query: "{__typename}" })
              : isRtorrent
                ? RTORRENT_PING_BODY
                : undefined,
      headers,
      signal: controller.signal,
    };
    const res = config.id === "glances"
      ? (await fetchGlances(baseUrl, SERVICE_PING_PATH.glances, init)).response
      : await fetch(url, init);
    if (config.id === "glances" && isMissingGlancesRoute(res)) return false;
    return res.status < 500;
  } catch {
    return false;
  } finally {
    clearTimeout(timeoutId);
  }
}
