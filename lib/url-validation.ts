export type UrlValidation =
  | { kind: "ok" }
  | { kind: "invalid"; message: string }
  | { kind: "warn"; message: string };

/**
 * Validate a service URL before saving.
 *
 * - Empty string is allowed (user hasn't configured that URL yet).
 * - Only `http:` and `https:` schemes are accepted; anything else is rejected
 *   outright (blocks `javascript:`, `file:`, `gopher:` etc. from ever reaching
 *   the fetch layer).
 * - For `remote` URLs, `http://` produces a `warn` — the caller should
 *   confirm with the user before saving, since API keys will be sent in the
 *   clear over the public internet.
 * - For `local` URLs, `http://` is fine (typical LAN setups don't have TLS).
 */
export function validateServiceUrl(
  raw: string,
  kind: "local" | "remote",
): UrlValidation {
  const trimmed = raw.trim();
  if (trimmed === "") return { kind: "ok" };

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { kind: "invalid", message: "Not a valid URL" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return {
      kind: "invalid",
      message: `URL scheme ${parsed.protocol} is not allowed. Use http:// or https://.`,
    };
  }

  if (kind === "remote" && parsed.protocol === "http:") {
    return {
      kind: "warn",
      message:
        "This remote URL uses http:// — API keys and credentials will be sent in cleartext over the internet. Use https:// for remote endpoints whenever possible.",
    };
  }

  return { kind: "ok" };
}

const TRUENAS_HTTPS_REQUIRED = "TrueNAS requires an HTTPS URL with a trusted certificate.";

export function trueNasUrlError(baseUrl: string): string | undefined {
  const trimmed = baseUrl.trim();
  const authority = /^https:\/\/([^/?#]+)/i.exec(trimmed)?.[1];
  if (!authority || trimmed.includes("\\")) return TRUENAS_HTTPS_REQUIRED;
  if (authority.includes("@") || /[?#]/.test(trimmed)) {
    return "Use the TrueNAS web URL without credentials, a query, or a fragment.";
  }

  try {
    return new URL(trimmed).hostname ? undefined : TRUENAS_HTTPS_REQUIRED;
  } catch {
    return TRUENAS_HTTPS_REQUIRED;
  }
}

/**
 * Auto-prefix `http://` if no protocol is present. This helps users who type
 * just `192.168.1.10:8080` or `localhost:8989`.
 */
export function normalizeServiceUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === "") return "";
  if (/^[a-z]+:\/\//i.test(trimmed)) return trimmed;
  return `http://${trimmed}`;
}

/**
 * Lower-cased hostname of a URL (no scheme, port, path, credentials), or "" if
 * unparseable. Deliberately string-based rather than `new URL()`: it has to
 * cope with the half-typed values a settings field holds.
 */
export function hostOf(url: string): string {
  const stripped = url.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
  const end = stripped.search(/[/?#]/);
  const authority = end === -1 ? stripped : stripped.slice(0, end);
  const host = authority.replace(/^[^@]*@/, "").replace(/:\d+$/, "");
  return host.toLowerCase();
}

/**
 * True for hosts only reachable on a local network: RFC1918 IPv4 ranges,
 * loopback, IPv4/IPv6 link-local, IPv6 unique-local (fc00::/7), and mDNS
 * `.local` names. These can NEVER be reached off the home LAN, so issuing a
 * fetch to one while on cellular just hangs until it times out.
 *
 * Public domains and Tailscale's CGNAT range (100.64.0.0/10) deliberately
 * return false: Tailscale routes 100.x from anywhere, so those ARE reachable
 * off-LAN and must not be blocked. Keep this conservative — a false positive
 * would wrongly mark a working service offline.
 */
export function isPrivateHost(host: string): boolean {
  // Strip IPv6 brackets (URL.hostname keeps them: "[fd00::1]") and a trailing
  // root dot before matching.
  const h = host
    .trim()
    .toLowerCase()
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .replace(/\.$/, "");
  if (!h) return false;
  if (h === "localhost" || h === "127.0.0.1" || h === "::1") return true;
  if (h.endsWith(".local")) return true; // mDNS — LAN only
  if (h.startsWith("10.")) return true;
  if (h.startsWith("192.168.")) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (/^169\.254\./.test(h)) return true; // IPv4 link-local
  if (h.startsWith("fe80:")) return true; // IPv6 link-local
  if (h.startsWith("fc") || h.startsWith("fd")) return true; // IPv6 ULA
  return false;
}

/** `isPrivateHost` for a full URL string. Normalizes (adds http:// if missing)
 *  then inspects the hostname; returns false for anything unparseable so we
 *  never block on a parse failure. */
export function isPrivateUrl(url: string): boolean {
  try {
    return isPrivateHost(new URL(normalizeServiceUrl(url)).hostname);
  } catch {
    return false;
  }
}

/**
 * True when the active workspace explicitly selected NO live home network
 * (`homeNetworkIds: []`) and is therefore pinned to "always remote" —
 * `getActiveUrl` step 2 (#148), which holds even when global auto-switch is
 * off. Ids that no longer match a saved network count as none (fail closed);
 * network removal, hydrate and restore repair a selection left with only such
 * ids to `undefined` (repairOrphanedHomeNetworkSelection), so this only covers
 * the moment in between. `undefined` (every network, the default) is NOT
 * remote-only.
 *
 * Feeds the `workspaceForcesRemote` argument of `resolveActiveUrlKind` /
 * `isRemoteOnlyOffline`. Shared so the health grid's L/R badge and the settings
 * "Test" button can't drift from each other, or from `getActiveUrl`.
 */
export function workspaceForcesRemote(
  dashboard: { homeNetworkIds?: string[] } | undefined,
  homeNetworks: { id: string }[],
): boolean {
  const ids = dashboard?.homeNetworkIds;
  if (!Array.isArray(ids)) return false;
  return !ids.some((id) => homeNetworks.some((n) => n.id === id));
}

/**
 * Which URL bucket a service instance is actively using right now: "local",
 * "remote", or null when neither URL is configured. This MIRRORS the decision
 * tree in `getActiveUrl` (store/config-store.ts) — keep the two in sync — but
 * reports the chosen bucket instead of the URL string, so UI can surface an
 * L/R indicator. The away branch is "remote" with no local fallback (the
 * security invariant: never the private local URL off a confirmed home WiFi).
 */
export function resolveActiveUrlKind(
  inst: { localUrl: string; remoteUrl: string; useRemote: boolean },
  autoSwitchNetwork: boolean,
  networkAwayFromHome: boolean,
  // True when the active workspace explicitly selected no live home networks
  // (homeNetworkIds: [] or only stale ids) → "always remote", honored even when
  // global auto-switch is off. Mirrors getActiveUrl step 2 (#148). Defaults to
  // false so callers without workspace context keep the legacy behavior.
  workspaceForcesRemote = false,
): "local" | "remote" | null {
  const local = normalizeServiceUrl(inst.localUrl);
  const remote = normalizeServiceUrl(inst.remoteUrl);
  if (!local && !remote) return null;
  if (inst.useRemote) return remote ? "remote" : "local";
  if (workspaceForcesRemote) return "remote";
  if (!autoSwitchNetwork) return local ? "local" : "remote";
  if (networkAwayFromHome) return "remote";
  return local ? "local" : "remote";
}

/**
 * True when an instance is effectively offline *because* the app is in
 * remote-only mode — away from a confirmed home network, or a workspace pinned
 * to "always remote" — while it has a local URL but NO remote URL to fall back
 * to. This is the #168 failure mode: a local-only service tests/loads as
 * "invalid URL" (right after an import, before the home network is re-confirmed,
 * or simply when the device is genuinely away) even though its local URL is
 * fine. Callers surface a dedicated indicator so the bare red dot isn't mistaken
 * for the service being down. Mirrors the remote-only branches of `getActiveUrl`
 * (store/config-store.ts) — keep in sync.
 */
export function isRemoteOnlyOffline(
  inst: { localUrl: string; remoteUrl: string; useRemote: boolean },
  autoSwitchNetwork: boolean,
  networkAwayFromHome: boolean,
  workspaceForcesRemote = false,
): boolean {
  const local = normalizeServiceUrl(inst.localUrl);
  const remote = normalizeServiceUrl(inst.remoteUrl);
  // Only meaningful when a local URL exists but there's no remote fallback. With
  // no local URL the service is simply unconfigured; with a remote URL it stays
  // reachable while away, so neither case is the #168 "offline because remote-
  // only" state.
  if (!local || remote) return false;
  if (inst.useRemote) return false; // override falls back to local (getActiveUrl step 1)
  if (workspaceForcesRemote) return true; // forced remote, no remote URL → offline
  if (!autoSwitchNetwork) return false; // auto-switch off → uses local
  return networkAwayFromHome; // away → remote-only, no remote URL → offline
}

/** rTorrent's conventional XML-RPC mount, used when an instance sets none. */
export const RTORRENT_DEFAULT_RPC_PATH = "/RPC2";

/** Longest XML-RPC path accepted by the editor and the backup validator. */
const RPC_PATH_MAX_LENGTH = 256;

/**
 * Normalize a typed rTorrent XML-RPC mount path (#504): trims, adds the
 * leading slash and drops trailing ones, so "xmlrpc", "/xmlrpc" and "/xmlrpc/"
 * all store as "/xmlrpc". Blank, or the default itself, returns undefined so
 * the stored shape stays "absent means /RPC2". A bare "/" is kept: XML-RPC
 * served at the root of its own host.
 */
export function normalizeRpcPath(raw: string): string | undefined {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (trimmed === "" && raw.trim() === "") return undefined;
  const path = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return path === RTORRENT_DEFAULT_RPC_PATH ? undefined : path;
}

/**
 * True for a URL path the app can append to the instance's base URL: leading
 * slash, URL-safe characters only, no empty segments (which is also what
 * rejects a full URL pasted into the field). No query or fragment.
 */
export function isValidRpcPath(path: string): boolean {
  return (
    path.length <= RPC_PATH_MAX_LENGTH &&
    /^\/[A-Za-z0-9\-._~!$&'()*+,;=:@%/]*$/.test(path) &&
    !path.includes("//")
  );
}
