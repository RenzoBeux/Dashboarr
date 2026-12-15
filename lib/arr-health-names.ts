// Plain names for the *arr System > Health checks. The API reports each issue's
// `source` as the C# class that raised it ("IndexerLongTermStatusCheck"), which
// reads like an internal id. The *arr web UI never shows it either: it only
// prints the message. Taken from src/NzbDrone.Core/HealthCheck/Checks in
// Radarr, Sonarr, Lidarr and Prowlarr (develop branches, Dec 2026).

const NAMES: Record<string, string> = {
  AllowedHostsCheck: "Allowed hosts",
  ApiKeyValidationCheck: "API key",
  AppDataLocationCheck: "App data location",
  ApplicationLongTermStatusCheck: "Apps down for 6+ hours",
  ApplicationStatusCheck: "Apps",
  DownloadClientCheck: "Download client connection",
  DownloadClientRemovesCompletedDownloadsCheck: "Download client removes completed downloads",
  DownloadClientRootFolderCheck: "Download folder inside a root folder",
  DownloadClientSortingCheck: "Download client sorting",
  DownloadClientStatusCheck: "Download clients",
  FpcalcCheck: "Audio fingerprinting (fpcalc)",
  ImportListRootFolderCheck: "Import list root folders",
  ImportListStatusCheck: "Import lists",
  ImportMechanismCheck: "Completed download handling",
  IndexerCheck: "Indexers",
  IndexerDownloadClientCheck: "Indexer download clients",
  IndexerJackettAllCheck: "Jackett \"all\" endpoint",
  IndexerLongTermStatusCheck: "Indexers down for 6+ hours",
  IndexerNoDefinitionCheck: "Indexers without a definition",
  IndexerProxyStatusCheck: "Indexer proxies",
  IndexerRssCheck: "Indexers with RSS",
  IndexerSearchCheck: "Indexers with search",
  IndexerStatusCheck: "Indexers",
  IndexerVIPCheck: "Indexer VIP ending soon",
  IndexerVIPExpiredCheck: "Indexer VIP expired",
  MetadataCheck: "Metadata",
  MountCheck: "Read-only mounts",
  MovieCollectionRootFolderCheck: "Collection root folders",
  NamingConfigCheck: "File naming",
  NotificationStatusCheck: "Connections",
  OidcConfigurationCheck: "OIDC sign-in",
  OutdatedDefinitionCheck: "Outdated indexer definitions",
  PTPOldSettingsCheck: "PassThePopcorn settings",
  PackageGlobalMessageCheck: "Package message",
  PasswordResetTokenCheck: "Password reset",
  PluginCheck: "Plugins",
  ProxyCheck: "Proxy",
  RecyclingBinCheck: "Recycling bin",
  RedactedGazelleCheck: "Redacted indexer",
  ReleaseBranchCheck: "Release branch",
  RemotePathMappingCheck: "Remote path mappings",
  RemovedArtistCheck: "Artists removed from metadata",
  RemovedMovieCheck: "Movies removed from TMDb",
  RemovedSeriesCheck: "Series removed from TheTVDB",
  RootFolderCheck: "Root folders",
  SlackUrlCheck: "Slack connection",
  SqliteVersionCheck: "SQLite version",
  SystemTimeCheck: "System time",
  UpdateCheck: "Updates",
};

/**
 * The name to show for a health check. A class we don't know (a newer *arr
 * release) still reads as words: "FooBarCheck" → "Foo bar".
 */
export function healthCheckName(source: string): string {
  const known = NAMES[source];
  if (known) return known;
  const words = source
    .replace(/Check$/, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .trim();
  if (!words) return "Health check";
  // Sentence case, but keep acronyms ("VPN", "API") as they are.
  return words
    .split(" ")
    .map((w, i) => (i === 0 || /^[A-Z0-9]{2,}$/.test(w) ? w : w.toLowerCase()))
    .join(" ");
}
