import type { ServiceId } from "@/lib/constants";

/**
 * Single source of truth mapping each service kind to its dedicated tab route.
 * Two surfaces tap into this map — the Services tab tiles and the dashboard
 * Status widget — and they previously held independent copies that drifted
 * out of sync (the dashboard widget was missing 7 entries, so tapping Seerr,
 * Glances, Prowlarr, Plex, Jellyfin, Tautulli, or Bazarr did nothing).
 *
 * `Partial` because qBittorrent and SAB share the Downloads tab, so neither
 * surface needs every ServiceId represented — but both should always agree on
 * which ids do and don't have a destination.
 */
export const SERVICE_ROUTES: Partial<Record<ServiceId, string>> = {
  qbittorrent: "/(tabs)/downloads?client=qbittorrent",
  rtorrent: "/(tabs)/downloads?client=rtorrent",
  transmission: "/(tabs)/downloads?client=transmission",
  deluge: "/(tabs)/downloads?client=deluge",
  sabnzbd: "/(tabs)/downloads?client=sabnzbd",
  nzbget: "/(tabs)/downloads?client=nzbget",
  radarr: "/(tabs)/movies",
  sonarr: "/(tabs)/tv",
  lidarr: "/(tabs)/music",
  bindery: "/(tabs)/books",
  overseerr: "/(tabs)/requests",
  tautulli: "/(tabs)/activity",
  tracearr: "/(tabs)/activity",
  jellystat: "/(tabs)/activity",
  prowlarr: "/(tabs)/indexers?source=prowlarr",
  jackett: "/(tabs)/indexers?source=jackett",
  nzbhydra2: "/(tabs)/indexers?source=nzbhydra2",
  plex: "/(tabs)/plex",
  jellyfin: "/(tabs)/jellyfin",
  emby: "/(tabs)/emby",
  navidrome: "/(tabs)/navidrome",
  glances: "/(tabs)/glances",
  bazarr: "/(tabs)/bazarr",
  unraid: "/(tabs)/unraid",
  tdarr: "/(tabs)/tdarr",
  autobrr: "/(tabs)/autobrr",
  cleanuparr: "/(tabs)/cleanuparr",
  pihole: "/(tabs)/pihole",
  maintainerr: "/(tabs)/maintainerr",
  profilarr: "/(tabs)/profilarr",
  adguard: "/(tabs)/adguard",
  beszel: "/(tabs)/beszel",
};
