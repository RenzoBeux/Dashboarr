import type { BeszelRollup } from "@/lib/beszel-ranges";

// --- qBittorrent Types ---

export interface QBTransferInfo {
  dl_info_speed: number;
  dl_info_data: number;
  up_info_speed: number;
  up_info_data: number;
  dl_rate_limit: number;
  up_rate_limit: number;
  dht_nodes: number;
  connection_status: "connected" | "firewalled" | "disconnected";
}

// Subset of qBittorrent's /sync/maindata `server_state` we care about. Unlike
// /transfer/info — which only exposes per-session counters (`*_info_data`)
// that reset on every qBit restart — server_state also carries lifetime
// totals (`alltime_dl`, `alltime_ul`). The Speed Stats widget uses the
// lifetime values so the dashboard "X GB total" persists across restarts;
// see #104. The endpoint returns many more fields (free disk, ratio, etc.)
// that we omit until something else needs them.
export interface QBServerState {
  alltime_dl: number;
  alltime_ul: number;
  dl_info_speed: number;
  dl_info_data: number;
  up_info_speed: number;
  up_info_data: number;
  connection_status: "connected" | "firewalled" | "disconnected";
}

// qBittorrent 5.0 renamed `pausedUP`/`pausedDL` to `stoppedUP`/`stoppedDL`.
// Both are kept here so the app works against 4.x and 5.x servers.
export type TorrentState =
  | "error"
  | "missingFiles"
  | "uploading"
  | "pausedUP"
  | "stoppedUP"
  | "queuedUP"
  | "stalledUP"
  | "checkingUP"
  | "forcedUP"
  | "allocating"
  | "downloading"
  | "metaDL"
  | "pausedDL"
  | "stoppedDL"
  | "queuedDL"
  | "stalledDL"
  | "checkingDL"
  | "forcedDL"
  | "checkingResumeData"
  | "moving"
  | "unknown";

export function isTorrentPaused(state: TorrentState): boolean {
  return (
    state === "pausedUP" ||
    state === "pausedDL" ||
    state === "stoppedUP" ||
    state === "stoppedDL"
  );
}

export interface QBTorrent {
  hash: string;
  name: string;
  size: number;
  progress: number;
  dlspeed: number;
  upspeed: number;
  priority: number;
  // Connected peers. `num_complete` / `num_incomplete` are the swarm totals a
  // tracker scraped, and are -1 when none has reported one.
  num_seeds: number;
  num_leechs: number;
  num_complete: number;
  num_incomplete: number;
  ratio: number;
  // Per-torrent share limits from /torrents/info, sharing the setShareLimits
  // sentinels: -2 = use global limit, -1 = no limit. seeding_time_limit is in
  // minutes. (Elapsed seeding_time, by contrast, is reported in seconds.)
  ratio_limit: number;
  seeding_time_limit: number;
  eta: number;
  state: TorrentState;
  category: string;
  tags: string;
  added_on: number;
  completion_on: number;
  save_path: string;
  content_path: string;
  amount_left: number;
  completed: number;
  downloaded: number;
  uploaded: number;
}

export interface QBTorrentFile {
  index: number;
  name: string;
  size: number;
  progress: number;
  priority: number;
  is_seed: boolean;
}

export interface QBTorrentTracker {
  url: string;
  status: number;
  tier: number;
  num_peers: number;
  num_seeds: number;
  num_leeches: number;
  msg: string;
}

// --- SABnzbd Types ---

export type SabSlotStatus =
  | "Queued"
  | "Paused"
  | "Downloading"
  | "Grabbing"
  | "Fetching"
  | "Checking"
  | "Verifying"
  | "Repairing"
  | "Extracting"
  | "Moving"
  | "Completed"
  | "Failed";

export interface SabQueueSlot {
  nzo_id: string;
  filename: string;
  cat: string;
  status: SabSlotStatus;
  priority: string;
  // SAB returns most numeric fields as strings — keep them as the API does
  // and parse at the call site so types match the wire format exactly.
  mb: string;
  mbleft: string;
  size: string;
  sizeleft: string;
  percentage: string;
  timeleft: string;
  index: number;
  // When the job joined the queue, epoch seconds. SAB 5.0+; 0 for jobs queued
  // before an upgrade to 5.0.
  time_added?: number;
}

export interface SabQueue {
  paused: boolean;
  speed: string;
  speedlimit: string;
  // Absolute speed limit in bytes/s ("0" = unlimited). `speedlimit` above is a
  // percentage of the configured line speed; this is the value we surface.
  speedlimit_abs: string;
  size: string;
  sizeleft: string;
  noofslots: number;
  noofslots_total: number;
  // Total size in MiB of the jobs noofslots_total counts. Fixed per job, so
  // it doesn't move with progress (see sabQueueSignature).
  mb?: string;
  diskspace1: string;
  diskspace2: string;
  status: "Idle" | "Paused" | "Downloading";
  kbpersec: string;
  slots: SabQueueSlot[];
}

export interface SabHistorySlot {
  nzo_id: string;
  name: string;
  category: string;
  status: "Completed" | "Failed";
  fail_message: string;
  size: string;
  bytes: number;
  download_time: number;
  completed: number;
  storage: string;
}

export interface SabHistory {
  slots: SabHistorySlot[];
  total_size: string;
  noofslots: number;
}

// --- NZBGet ---
// NZBGet's JSON-RPC returns 64-bit byte counts as Lo/Hi pairs. Use
// combineHiLo() from lib/utils.ts to reassemble.

// Status strings the queue ("listgroups") returns. `Status` is what NZBGet
// actually emits — see https://nzbget.net/api/listgroups
export type NzbgetGroupStatus =
  | "QUEUED"
  | "PAUSED"
  | "DOWNLOADING"
  | "FETCHING"
  | "PARSING"
  | "REPAIRING"
  | "UNPACKING"
  | "MOVING"
  | "VERIFYING"
  | "RENAMING"
  | "DELETING"
  | "PP_QUEUED";

export interface NzbgetGroup {
  NZBID: number;
  NZBName: string;
  Kind: "NZB" | "URL";
  Category: string;
  Status: NzbgetGroupStatus;
  Priority: number;
  Health: number;
  // Sizes in bytes via Lo/Hi split.
  FileSizeLo: number;
  FileSizeHi: number;
  RemainingSizeLo: number;
  RemainingSizeHi: number;
  DownloadedSizeLo: number;
  DownloadedSizeHi: number;
  // Per-group download rate is the queue average for that group; the overall
  // rate lives in the `status` call.
  DownloadRate?: number;
}

export type NzbgetHistoryStatus =
  // Top-level status from history items. NZBGet's actual `Status` field is a
  // composite like "SUCCESS/ALL", "FAILURE/PAR", "WARNING/HEALTH" etc., but
  // the prefix before the slash is enough for our completion classification.
  | "SUCCESS"
  | "FAILURE"
  | "WARNING"
  | "DELETED"
  | "NONE";

export interface NzbgetHistoryItem {
  NZBID: number;
  NZBName: string;
  Category: string;
  Status: string; // raw composite "SUCCESS/ALL" etc.
  HistoryTime: number; // unix seconds
  FileSizeLo: number;
  FileSizeHi: number;
  DownloadedSizeLo: number;
  DownloadedSizeHi: number;
  ParStatus?: string;
  ScriptStatus?: string;
  Kind?: string;
}

export interface NzbgetStatus {
  RemainingSizeLo: number;
  RemainingSizeHi: number;
  DownloadRate: number; // bytes/sec
  AverageDownloadRate: number;
  DownloadLimit: number; // bytes/sec, 0 = unlimited
  ServerStandBy: boolean;
  DownloadPaused: boolean;
  Download2Paused: boolean;
  ServerPaused: boolean;
  PostPaused: boolean;
  ScanPaused: boolean;
  FreeDiskSpaceLo: number;
  FreeDiskSpaceHi: number;
  UpTimeSec: number;
  DownloadTimeSec: number;
  ThreadCount: number;
  ResumeTime: number;
  FeedActive: boolean;
}

// Subset of qBittorrent /app/preferences. All limits are bytes/s; 0 = unlimited.
export interface QBSpeedPreferences {
  dl_limit: number;
  up_limit: number;
  alt_dl_limit: number;
  alt_up_limit: number;
}

// --- Shared Media Info ---

export interface MediaInfo {
  audioChannels: number;
  audioCodec: string;
  audioLanguages?: string;
  videoCodec: string;
  videoDynamicRange: string;
  videoDynamicRangeType: string;
  resolution: string;
  videoBitDepth?: number;
  // Slash-joined subtitle track languages as probed from the file.
  subtitles?: string;
  // Frame rate, rounded to 3 decimals (23.976); 0 when unknown.
  videoFps?: number;
}

// The *arr Language object (originalLanguage, release languages).
export interface ArrLanguage {
  id: number;
  name: string;
}

// --- Radarr Types ---

export interface RadarrMovieFile {
  id: number;
  movieId: number;
  relativePath: string;
  size: number;
  quality: { quality: { name: string } };
  mediaInfo?: MediaInfo;
}

export interface RadarrMovie {
  id: number;
  title: string;
  sortTitle: string;
  year: number;
  tmdbId: number;
  imdbId?: string;
  // Spoken language of the production (marks the "original" audio track).
  originalLanguage?: ArrLanguage;
  overview: string;
  monitored: boolean;
  hasFile: boolean;
  isAvailable: boolean;
  status: string;
  added: string;
  inCinemas?: string;
  physicalRelease?: string;
  digitalRelease?: string;
  // Computed by the server from minimumAvailability (Radarr >= 5.10, Aug 2024)
  releaseDate?: string;
  // "tba" | "announced" | "inCinemas" | "released"
  minimumAvailability?: string;
  sizeOnDisk: number;
  images: RadarrImage[];
  ratings: RatingsBundle;
  runtime: number;
  qualityProfileId: number;
  rootFolderPath: string;
  // Full movie folder path (e.g. "/movies/Inception (2010)"). Editable in
  // Radarr's Edit dialog; a real runtime field on the GET response.
  path?: string;
  movieFile?: RadarrMovieFile;
  genres?: string[];
  tags?: number[];
  certification?: string;
  studio?: string;
  // Lightweight collection ref on MovieResource; null/absent when the movie
  // isn't part of a TMDB collection.
  collection?: { title: string; tmdbId: number } | null;
}

export interface RatingChild {
  votes?: number;
  value?: number;
  type?: string;
}

// Radarr/Sonarr v3+ return ratings as a bundle of named sources. Older builds
// returned a flat `{ votes, value }` — kept as optional for back-compat.
export interface RatingsBundle {
  imdb?: RatingChild;
  tmdb?: RatingChild;
  metacritic?: RatingChild;
  rottenTomatoes?: RatingChild;
  votes?: number;
  value?: number;
}

export interface RadarrImage {
  coverType: "poster" | "banner" | "fanart";
  url: string;
  remoteUrl: string;
}

// A single queue status message as *arr reports it: `title` is usually the
// release/file it applies to and `messages` the reasons, but a bare reason
// arrives as a title with an empty `messages` array. Shared by every *arr queue.
export interface ArrQueueStatusMessage {
  title: string;
  messages?: string[];
}

/**
 * Query params for `DELETE /queue/{id}`, identical across Radarr v3, Sonarr v3
 * and Lidarr v1. `blocklist` marks the grab as failed so the release is never
 * picked up again; `skipRedownload` then suppresses the replacement search that
 * failure would otherwise trigger (it has no effect without `blocklist`).
 */
export interface ArrQueueRemoveOptions {
  removeFromClient?: boolean;
  blocklist?: boolean;
  skipRedownload?: boolean;
}

/**
 * Options for deleting a library item (`DELETE /movie/{id}`, `/series/{id}`,
 * `/artist/{id}`). `addExclusion` is the "Add List Exclusion" box of the *arr
 * delete dialog: it stops import lists from adding the item back (#472). The
 * query param name differs per service, so each service maps it: Radarr
 * `addImportExclusion`, Sonarr and Lidarr `addImportListExclusion`.
 */
export interface ArrDeleteOptions {
  deleteFiles?: boolean;
  addExclusion?: boolean;
}

export interface RadarrQueueItem {
  id: number;
  movieId: number;
  title: string;
  status: string;
  trackedDownloadStatus?: string;
  trackedDownloadState?: string;
  // Why the grab is stuck, when it is. Radarr omits both on a healthy record
  // and `statusMessages` entirely on some responses, so both are optional.
  statusMessages?: ArrQueueStatusMessage[];
  errorMessage?: string;
  size: number;
  sizeleft: number;
  timeleft?: string;
  estimatedCompletionTime?: string;
  protocol: string;
  downloadId?: string;
  downloadClient?: string;
  indexer?: string;
  added?: string;
  quality: { quality: { name: string } };
  movie?: RadarrMovie;
}

export interface RadarrQueue {
  page: number;
  pageSize: number;
  totalRecords: number;
  records: RadarrQueueItem[];
}

// Quality wrapper shared by releases and history records (the *arr QualityModel).
export interface ArrQualityModel {
  quality: { id: number; name: string; source?: string; resolution?: number };
  revision?: { version?: number; real?: number; isRepack?: boolean };
}

// One entry of `GET /qualitydefinition` — every quality the instance knows,
// which is what the manual-import screen offers when *arr parsed none off the
// file name (#306). Radarr and Sonarr answer the same shape.
export interface ArrQualityDefinition {
  id: number;
  title: string;
  weight: number;
  quality: { id: number; name: string; source?: string; resolution?: number };
}

// A candidate file from `GET /manualimport?downloadId=` — the list Radarr's own
// Manual Import screen shows for a completed download (#325). `quality` and
// `languages` round-trip verbatim into the ManualImport command, so only the
// fields the force-import flow reads are typed.
export interface RadarrManualImportItem {
  id: number;
  path?: string;
  relativePath?: string;
  folderName?: string;
  name?: string;
  size?: number;
  movie?: { id: number; title?: string };
  quality?: ArrQualityModel;
  languages?: { id: number; name: string }[];
  releaseGroup?: string;
  downloadId?: string;
  indexerFlags?: number;
  rejections?: { reason: string }[];
}

// The `data` bag on a history record. The *arr API types it as
// Dictionary<string,string>, so every value is a string (or absent). These are
// the keys populated for grab/import/failed events; the index signature keeps
// the type honest for the ones we don't enumerate.
export interface ArrHistoryData {
  indexer?: string;
  releaseGroup?: string;
  nzbInfoUrl?: string;
  downloadClient?: string;
  downloadClientName?: string;
  size?: string;
  age?: string;
  ageHours?: string;
  publishedDate?: string;
  protocol?: string;
  reason?: string;
  droppedPath?: string;
  importedPath?: string;
  [key: string]: string | undefined;
}

export interface RadarrHistoryRecord {
  id: number;
  eventType: string;
  sourceTitle?: string;
  date?: string;
  downloadId?: string;
  movieId?: number;
  movie?: RadarrMovie;
  data?: ArrHistoryData;
  quality?: ArrQualityModel;
  languages?: { id: number; name: string }[];
}

export interface RadarrHistory {
  page: number;
  pageSize: number;
  totalRecords: number;
  records: RadarrHistoryRecord[];
}

export interface RadarrWantedMissing {
  page: number;
  pageSize: number;
  totalRecords: number;
  records: RadarrMovie[];
}

export interface RadarrSearchResult {
  tmdbId: number;
  title: string;
  year: number;
  overview: string;
  images: RadarrImage[];
  ratings: { votes: number; value: number };
  runtime: number;
  collection?: { title: string; tmdbId: number } | null;
}

// --- Collections ---

// Member of a Radarr /collection response: every TMDB movie in the collection,
// whether or not it's in the library. `isExisting` marks members already added.
export interface RadarrCollectionMovie {
  tmdbId: number;
  imdbId?: string;
  title: string;
  sortTitle?: string;
  status: string;
  overview?: string;
  runtime: number;
  images: RadarrImage[];
  year: number;
  genres?: string[];
  folder?: string;
  isExisting: boolean;
  isExcluded: boolean;
}

export interface RadarrCollection {
  id: number;
  title: string;
  sortTitle?: string;
  tmdbId: number;
  images: RadarrImage[];
  overview?: string;
  monitored: boolean;
  rootFolderPath?: string;
  qualityProfileId?: number;
  searchOnAdd?: boolean;
  minimumAvailability?: string;
  movies: RadarrCollectionMovie[];
  missingMovies?: number;
  tags?: number[];
}

// --- Interactive search (releases) ---

// Shape returned by Radarr/Sonarr `/release` for interactive search. Most
// fields are identical across the two — Sonarr just adds episode/season
// mapping data. Both expose seeders/leechers only for torrent results.
export interface ArrRelease {
  guid: string;
  indexerId: number;
  indexer: string;
  title: string;
  size: number;
  age: number;
  ageHours: number;
  ageMinutes?: number;
  publishDate: string;
  quality: {
    quality: { id: number; name: string; source?: string; resolution?: number };
    revision?: { version?: number; real?: number; isRepack?: boolean };
  };
  languages?: { id: number; name: string }[];
  protocol: "torrent" | "usenet" | "unknown";
  seeders?: number;
  leechers?: number;
  customFormatScore?: number;
  rejected: boolean;
  rejections?: string[];
  downloadUrl?: string;
  magnetUrl?: string;
  infoUrl?: string;
  releaseGroup?: string;
}

export interface RadarrRelease extends ArrRelease {
  // Radarr returns this on `/release`; it's only typed so a saved custom filter
  // keyed on `movieRequested` can be evaluated (see lib/arr-custom-filters.ts).
  movieRequested?: boolean;
}

export interface SonarrRelease extends ArrRelease {
  mappedSeasonNumber?: number;
  mappedEpisodeNumbers?: number[];
  fullSeason?: boolean;
  isAbsoluteNumbering?: boolean;
  isDaily?: boolean;
  episodeRequested?: boolean;
}

// --- *arr saved custom filters (interactive search) ---

// `GET /api/v3/customfilter` returns these. They are stored server-side but
// evaluated entirely client-side by the *arr web app — Dashboarr re-implements
// that engine in lib/arr-custom-filters.ts. `type` is the "section"; for
// interactive search it is "releases". Each clause's `type` is the operator
// (defaults to "equal"); `value` is a scalar or an array.
export interface ArrFilterClause {
  key: string;
  value: unknown;
  type?: string;
}

export interface ArrCustomFilter {
  id: number;
  type: string;
  label: string;
  filters: ArrFilterClause[];
}

// --- *arr disk space (identical payload on Radarr v3, Sonarr v3, Lidarr v1) ---

// `GET /diskspace` returns one entry per mount the *arr process can see — the
// System → Status disk table. Powers the Disk Space dashboard widget.
export interface ArrDiskSpace {
  path: string; // mount path, e.g. "/data"
  label: string; // display label; often equals path, may be "" on some platforms
  freeSpace: number; // bytes
  totalSpace: number; // bytes
}

// --- *arr tags (identical payload on Radarr v3, Sonarr v3, Lidarr v1) ---

// `GET /tag` returns the instance's tag list. Ids are a PER-INSTANCE
// auto-increment, so Radarr's #3 is unrelated to Sonarr's #3 (and to a second
// Radarr's #3) — anything persisting a tag id must key it by instance.
export interface ArrTag {
  id: number;
  label: string;
}

// --- Sonarr Types ---

export type SonarrSeriesType = "standard" | "daily" | "anime";

export interface SonarrSeries {
  id: number;
  title: string;
  sortTitle: string;
  seasonCount: number;
  totalEpisodeCount: number;
  episodeCount: number;
  episodeFileCount: number;
  sizeOnDisk: number;
  status: string;
  overview: string;
  network: string;
  year: number;
  tvdbId: number;
  // Sonarr only started carrying the TMDB id on SeriesResource in 4.0.5 (build
  // 1801; absent in 4.0.5.1710 and every earlier build), and SkyHookProxy sets
  // it only `if (show.TmdbId.HasValue)` during a metadata refresh — so it is 0
  // or missing on older servers and on series not refreshed since the upgrade.
  // Seerr keys its media on the TMDB id, so the "Requested by" block hides
  // itself rather than guessing when this is absent.
  tmdbId?: number;
  imdbId?: string;
  // Spoken language of the production (marks the "original" audio track).
  originalLanguage?: ArrLanguage;
  monitored: boolean;
  added: string;
  images: SonarrImage[];
  seasons: SonarrSeason[];
  qualityProfileId: number;
  rootFolderPath: string;
  // Full series folder path (e.g. "/tv/Severance"), the folder RescanSeries reads.
  path?: string;
  seriesType: SonarrSeriesType;
  seasonFolder: boolean;
  // "Monitor New Seasons" — Sonarr v4+; absent on older v3 servers.
  monitorNewItems?: "all" | "none";
  ratings?: RatingsBundle;
  genres?: string[];
  tags?: number[];
  certification?: string;
  firstAired?: string;
  nextAiring?: string;
  previousAiring?: string;
  statistics?: {
    seasonCount: number;
    episodeFileCount: number;
    episodeCount: number;
    totalEpisodeCount: number;
    sizeOnDisk: number;
    percentOfEpisodes: number;
  };
}

export interface SonarrImage {
  coverType: "poster" | "banner" | "fanart";
  url: string;
  remoteUrl: string;
}

export interface SonarrEpisodeFile {
  id: number;
  seriesId: number;
  seasonNumber: number;
  relativePath: string;
  size: number;
  quality: { quality: { name: string } };
  mediaInfo?: MediaInfo;
}

export interface SonarrSeason {
  seasonNumber: number;
  monitored: boolean;
  statistics?: {
    episodeFileCount: number;
    episodeCount: number;
    totalEpisodeCount: number;
    sizeOnDisk: number;
    percentOfEpisodes: number;
  };
}

export interface SonarrEpisode {
  id: number;
  seriesId: number;
  episodeNumber: number;
  seasonNumber: number;
  title: string;
  airDate?: string;
  airDateUtc?: string;
  overview?: string;
  hasFile: boolean;
  monitored: boolean;
  series?: SonarrSeries;
  episodeFileId?: number;
  episodeFile?: SonarrEpisodeFile;
}

export interface SonarrCalendarEntry {
  id: number;
  seriesId: number;
  episodeNumber: number;
  seasonNumber: number;
  title: string;
  airDate: string;
  airDateUtc: string;
  hasFile: boolean;
  monitored: boolean;
  series: SonarrSeries;
}

export interface SonarrQueueItem {
  id: number;
  seriesId: number;
  episodeId: number;
  title: string;
  status: string;
  trackedDownloadStatus?: string;
  trackedDownloadState?: string;
  statusMessages?: ArrQueueStatusMessage[];
  errorMessage?: string;
  size: number;
  sizeleft: number;
  timeleft?: string;
  estimatedCompletionTime?: string;
  protocol: string;
  downloadId?: string;
  downloadClient?: string;
  indexer?: string;
  added?: string;
  quality: { quality: { name: string } };
  series?: SonarrSeries;
  episode?: SonarrEpisode;
}

export interface SonarrQueue {
  page: number;
  pageSize: number;
  totalRecords: number;
  records: SonarrQueueItem[];
}

// Sonarr's counterpart of RadarrManualImportItem: file→episode mapping instead
// of a movie, plus `releaseType`/`episodeFileId` which its ManualImport command
// accepts and Radarr's does not.
export interface SonarrManualImportItem {
  id: number;
  path?: string;
  relativePath?: string;
  folderName?: string;
  name?: string;
  size?: number;
  series?: { id: number; title?: string };
  seasonNumber?: number;
  episodes?: { id: number }[];
  episodeFileId?: number;
  releaseType?: string;
  quality?: ArrQualityModel;
  languages?: { id: number; name: string }[];
  releaseGroup?: string;
  downloadId?: string;
  indexerFlags?: number;
  rejections?: { reason: string }[];
}

// Paged /wanted/missing response — aired, monitored episodes without a file.
// Fetched with includeSeries=true so each record carries its series.
export interface SonarrWantedMissing {
  page: number;
  pageSize: number;
  totalRecords: number;
  records: SonarrEpisode[];
}

export interface SonarrHistoryRecord {
  id: number;
  eventType: string;
  sourceTitle?: string;
  date?: string;
  downloadId?: string;
  seriesId?: number;
  episodeId?: number;
  series?: SonarrSeries;
  episode?: SonarrEpisode;
  data?: ArrHistoryData;
  quality?: ArrQualityModel;
  languages?: { id: number; name: string }[];
}

export interface SonarrHistory {
  page: number;
  pageSize: number;
  totalRecords: number;
  records: SonarrHistoryRecord[];
}

export interface SonarrSearchResult {
  tvdbId: number;
  title: string;
  year: number;
  overview: string;
  images: SonarrImage[];
  seasonCount: number;
  network: string;
}

// --- Lidarr Types ---
// Lidarr is an *arr sibling on the v1 API. Artists map to Radarr movies /
// Sonarr series (the monitored library entity); albums map to seasons (the
// child entity with their own monitor + search). Artist covers use coverType
// "poster"; album covers use "cover".

export interface LidarrImage {
  coverType:
    | "poster"
    | "banner"
    | "fanart"
    | "cover"
    | "disc"
    | "logo"
    | "headshot";
  url: string;
  remoteUrl: string;
}

export interface LidarrArtistStatistics {
  albumCount?: number;
  trackFileCount: number;
  trackCount: number;
  totalTrackCount: number;
  sizeOnDisk: number;
  percentOfTracks?: number;
}

export interface LidarrAlbumStatistics {
  trackFileCount: number;
  trackCount: number;
  totalTrackCount: number;
  sizeOnDisk: number;
  percentOfTracks?: number;
}

export interface LidarrArtist {
  id: number;
  artistName: string;
  foreignArtistId: string;
  mbId?: string;
  sortName?: string;
  overview?: string;
  artistType?: string;
  disambiguation?: string;
  // "continuing" | "ended" — drives the corner ribbon like Sonarr's series.
  status: string;
  ended?: boolean;
  monitored: boolean;
  qualityProfileId: number;
  metadataProfileId: number;
  rootFolderPath?: string;
  path?: string;
  genres?: string[];
  images: LidarrImage[];
  ratings?: RatingsBundle;
  added: string;
  tags?: number[];
  statistics?: LidarrArtistStatistics;
}

export interface LidarrAlbum {
  id: number;
  title: string;
  disambiguation?: string;
  overview?: string;
  artistId: number;
  foreignAlbumId: string;
  monitored: boolean;
  albumType: string;
  secondaryTypes?: string[];
  releaseDate?: string;
  genres?: string[];
  images: LidarrImage[];
  ratings?: RatingsBundle;
  duration?: number;
  mediumCount?: number;
  // Present on the wanted/missing + queue payloads (Lidarr nests the parent
  // artist) so screens can resolve the artist without a second fetch.
  artist?: LidarrArtist;
  statistics?: LidarrAlbumStatistics;
}

export interface LidarrTrack {
  id: number;
  title: string;
  trackNumber?: string;
  absoluteTrackNumber?: number;
  duration?: number;
  mediumNumber?: number;
  hasFile: boolean;
  trackFileId?: number;
  albumId: number;
  artistId: number;
}

export interface LidarrQueueItem {
  id: number;
  artistId?: number;
  albumId?: number;
  title: string;
  status: string;
  trackedDownloadStatus?: string;
  trackedDownloadState?: string;
  statusMessages?: ArrQueueStatusMessage[];
  errorMessage?: string;
  size: number;
  sizeleft: number;
  timeleft?: string;
  estimatedCompletionTime?: string;
  protocol: string;
  downloadId?: string;
  downloadClient?: string;
  indexer?: string;
  added?: string;
  quality: { quality: { name: string } };
  artist?: LidarrArtist;
  album?: LidarrAlbum;
}

export interface LidarrQueue {
  page: number;
  pageSize: number;
  totalRecords: number;
  records: LidarrQueueItem[];
}

export interface LidarrWantedMissing {
  page: number;
  pageSize: number;
  totalRecords: number;
  records: LidarrAlbum[];
}

export interface LidarrArtistSearchResult {
  foreignArtistId: string;
  artistName: string;
  overview?: string;
  artistType?: string;
  disambiguation?: string;
  status?: string;
  images: LidarrImage[];
  genres?: string[];
  ratings?: RatingsBundle;
  remotePoster?: string;
}

// --- Bindery Types ---
// Bindery is the Go successor to Readarr (books + audiobooks). Its route names
// echo the *arr family but the payloads are its own, so none of the Lidarr /
// Radarr / Sonarr types apply. Four divergences drive most of the code below:
//
//   1. Envelopes are inconsistent. /author, /book and /history return
//      { items, total, limit, offset } (offset-paginated, NOT page); /queue
//      returns { items, partial?, staleClients? }; several others return a
//      bare array. lib/bindery-normalize.ts unwraps all of them.
//   2. Cover art is a single `imageUrl` string, not an images[] array, and it
//      is a RELATIVE proxy path (/api/v1/images?url=<encoded remote>) rather
//      than a URL. binderyImageSource() turns it into the { url, remoteUrl }
//      pair hooks/use-service-image.ts expects.
//   3. Progress is a STRING percentage ("42.5", sometimes "42.5%"), not the
//      size/sizeleft pair every *arr queue uses.
//   4. Author.statistics carries only bookCount. See BinderyAuthorStatistics.

// Offset-paginated envelope shared by /author, /book and /history.
// `limit` echoes what the server actually applied: values above 500 are
// silently clamped, so paging must advance by the echoed limit, not the
// requested one.
export interface BinderyListEnvelope<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

// Only `bookCount` is real. Upstream declares availableBookCount and
// wantedBookCount but never assigns them anywhere in its codebase (the struct
// is built in exactly one place, internal/db/authors.go, which sets BookCount
// alone), so both always serialize as 0. Deriving a progress bar from them
// renders 0% or 100% for every author forever — see components/bindery/
// books-view.tsx, which counts real statuses on the detail screen instead.
// `statistics` is also present ONLY on the /author list response; GET
// /author/{id} omits the key entirely.
export interface BinderyAuthorStatistics {
  bookCount: number;
  availableBookCount?: number;
  wantedBookCount?: number;
}

export type BinderyMediaType = "ebook" | "audiobook" | "both";
export type BinderyAuthorMonitorMode =
  | "all"
  | "future"
  | "latest"
  | "none"
  | "series";
export type BinderyBookStatus =
  | "wanted"
  | "downloading"
  | "downloaded"
  | "imported"
  | "skipped";

// The eleven states a download row can be in.
export type BinderyDownloadState =
  | "grabbed"
  | "downloading"
  | "completed"
  | "importPending"
  | "importing"
  | "imported"
  | "failed"
  | "importFailed"
  | "importBlocked"
  | "importExternal"
  | "importHeld";

export interface BinderyAuthor {
  id: number;
  foreignAuthorId: string;
  authorName: string;
  sortName?: string;
  description?: string;
  // Relative proxy path, not a URL. Run it through binderyImageSource().
  imageUrl?: string;
  disambiguation?: string;
  ratingsCount?: number;
  averageRating?: number;
  monitored: boolean;
  monitorMode?: BinderyAuthorMonitorMode;
  monitorLatestCount?: number;
  monitorNewItems?: "all" | "none";
  qualityProfileId?: number | null;
  metadataProfileId?: number | null;
  rootFolderId?: number | null;
  audiobookRootFolderId?: number | null;
  metadataProvider?: string;
  lastMetadataRefreshAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  // Populated on GET /author/{id} only, and image-proxied like the parent.
  // This is where real per-status counts come from; the list response has no
  // usable progress data.
  books?: BinderyBook[];
  statistics?: BinderyAuthorStatistics;
}

export interface BinderyBookFile {
  id: number;
  bookId: number;
  format: "ebook" | "audiobook";
  path: string;
  sizeBytes: number;
  createdAt?: string;
}

// The provider identity map, attached to GET /book/{id} only.
export interface BinderyBookIdentifier {
  id?: number;
  bookId?: number;
  provider?: string;
  identifier?: string;
  value?: string;
}

export interface BinderyBook {
  id: number;
  foreignBookId: string;
  authorId: number;
  title: string;
  sortTitle?: string;
  originalTitle?: string;
  description?: string;
  imageUrl?: string;
  releaseDate?: string | null;
  genres?: string[];
  averageRating?: number;
  ratingsCount?: number;
  monitored: boolean;
  status: BinderyBookStatus | string;
  filePath?: string;
  language?: string;
  mediaType?: BinderyMediaType | string;
  narrator?: string;
  durationSeconds?: number;
  asin?: string;
  // The one snake_case field in the whole API.
  calibre_id?: number | null;
  metadataProvider?: string;
  lastMetadataRefreshAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  lockedFields?: string[];
  excluded?: boolean;
  ebookFilePath?: string;
  audiobookFilePath?: string;
  author?: BinderyAuthor;
  // Attached on GET /book/{id} only.
  bookFiles?: BinderyBookFile[];
  identifiers?: BinderyBookIdentifier[];
  // NOTE: models.Book also declares `editions[]`, but no Bindery handler ever
  // populates it (GET /book/{id} attaches files and identifiers and nothing
  // else) and there is no /book/{id}/editions route. Deliberately not typed
  // here so no screen is tempted to render it.
}

export interface BinderyQueueItem {
  id: number;
  guid?: string;
  title: string;
  status: BinderyDownloadState | string;
  size: number;
  protocol?: string;
  errorMessage?: string;
  addedAt?: string;
  grabbedAt?: string;
  completedAt?: string;
  importedAt?: string;
  bookId?: number | null;
  // Live overlay from the download client — present only while it is
  // reporting. Percentage is 0-100 as a string, occasionally with a "%".
  percentage?: string;
  timeLeft?: string;
  speed?: string;
  // Minimal projection so a row can name the book and its author without a
  // second fetch. Carries no artwork.
  book?: {
    id: number;
    title: string;
    authorId: number;
    authorName: string;
  };
}

export interface BinderyQueueResponse {
  items: BinderyQueueItem[];
  // True when a download client did not answer inside its deadline; the items
  // are still valid, just possibly missing live progress.
  partial?: boolean;
  staleClients?: { clientId: number; name?: string; message?: string }[];
}

export interface BinderyRootFolder {
  id: number;
  path: string;
  // Bavail * Bsize. There is no total/capacity field anywhere in the API, and
  // the Windows implementation returns 0 — so no free-vs-total disk widget.
  freeSpace: number;
  createdAt?: string;
}

export interface BinderyMetadataProfile {
  id: number;
  name: string;
  minPopularity?: number;
  minPages?: number;
  skipMissingDate?: boolean;
  skipMissingIsbn?: boolean;
  skipPartBooks?: boolean;
  allowedLanguages?: string;
  unknownLanguageBehavior?: "pass" | "fail";
}

// Response of GET /api/v1/system/status. That is the service's ping path (see
// SERVICE_DEFAULTS) rather than a screen's data source, so it is exercised by
// lib/http-client.ts's probe rather than by services/bindery-api.ts.
export interface BinderySystemStatus {
  version: string;
  commit?: string;
  buildDate?: string;
  latestVersion?: string;
  imageCacheBytes?: number;
}

// Stub record returned by /search/author. `id` is 0 (these are not in the
// library yet) and `imageUrl` is a RAW remote URL or empty — unlike library
// records it is never proxied, so it must not go through useServiceImage.
export interface BinderyAuthorSearchResult {
  id?: number;
  foreignAuthorId: string;
  authorName: string;
  description?: string;
  disambiguation?: string;
  imageUrl?: string;
  averageRating?: number;
  ratingsCount?: number;
  statistics?: BinderyAuthorStatistics;
}

// Result from /search/book or /book/lookup. Like author search results these
// are provider stubs: `imageUrl` is a raw remote URL, not a proxy path.
// `libraryBookId` is set when the book is already in the library.
export interface BinderyBookSearchResult {
  foreignBookId: string;
  title: string;
  description?: string;
  imageUrl?: string;
  releaseDate?: string | null;
  mediaType?: BinderyMediaType | string;
  narrator?: string;
  averageRating?: number;
  ratingsCount?: number;
  metadataProvider?: string;
  isbns?: string[];
  libraryBookId?: number;
  author?: {
    foreignAuthorId?: string;
    authorName?: string;
  };
}

// Body of POST /author/book. The author fields may be empty; the server then
// resolves the author itself.
export interface BinderyAddBookPayload {
  foreignBookId: string;
  foreignAuthorId: string;
  authorName: string;
  searchOnAdd: boolean;
  mediaType?: BinderyMediaType;
}

export interface BinderyAddAuthorPayload {
  foreignAuthorId: string;
  authorName: string;
  monitored: boolean;
  searchOnAdd: boolean;
  mediaType?: BinderyMediaType;
  rootFolderId?: number;
  metadataProfileId?: number;
  monitorMode?: BinderyAuthorMonitorMode;
  monitorLatestCount?: number;
}

// Partial patch for PUT /author/{id}. Every field the server decodes is a
// pointer, so omitting one leaves it alone — send ONLY what changed. JSON null
// is indistinguishable from omission server-side, so a profile cannot be
// cleared this way; only the audiobook root folder has an explicit clear flag.
export interface BinderyUpdateAuthorPayload {
  monitored?: boolean;
  monitorMode?: BinderyAuthorMonitorMode;
  monitorLatestCount?: number;
  monitorNewItems?: "all" | "none";
  qualityProfileId?: number;
  metadataProfileId?: number;
  rootFolderId?: number;
  audiobookRootFolderId?: number;
  clearAudiobookRootFolder?: boolean;
  applyMonitorModeToExisting?: boolean;
}

// Partial patch for PUT /book/{id}. Same pointer semantics as the author
// patch. Do NOT include title/description/genres/language/releaseDate on a
// monitor toggle: setting any of them also LOCKS that field against future
// metadata refreshes.
export interface BinderyUpdateBookPayload {
  monitored?: boolean;
  status?: BinderyBookStatus;
  mediaType?: BinderyMediaType;
}

// --- Overseerr Types ---

export type OverseerrMediaType = "movie" | "tv";

export type OverseerrMediaStatus =
  | 1 // UNKNOWN
  | 2 // PENDING
  | 3 // PROCESSING
  | 4 // PARTIALLY_AVAILABLE
  | 5 // AVAILABLE
  | 6 // BLOCKLISTED (Jellyseerr)
  | 7; // DELETED (Jellyseerr)

export const OVERSEERR_STATUS_LABELS: Record<number, string> = {
  1: "Unknown",
  2: "Pending",
  3: "Processing",
  4: "Partial",
  5: "Available",
  6: "Blocklisted",
  7: "Deleted",
};

export interface OverseerrRequest {
  id: number;
  status: number; // 1=pending, 2=approved, 3=declined
  media: {
    id: number;
    mediaType: OverseerrMediaType;
    tmdbId: number;
    tvdbId?: number;
    status: OverseerrMediaStatus;
    createdAt: string;
    updatedAt: string;
  };
  createdAt: string;
  updatedAt: string;
  requestedBy: {
    id: number;
    displayName: string;
    avatar?: string;
  };
  modifiedBy?: {
    id: number;
    displayName: string;
  };
}

/**
 * One entry of `mediaInfo.requests` on a `/movie/{tmdbId}` or `/tv/{tmdbId}`
 * details payload — the same MediaRequest rows `GET /request` returns.
 *
 * Verified against sct/overseerr, Fallenbagel/jellyseerr and seerr-team/seerr
 * @develop: both routes hand `mediaInfo` straight from
 * `Media.getMedia(tmdbId, type)`, which loads `relations: { requests: true }`,
 * and `MediaRequest.requestedBy` is an eager `@ManyToOne(() => User)` — so the
 * requester rides along with the details call and needs no `/request` page
 * scan. Seerr's own ManageSlideOver reads exactly this field, and the OpenAPI
 * schema declares `MediaInfo.requests: MediaRequest[]`.
 *
 * The route applies NO permission filter to those rows, which is why the UI
 * gates on `canViewAllRequests` rather than trusting the server to scope them
 * (see components/overseerr/requested-by-block.tsx).
 */
export interface OverseerrMediaInfoRequest {
  id: number;
  status: number; // 1=pending, 2=approved, 3=declined
  is4k?: boolean;
  createdAt?: string;
  requestedBy?: OverseerrUser;
}

/**
 * The `mediaInfo` block shared by the movie and tv details payloads: Seerr's
 * Media entity for a title it tracks, absent entirely for one it does not.
 */
export interface OverseerrMediaInfo {
  id: number;
  status: OverseerrMediaStatus;
  status4k?: OverseerrMediaStatus;
  requests?: OverseerrMediaInfoRequest[];
}

/**
 * A Seerr account, as returned by `GET /user`.
 *
 * `displayName` is not declared in either fork's OpenAPI schema, but the User
 * entity sets it in an @AfterLoad hook (username || plexUsername ||
 * jellyfinUsername || email) and `filter()` copies every own property, so it is
 * always on the wire — the same field `OverseerrRequest.requestedBy` already
 * relies on. `email` only comes back when the caller has MANAGE_USERS (an API
 * key does), so treat it as optional and never render it as the primary label.
 */
export interface OverseerrUser {
  id: number;
  displayName: string;
  email?: string;
  avatar?: string;
  requestCount?: number;
}

export interface OverseerrUsersResponse {
  pageInfo: {
    pages: number;
    pageSize: number;
    results: number;
    page: number;
  };
  results: OverseerrUser[];
}

export interface OverseerrRequestsResponse {
  pageInfo: {
    pages: number;
    pageSize: number;
    results: number;
    page: number;
  };
  results: OverseerrRequest[];
}

export interface OverseerrMediaResult {
  id: number;
  mediaType: OverseerrMediaType;
  title?: string; // movies
  name?: string; // tv
  overview: string;
  posterPath?: string;
  backdropPath?: string;
  releaseDate?: string;
  firstAirDate?: string;
  voteAverage: number;
  mediaInfo?: {
    status: OverseerrMediaStatus;
    // 4K availability is tracked separately from the regular status. Present in
    // real responses (Media entity has both columns) even though the published
    // OpenAPI spec omits it.
    status4k?: OverseerrMediaStatus;
  };
}

export interface OverseerrSearchResponse {
  page: number;
  totalPages: number;
  totalResults: number;
  results: OverseerrMediaResult[];
}

// One row from GET /media — a bare Media entity (ids + status only, no title or
// artwork). Used by the Recently Added slider, which hydrates each entry via
// the movie/tv details endpoints.
export interface OverseerrMediaEntity {
  id: number;
  mediaType: OverseerrMediaType;
  tmdbId: number;
  tvdbId?: number;
  status: OverseerrMediaStatus;
  status4k?: OverseerrMediaStatus;
}

export interface OverseerrMediaListResponse {
  pageInfo: {
    pages: number;
    pageSize: number;
    results: number;
    page: number;
  };
  results: OverseerrMediaEntity[];
}

// One entry from /discover/genreslider/{movie,tv}: a genre plus a few backdrop
// paths used to illustrate the genre tile.
export interface OverseerrGenreSliderItem {
  id: number;
  name: string;
  backdrops: string[];
}

// A YouTube (or other site) video attached to a TMDB title — trailers, teasers,
// clips, etc. Shape per Overseerr's RelatedVideo schema.
export interface OverseerrRelatedVideo {
  url: string;
  key: string;
  name: string;
  size?: number;
  type:
    | "Clip"
    | "Teaser"
    | "Trailer"
    | "Featurette"
    | "Opening Credits"
    | "Behind the Scenes"
    | "Bloopers";
  site: string; // "YouTube"
}

interface SeerrNamedItem {
  id?: number;
  name?: string;
}

interface SeerrDetailMetadata {
  genres?: SeerrNamedItem[];
  originalLanguage?: string;
  spokenLanguages?: {
    iso_639_1?: string;
    englishName?: string;
    english_name?: string;
    name?: string;
  }[];
  status?: string;
  tagline?: string;
  productionCompanies?: SeerrNamedItem[];
  credits?: {
    cast?: (SeerrNamedItem & {
      character?: string;
      order?: number;
      profilePath?: string | null;
    })[];
    crew?: (SeerrNamedItem & { job?: string })[];
  };
  externalIds?: { imdbId?: string | null };
}

export interface OverseerrMovieDetails extends SeerrDetailMetadata {
  imdbId?: string | null;
  originalTitle?: string;
  runtime?: number;
  budget?: number;
  revenue?: number;
  releases?: {
    results?: {
      iso_3166_1?: string;
      release_dates?: {
        certification?: string;
        release_date?: string;
        type?: number;
        note?: string;
      }[];
    }[];
  };
  id: number;
  title: string;
  overview?: string;
  posterPath?: string;
  backdropPath?: string;
  releaseDate?: string;
  voteAverage?: number;
  relatedVideos?: OverseerrRelatedVideo[];
  mediaInfo?: OverseerrMediaInfo;
}

export interface OverseerrSeasonInfo {
  id: number;
  seasonNumber: number;
  episodeCount: number;
  name?: string;
  airDate?: string;
}

export interface OverseerrTVDetails extends SeerrDetailMetadata {
  originalName?: string;
  episodeRunTime?: number[];
  numberOfSeasons?: number;
  numberOfEpisodes?: number;
  lastAirDate?: string;
  nextEpisodeToAir?: { airDate?: string } | null;
  networks?: SeerrNamedItem[];
  contentRatings?: { results?: { iso_3166_1?: string; rating?: string }[] };
  createdBy?: SeerrNamedItem[];
  id: number;
  name: string;
  overview?: string;
  posterPath?: string;
  backdropPath?: string;
  firstAirDate?: string;
  voteAverage?: number;
  seasons?: OverseerrSeasonInfo[];
  relatedVideos?: OverseerrRelatedVideo[];
  mediaInfo?: OverseerrMediaInfo;
}

// --- Overseerr Service Discovery (Radarr/Sonarr instances configured in Seerr) ---

export interface OverseerrServerInfo {
  id: number;
  name: string;
  is4k: boolean;
  isDefault: boolean;
  activeDirectory: string;
  activeProfileId: number;
  activeTags: number[];
}

export interface OverseerrProfile {
  id: number;
  name: string;
}

export interface OverseerrRootFolder {
  id: number;
  path: string;
  freeSpace: number;
  totalSpace: number;
}

export interface OverseerrTag {
  id: number;
  label: string;
}

export interface OverseerrServerDetails {
  server: OverseerrServerInfo;
  profiles: OverseerrProfile[];
  rootFolders: OverseerrRootFolder[];
  tags: OverseerrTag[];
}

export interface OverseerrTrendingResult extends OverseerrMediaResult {}

export interface OverseerrRequestCount {
  total: number;
  movie: number;
  tv: number;
  pending: number;
  approved: number;
  declined: number;
  processing: number;
  available: number;
}

// --- Overseerr Discover Customization (settings/discover sliders) ---

// Seerr's DiscoverSliderType enum (1-indexed). Kept as a const map + union
// rather than a TS enum so values stay plain numbers and we can reverse-map for
// labels. Mirrors server/constants/discover.ts in Overseerr/Jellyseerr.
export const DiscoverSliderType = {
  RECENTLY_ADDED: 1,
  RECENT_REQUESTS: 2,
  PLEX_WATCHLIST: 3,
  TRENDING: 4,
  POPULAR_MOVIES: 5,
  MOVIE_GENRES: 6,
  UPCOMING_MOVIES: 7,
  STUDIOS: 8,
  POPULAR_TV: 9,
  TV_GENRES: 10,
  UPCOMING_TV: 11,
  NETWORKS: 12,
  TMDB_MOVIE_KEYWORD: 13,
  TMDB_MOVIE_GENRE: 14,
  TMDB_TV_KEYWORD: 15,
  TMDB_TV_GENRE: 16,
  TMDB_SEARCH: 17,
  TMDB_STUDIO: 18,
  TMDB_NETWORK: 19,
  TMDB_MOVIE_STREAMING_SERVICES: 20,
  TMDB_TV_STREAMING_SERVICES: 21,
} as const;

export type DiscoverSliderTypeValue =
  (typeof DiscoverSliderType)[keyof typeof DiscoverSliderType];

// One entry from GET /settings/discover. Built-in sliders have isBuiltIn:true
// and null title/data (rendered by their type). Custom sliders have
// isBuiltIn:false, a user title, and a `data` payload — a TMDB id (keyword /
// genre / company / network / watch-provider) or a free-text query for
// TMDB_SEARCH.
export interface DiscoverSlider {
  id: number;
  type: DiscoverSliderTypeValue;
  order: number;
  isBuiltIn: boolean;
  enabled: boolean;
  title: string | null;
  data: string | null;
}

// One entry in the POST /settings/discover body. The full array is sent in the
// desired display order; the server derives each slider's `order` from its array
// index (any `order` field in the body is ignored), so we omit it. `id` matches
// an existing slider (update) or, when absent/0, creates a new custom slider.
export type DiscoverSliderInput = Pick<
  DiscoverSlider,
  "id" | "type" | "enabled" | "title" | "data"
>;

// POST /settings/discover/add and PUT /settings/discover/{id} body.
export interface DiscoverSliderCreate {
  title: string;
  type: DiscoverSliderTypeValue;
  data: string;
}

// --- Tautulli Types ---

export interface TautulliActivity {
  stream_count: string;
  stream_count_direct_play: number;
  stream_count_direct_stream: number;
  stream_count_transcode: number;
  total_bandwidth: number;
  wan_bandwidth: number;
  lan_bandwidth: number;
  sessions: TautulliSession[];
}

export interface TautulliSession {
  session_key: string;
  session_id: string;
  media_type: "movie" | "episode" | "track";
  title: string;
  parent_title: string; // show name for episodes
  grandparent_title: string; // show name for episodes
  full_title: string;
  // Season/episode numbers for media_type "episode". Tautulli serializes them
  // as strings; absent/"" for movies and tracks.
  parent_media_index?: string;
  media_index?: string;
  year: string;
  rating_key: string;
  parent_rating_key: string;
  grandparent_rating_key: string;
  thumb: string;
  parent_thumb: string;
  grandparent_thumb: string;
  state: "playing" | "paused" | "buffering";
  progress_percent: string;
  transcode_decision: "direct play" | "copy" | "transcode";
  video_resolution: string;
  stream_video_resolution: string;
  bandwidth: string;
  quality_profile: string;
  user: string;
  player: string;
  platform: string;
  product: string;
  duration: string;
  view_offset: string;
  ip_address: string;
  // --- Per-track transcode detail (get_activity returns all of these). ---
  // Decisions are "direct play" | "copy" (direct stream) | "transcode";
  // subtitle may also be "burn". Empty string when not applicable.
  video_decision: string;
  audio_decision: string;
  subtitle_decision: string;
  // Source codecs/resolution/channels vs. what's actually being streamed.
  video_codec: string;
  stream_video_codec: string;
  video_full_resolution: string;
  stream_video_full_resolution: string;
  audio_codec: string;
  stream_audio_codec: string;
  audio_channel_layout: string;
  stream_audio_channel_layout: string;
  subtitle_codec: string;
  subtitle_language: string;
  container: string;
  stream_container: string;
  // Bitrates are kbps as strings ("0"/"" when unknown).
  bitrate: string;
  stream_bitrate: string;
  video_bitrate: string;
  stream_video_bitrate: string;
  audio_bitrate: string;
  stream_audio_bitrate: string;
}

export interface TautulliHistoryItem {
  reference_id: number;
  row_id: number;
  id: number;
  date: number;
  started: number;
  stopped: number;
  duration: number;
  paused_counter: number;
  user: string;
  friendly_name: string;
  platform: string;
  player: string;
  full_title: string;
  title: string;
  parent_title: string;
  grandparent_title: string;
  year: number;
  media_type: "movie" | "episode" | "track";
  thumb: string;
  percent_complete: number;
  watched_status: number;
}

export interface TautulliHistoryResponse {
  response: {
    result: string;
    data: {
      draw: number;
      recordsTotal: number;
      recordsFiltered: number;
      data: TautulliHistoryItem[];
    };
  };
}

export interface TautulliLibraryStats {
  response: {
    result: string;
    data: {
      section_id: number;
      section_name: string;
      section_type: string;
      count: string;
      parent_count?: string;
      child_count?: string;
    }[];
  };
}

// Shared shape returned by Tautulli's get_plays_by_* chart endpoints: one
// `categories` axis (dates / weekdays / hours) and one series per media type.
export interface TautulliPlaysChart {
  categories: string[];
  series: { name: string; data: number[] }[];
}

// One row inside a get_home_stats group (e.g. a top user or top item).
export interface TautulliHomeStatRow {
  friendly_name?: string;
  user?: string;
  title?: string;
  total_plays?: number;
  total_duration?: number;
  user_id?: number;
  thumb?: string;
  user_thumb?: string;
}

// One get_home_stats group (top_users, top_movies, …) with its rows.
export interface TautulliHomeStat {
  stat_id: string;
  stat_title?: string;
  rows: TautulliHomeStatRow[];
}

// --- JellyStat Types ---
// JellyStat is a Jellyfin statistics server (analogous to Tautulli for Plex).
// Only the fields the app consumes are typed. JellyStat's backend is Postgres
// via node-postgres, which serializes `bigint` columns (Count, Plays,
// PlaybackDuration) as STRINGS — hence the `number | string` unions; callers
// coerce with Number(). Field names match the DB columns verbatim. Live now-
// playing comes from /proxy/getSessions, which passes the raw Jellyfin Sessions
// payload through unchanged, so those reuse JellyfinSession.

// One row from GET /stats/getPlaybackActivity (a jf_playback_activity row).
export interface JellystatActivityRow {
  Id: string;
  UserName?: string;
  NowPlayingItemName?: string;
  SeriesName?: string;
  SeasonId?: string;
  EpisodeId?: string;
  Client?: string;
  DeviceName?: string;
  RemoteEndPoint?: string;
  PlayMethod?: string;
  // Seconds of playback recorded for the session.
  PlaybackDuration?: number | string;
  // ISO timestamp the activity row was inserted.
  ActivityDateInserted?: string;
}

// Pagination envelope shared by JellyStat's paginated endpoints.
export interface JellystatPaginated<T> {
  current_page: number;
  pages: number;
  size: number;
  sort: string;
  desc: boolean;
  results: T[];
}

// One per-library bucket inside a getViews* stats row ({ count, duration }).
export interface JellystatViewBucket {
  count: number | string;
  duration?: number | string;
}

// One bucket row from getViewsOverTime / getViewsByDays / getViewsByHour. `Key`
// is the bucket label — a formatted date string ("Jun 03, 2026"), a full day
// name ("Monday"), or a numeric hour 0–23 (getViewsByHour returns it as a
// number, not a string). The remaining keys are library names mapping to their
// per-bucket counts. The index type spans both so callers coerce with
// String(Key) / Number(bucket.count).
export interface JellystatViewStat {
  Key: string | number;
  [bucket: string]: string | number | JellystatViewBucket;
}

export interface JellystatViewsResponse {
  libraries: { Id: string; Name: string }[];
  stats: JellystatViewStat[];
}

// One row from POST /stats/getMostActiveUsers.
export interface JellystatActiveUser {
  Plays: number | string;
  UserId: string;
  Name: string;
}

// --- Tracearr Types ---
// Read-only public API (/api/v1/public). Only the fields the app consumes are
// typed; see the upstream OpenAPI (routes/public.openapi.ts) for the full shape.

export type TracearrMediaType = "movie" | "episode" | "track" | "live" | "photo" | "unknown";
export type TracearrPlaybackState = "playing" | "paused" | "stopped";

// GET /streams → active playback sessions with codec/quality + summary.
export interface TracearrStream {
  id: string;
  serverId: string;
  serverName: string;
  username: string;
  userAvatarUrl: string | null;
  mediaTitle: string;
  mediaType: TracearrMediaType;
  showTitle: string | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  year: number | null;
  durationMs: number | null;
  state: TracearrPlaybackState;
  progressMs: number;
  startedAt: string;
  // posterUrl is a RELATIVE path (/api/v1/images/proxy?...) served without auth.
  thumbPath: string | null;
  posterUrl: string | null;
  // Stream quality / transcode signals.
  isTranscode: boolean | null;
  videoDecision: "directplay" | "copy" | "transcode" | null;
  audioDecision: "directplay" | "copy" | "transcode" | null;
  // DisplayValues — human-readable strings (e.g. "4K", "1080p").
  resolution: string | null;
  // DeviceInfo.
  device: string | null;
  player: string | null;
  product: string | null;
  platform: string | null;
}

export interface TracearrStreamSummary {
  total: number;
  transcodes: number;
  directStreams: number;
  directPlays: number;
  totalBitrate: string; // e.g. "45.2 Mbps"
}

export interface TracearrStreamsResponse {
  data: TracearrStream[];
  summary: TracearrStreamSummary;
}

// GET /history → paginated session history (grouped by unique play).
export interface TracearrSessionHistory {
  id: string;
  serverId: string;
  serverName: string;
  state: TracearrPlaybackState;
  mediaTitle: string;
  mediaType: TracearrMediaType;
  showTitle: string | null;
  seasonNumber: number | null;
  episodeNumber: number | null;
  year: number | null;
  durationMs: number | null;
  progressMs: number | null;
  totalDurationMs: number | null;
  startedAt: string;
  stoppedAt: string | null;
  watched: boolean;
  resolution: string | null;
  thumbPath: string | null;
  posterUrl: string | null;
  device: string | null;
  player: string | null;
  platform: string | null;
  user: {
    id: string;
    username: string;
    thumbUrl: string | null;
    avatarUrl: string | null;
  };
}

export interface TracearrHistoryResponse {
  data: TracearrSessionHistory[];
  meta: { total: number; page: number; pageSize: number };
}

// --- Prowlarr Types ---

export interface ProwlarrIndexer {
  id: number;
  name: string;
  protocol: "usenet" | "torrent";
  enable: boolean;
  priority: number;
  added: string;
  fields: { name: string; value: unknown }[];
  tags: number[];
  appProfileId: number;
}

export interface ProwlarrIndexerStatus {
  indexerId: number;
  disabledTill?: string;
  mostRecentFailure?: string;
  initialFailure?: string;
}

// Outcome of POST /indexer/test. A pass and a fail are both a result the user
// asked for, not a transport error (see testIndexer in services/prowlarr-api.ts).
export type ProwlarrIndexerTestResult =
  | { ok: true }
  // The server's reason(s) for the failure, joined.
  | { ok: false; error: string };

export interface ProwlarrSearchResult {
  guid: string;
  indexerId: number;
  indexer: string;
  title: string;
  size: number;
  publishDate: string;
  categories: { id: number; name: string }[];
  downloadUrl?: string;
  magnetUrl?: string;
  infoUrl?: string;
  seeders?: number;
  leechers?: number;
  protocol: "usenet" | "torrent";
  age: number;
  ageMinutes: number;
}

export interface ProwlarrIndexerStats {
  indexers: {
    indexerId: number;
    indexerName: string;
    averageResponseTime: number;
    numberOfQueries: number;
    numberOfGrabs: number;
    numberOfFailures: number;
  }[];
}

// --- Jackett Types ---

// Parsed from the Torznab meta endpoint (t=indexers&configured=true), which is
// the only indexer listing that works with just the apikey (the /indexers REST
// route needs the admin-password cookie). XML — parsed in services/jackett-api.ts.
export interface JackettIndexer {
  id: string;
  name: string;
  // Jackett reports "public" | "private" | "semi-private"; kept as string so an
  // upstream addition doesn't break parsing.
  type: string;
  configured: boolean;
  description?: string;
}

// One release row from the JSON results endpoint. Field names are Jackett's
// PascalCase, verbatim — do not camelCase these.
export interface JackettRelease {
  Guid: string;
  Title: string;
  Tracker: string;
  TrackerId: string;
  CategoryDesc: string | null;
  PublishDate: string;
  Size: number | null;
  Seeders: number | null;
  Peers: number | null;
  Grabs: number | null;
  // Jackett-proxied .torrent download URL (apikey embedded).
  Link: string | null;
  MagnetUri: string | null;
  // Tracker details page.
  Details: string | null;
}

// Per-indexer status attached to a JSON search response.
export interface JackettIndexerResult {
  ID: string;
  Name: string;
  Status: number;
  Results: number;
  Error: string | null;
  // Milliseconds the tracker took to answer. Present on modern Jackett builds.
  ElapsedTime?: number;
}

// Outcome of the per-indexer test in services/jackett-api.ts — an empty-term
// browse, mirroring what Jackett's own (cookie-authed) test endpoint runs.
export interface JackettIndexerTestResult {
  ok: boolean;
  results: number;
  elapsedMs?: number;
  error?: string;
}

export interface JackettResultsResponse {
  Results: JackettRelease[];
  Indexers: JackettIndexerResult[];
}

// --- Plex Types ---

export interface PlexLibrary {
  key: string;
  title: string;
  type: "movie" | "show" | "artist" | "photo";
  scanner: string;
  count?: number;
}

export interface PlexLibrariesResponse {
  MediaContainer: {
    Directory: PlexLibrary[];
  };
}

export interface PlexMediaItem {
  ratingKey: string;
  // Container items (show, season, artist, album) point this at their
  // `/children` listing; leaf items at their own metadata path.
  key: string;
  type:
    | "movie"
    | "show"
    | "season"
    | "episode"
    | "artist"
    | "album"
    | "track"
    | "photo";
  title: string;
  parentTitle?: string;
  grandparentTitle?: string;
  parentRatingKey?: string;
  grandparentRatingKey?: string;
  // Episodes: index = episode, parentIndex = season. Seasons: index = season.
  // Tracks: index = track number.
  index?: number;
  parentIndex?: number;
  summary?: string;
  tagline?: string;
  year?: number;
  originallyAvailableAt?: string;
  contentRating?: string;
  studio?: string;
  thumb?: string;
  art?: string;
  parentThumb?: string;
  grandparentThumb?: string;
  duration?: number;
  addedAt: number;
  updatedAt?: number;
  viewCount?: number;
  viewOffset?: number;
  lastViewedAt?: number;
  // Shows: childCount = seasons. Shows and seasons: leafCount = episodes.
  childCount?: number;
  leafCount?: number;
  viewedLeafCount?: number;
  rating?: number;
  audienceRating?: number;
  // Only on the full /library/metadata/{ratingKey} response.
  Genre?: { tag: string }[];
  Media?: PlexMedia[];
}

export interface PlexMedia {
  id: number;
  duration: number;
  bitrate: number;
  videoResolution: string;
  videoCodec: string;
  audioCodec: string;
  container: string;
}

export interface PlexMediaContainer<T> {
  MediaContainer: {
    // Items in this response. When paginated, totalSize is the full count.
    size: number;
    totalSize?: number;
    Metadata?: T[];
  };
}

export interface PlexIdentityResponse {
  MediaContainer: {
    machineIdentifier?: string;
    version?: string;
  };
}

// --- Session media tree (/status/sessions only) ---
//
// A session's authoritative play decision lives HERE, not on TranscodeSession:
// Plex stamps a `decision` on each Stream of the selected Media > Part and
// omits it entirely when that stream is being played as-is. See
// `plexPlayDecision` in lib/now-playing-stream.ts.
//
// These are separate from the library-item `PlexMedia` above because the
// session flavor carries the Part/Stream tree that flavor never has.
//
// The shapes are JSON — services/plex-api.ts sends `Accept: application/json`,
// so `selected`/`live` are booleans and `streamType` is a number. The extra
// `number | string` members only absorb XML-shaped payloads from proxies.
export interface PlexSessionStream {
  streamType?: number | string; // 1 = video, 2 = audio, 3 = subtitle
  selected?: boolean | number | string;
  // Absent means this stream is direct-played. "burn" is subtitle burn-in.
  decision?: "copy" | "transcode" | "burn";
  // "direct" | "segments-video" | … — delivery shape only. NOT a play decision:
  // a transcoded stream can still be location="direct".
  location?: string;
  codec?: string;
  displayTitle?: string;
}

export interface PlexSessionPart {
  selected?: boolean | number | string;
  decision?: "directplay" | "copy" | "transcode";
  container?: string;
  Stream?: PlexSessionStream[];
}

export interface PlexSessionMedia {
  selected?: boolean | number | string;
  container?: string;
  videoResolution?: string;
  Part?: PlexSessionPart[];
}

export interface PlexSession {
  sessionKey: string;
  ratingKey: string;
  type: "movie" | "episode" | "track";
  title: string;
  parentTitle?: string;
  grandparentTitle?: string;
  // Episode numbering (episodes only): index = episode, parentIndex = season.
  index?: number;
  parentIndex?: number;
  thumb?: string;
  grandparentThumb?: string;
  year?: number;
  duration: number;
  viewOffset: number;
  Player: {
    title: string;
    platform: string;
    state: "playing" | "paused" | "buffering";
    local: boolean;
    address: string;
  };
  Session: {
    id: string;
    bandwidth: number;
    location: "lan" | "wan";
  };
  Media?: PlexSessionMedia[];
  // Live TV / DVR session. Plex leaves the per-Stream decisions stale on these,
  // so the decision has to come off TranscodeSession instead (Tautulli applies
  // the same override — plexpy/pmsconnect.py, "Overrides for live sessions").
  live?: boolean | number | string;
  // Present whenever the client opened a transcode decision session — which is
  // NOT the same as transcoding: a container remux carries a full
  // TranscodeSession with videoDecision/audioDecision both "copy". Never test
  // for its mere presence.
  //
  // Every field is optional: a music track's TranscodeSession has no
  // videoDecision at all. And the spelling is Plex's own "directplay", one
  // word — "direct play" with a space is TAUTULLI's vocabulary, which Tautulli
  // rewrites itself (pmsconnect.py: `.replace('directplay', 'direct play')`),
  // so it must never be compared against raw Plex data.
  TranscodeSession?: {
    videoDecision?: "directplay" | "copy" | "transcode";
    audioDecision?: "directplay" | "copy" | "transcode";
    subtitleDecision?: "directplay" | "copy" | "transcode" | "burn";
    throttled?: boolean | number | string;
    complete?: boolean | number | string;
    context?: string;
    progress?: number;
    speed?: number;
  };
  User: {
    id: number;
    title: string;
    thumb?: string;
  };
}

export interface PlexSessionsResponse {
  MediaContainer: {
    size: number;
    Metadata?: PlexSession[];
  };
}

// --- Jellyfin Types ---

export interface JellyfinUser {
  Id: string;
  Name: string;
  Policy?: {
    IsAdministrator?: boolean;
    IsDisabled?: boolean;
  };
}

export type JellyfinCollectionType =
  | "movies"
  | "tvshows"
  | "music"
  | "musicvideos"
  | "homevideos"
  | "boxsets"
  | "books"
  | "playlists"
  | "livetv"
  | "mixed"
  | string;

export interface JellyfinLibrary {
  Id: string;
  Name: string;
  CollectionType?: JellyfinCollectionType;
  ImageTags?: { Primary?: string };
}

export interface JellyfinUserData {
  PlayedPercentage?: number;
  PlaybackPositionTicks?: number;
  PlayCount?: number;
  IsFavorite?: boolean;
  Played?: boolean;
  LastPlayedDate?: string;
}

export type JellyfinItemType =
  | "Movie"
  | "Series"
  | "Season"
  | "Episode"
  | "Audio"
  | "MusicAlbum"
  | "MusicArtist"
  | "BoxSet"
  | "CollectionFolder"
  | "Folder"
  | string;

export interface JellyfinItem {
  Id: string;
  Name: string;
  Type: JellyfinItemType;
  SeriesId?: string;
  SeriesName?: string;
  SeasonId?: string;
  SeasonName?: string;
  ParentIndexNumber?: number;
  IndexNumber?: number;
  ProductionYear?: number;
  PremiereDate?: string;
  DateCreated?: string;
  RunTimeTicks?: number;
  Overview?: string;
  CommunityRating?: number;
  ImageTags?: {
    Primary?: string;
    Backdrop?: string;
    Thumb?: string;
    Logo?: string;
  };
  BackdropImageTags?: string[];
  ParentBackdropImageTags?: string[];
  ParentBackdropItemId?: string;
  SeriesPrimaryImageTag?: string;
  ParentThumbImageTag?: string;
  ParentThumbItemId?: string;
  UserData?: JellyfinUserData;
}

export interface JellyfinItemsResponse {
  Items: JellyfinItem[];
  TotalRecordCount: number;
}

export interface JellyfinTranscodingInfo {
  AudioCodec?: string;
  VideoCodec?: string;
  Container?: string;
  IsVideoDirect?: boolean;
  IsAudioDirect?: boolean;
  Bitrate?: number;
  Framerate?: number;
  CompletionPercentage?: number;
  Width?: number;
  Height?: number;
  TranscodeReasons?: string[];
}

export interface JellyfinPlayState {
  PositionTicks?: number;
  CanSeek?: boolean;
  IsPaused?: boolean;
  IsMuted?: boolean;
  PlayMethod?: "Transcode" | "DirectStream" | "DirectPlay";
  RepeatMode?: string;
}

export interface JellyfinSession {
  Id: string;
  // The server's SystemId, stamped on every session (Emby's SessionInfo has it
  // too). Id is only unique per server, so this scopes it (#460).
  ServerId?: string;
  UserId?: string;
  UserName?: string;
  Client: string;
  DeviceName: string;
  DeviceId?: string;
  ApplicationVersion?: string;
  RemoteEndPoint?: string;
  IsActive?: boolean;
  NowPlayingItem?: JellyfinItem;
  PlayState?: JellyfinPlayState;
  TranscodingInfo?: JellyfinTranscodingInfo;
}

// Emby and Jellyfin return identical wire shapes, so the shared media-server
// layer (services/jellyfin-api.ts, the hooks factory, the screen/widget) reads
// these under service-neutral names. Aliases, not new interfaces — one set of
// types serves both.
export type MediaServerUser = JellyfinUser;
export type MediaServerLibrary = JellyfinLibrary;
export type MediaServerItem = JellyfinItem;
export type MediaServerItemsResponse = JellyfinItemsResponse;
export type MediaServerSession = JellyfinSession;

// --- Glances Types ---

export interface GlancesCpu {
  // Only `total` is guaranteed across platforms — Glances computes it itself.
  // The rest depend on the host OS: macOS/Windows omit `iowait`, and some
  // older builds/proxies may drop other fields too.
  total: number;
  user?: number;
  system?: number;
  idle?: number;
  iowait?: number;
  cpucore?: number;
}

export interface GlancesMem {
  total: number;
  used: number;
  free: number;
  available?: number;
  percent: number;
  cached?: number;
  buffers?: number;
}

export interface GlancesFsItem {
  device_name: string;
  mnt_point: string;
  fs_type: string;
  size: number;
  used: number;
  free: number;
  percent: number;
}

export interface GlancesPerCpuItem {
  cpu_number: number;
  total: number;
  user?: number;
  system?: number;
  idle?: number;
}

export interface GlancesLoad {
  min1: number;
  min5: number;
  min15: number;
  cpucore: number;
}

export interface GlancesDiskIOItem {
  // Kernel device name (psutil's perdisk key), e.g. "sdd", "nvme0n1", "md1".
  // Partitions ("sdd1") appear alongside their whole disk, which already
  // aggregates them — see diskIoRateMap in services/glances-api.ts.
  disk_name: string;
  // Deltas since the last sample, so rate = bytes / time_since_update. The
  // diskio plugin marks these `rate: True`, which makes Glances v4 also ship
  // the pre-computed *_rate_per_sec fields; prefer those when present.
  read_bytes: number;
  write_bytes: number;
  read_bytes_rate_per_sec?: number | null;
  write_bytes_rate_per_sec?: number | null;
  read_count: number;
  write_count: number;
  time_since_update: number;
}

export interface GlancesNetItem {
  interface_name: string;
  // Optional human alias configured in Glances; prefer it for display.
  alias?: string | null;
  is_up?: boolean;
  // bytes_recv/bytes_sent are the deltas since the last sample (same as the
  // diskio plugin), so rate = bytes / time_since_update. Glances v4 also ships
  // the pre-computed *_rate_per_sec fields; prefer those when present.
  bytes_recv: number;
  bytes_sent: number;
  bytes_all?: number;
  bytes_recv_rate_per_sec?: number | null;
  bytes_sent_rate_per_sec?: number | null;
  // Max link speed in bits/sec (0 when the OS can't report it).
  speed?: number;
  time_since_update: number;
}

export interface GlancesTemperature {
  label: string;
  value: number;
  warning?: number | null;
  critical?: number | null;
}

export interface GlancesGpuItem {
  key: string;
  gpu_id: string;
  name: string;
  // mem is VRAM utilization percent (used / total * 100), not absolute bytes —
  // Glances doesn't expose absolute VRAM via the GPU plugin. proc is GPU
  // compute utilization percent. Both may be null on backends that can't
  // report them (e.g. some AMD/Intel/ARM cards lack fan_speed/temperature).
  mem: number | null;
  proc: number | null;
  temperature: number | null;
  fan_speed: number | null;
}

export interface GlancesContainerItem {
  id: string;
  name: string;
  // One of: running, paused, created, restarting, removing, exited, dead, and
  // (when a Docker healthcheck is configured) healthy/unhealthy/starting.
  status: string;
  // Docker reports image as a single-element list of comma-joined tags; Podman
  // and some builds send a plain string. Normalize at render time.
  image?: string | string[];
  cpu_percent?: number | null;
  memory_usage?: number | null;
  memory_limit?: number | null;
  uptime?: string;
  engine?: string;
}

// --- Bazarr Types ---

export interface BazarrMissingSubtitle {
  name: string; // language name
  code2: string;
  code3: string;
  hi: boolean;
  forced: boolean;
}

export interface BazarrWantedMovie {
  radarrId: number;
  title: string;
  missing_subtitles: BazarrMissingSubtitle[];
  sceneName?: string;
  tags?: string[];
  poster?: string;
  year?: string;
  hearing_impaired?: boolean;
}

export interface BazarrWantedEpisode {
  sonarrSeriesId: number;
  sonarrEpisodeId: number;
  seriesTitle: string;
  episodeTitle: string;
  episode_number: string; // e.g. "1x01"
  missing_subtitles: BazarrMissingSubtitle[];
  sceneName?: string;
  tags?: string[];
  hearing_impaired?: boolean;
}

export interface BazarrWantedResponse<T> {
  data: T[];
  total: number;
}

export type BazarrWantedMoviesResponse = BazarrWantedResponse<BazarrWantedMovie>;
export type BazarrWantedEpisodesResponse = BazarrWantedResponse<BazarrWantedEpisode>;

export interface BazarrHistoryItem {
  // 0 Delete, 1 Download, 2 Manual, 3 Upgrade, 4 Upload, 5 Sync,
  // 6 Translated, 7 Extracted (Bazarr's HistoryAction enum).
  action: number;
  // Humanised by Bazarr ("2 hours ago"); see parsed_timestamp.
  timestamp: string;
  // strftime("%x %X") in the server's locale, e.g. "10/09/26 14:22:05".
  parsed_timestamp?: string;
  description: string;
  language?: { name: string; code2: string; code3?: string; forced?: boolean; hi?: boolean };
  provider?: string;
  // "93.33%".
  score?: string;
  subs_id?: string;
  title?: string;
  seriesTitle?: string;
  episodeTitle?: string;
  // "1x02".
  episode_number?: string;
  subtitles_path?: string;
  radarrId?: number;
  sonarrSeriesId?: number;
  sonarrEpisodeId?: number;
  upgradable?: boolean;
  blacklisted?: boolean;
  matches?: string[];
  dont_matches?: string[];
}

export interface BazarrHistoryResponse {
  data: BazarrHistoryItem[];
  total: number;
}

// A language as Bazarr reports it (audio tracks, missing subtitles).
export interface BazarrLanguage {
  name: string;
  code2: string;
  code3: string;
}

// One subtitle Bazarr knows about for a movie or episode.
export interface BazarrSubtitle extends BazarrLanguage {
  // External file path, already path-mapped for Bazarr; null for a track
  // embedded in the video file.
  path: string | null;
  forced: boolean;
  hi: boolean;
  file_size?: number | null;
  // Stream index of an embedded track.
  embedded_track_id?: number | null;
  // Bazarr's subtitle row id (1.6+): `subtitles_id` for extract/translate.
  id?: number | null;
}

interface BazarrMediaItem {
  title: string;
  path: string;
  profileId: number | null;
  monitored?: boolean;
  sceneName?: string | null;
  audio_language: BazarrLanguage[];
  subtitles: BazarrSubtitle[];
  missing_subtitles: BazarrMissingSubtitle[];
}

export interface BazarrMovie extends BazarrMediaItem {
  radarrId: number;
  year?: string;
  poster?: string | null;
  tags?: string[];
}

export interface BazarrEpisode extends BazarrMediaItem {
  sonarrSeriesId: number;
  sonarrEpisodeId: number;
  season: number;
  episode: number;
}

export interface BazarrSeries {
  sonarrSeriesId: number;
  title: string;
  year?: string;
  path: string;
  profileId: number | null;
  poster?: string | null;
  audio_language: BazarrLanguage[];
  episodeFileCount: number;
  // Episodes with at least one missing subtitle.
  episodeMissingCount: number;
  ended?: boolean;
  monitored?: boolean;
  tags?: string[];
}

export interface BazarrListResponse<T> {
  data: T[];
  total?: number;
}

export interface BazarrLanguageProfileItem {
  id: number;
  language: string; // code2
  forced: "True" | "False";
  hi: "True" | "False";
  audio_exclude?: "True" | "False";
  // "Only include if matching audio" (newer Bazarr).
  audio_only_include?: "True" | "False";
}

export interface BazarrLanguageProfile {
  profileId: number;
  name: string;
  cutoff: number | null;
  items: BazarrLanguageProfileItem[];
}

export interface BazarrSystemStatus {
  bazarr_version: string;
}

// A background job from /system/jobs (Bazarr 1.5.6+).
export interface BazarrJob {
  job_id: number;
  job_name: string;
  status: "pending" | "running" | "failed" | "completed";
  progress_value?: number;
  progress_max?: number;
  progress_message?: string;
}

// One manual-search candidate from /providers/movies|episodes.
export interface BazarrSubtitleResult {
  provider: string;
  // Opaque token; send back verbatim to download this result.
  subtitle: string;
  language: string; // code2
  forced: string; // "True" / "False"
  hearing_impaired: string; // "True" / "False"
  original_format?: string;
  release_info: string[];
  matches: string[];
  dont_matches: string[];
  score: number;
  orig_score?: number;
  score_without_hash?: number;
  uploader?: string | null;
  url?: string | null;
}

// --- unRAID Types ---
// App-shaped views over the official GraphQL API (services/unraid-api.ts maps
// the raw schema shapes into these). BigInt schema fields arrive as strings —
// the mappers coerce them to numbers before they reach these types.

export interface UnraidContainer {
  id: string;
  // First names[] entry with the leading "/" stripped.
  name: string;
  image: string;
  // ContainerState enum from the schema, e.g. "RUNNING" / "EXITED" / "PAUSED".
  state: string;
  // Human string from Docker, e.g. "Up 3 days".
  status: string;
  autoStart: boolean;
  isUpdateAvailable?: boolean;
  isOrphaned?: boolean;
}

// All storage sizes below are normalized to bytes by the API adapter.
export interface UnraidCapacity {
  free: number;
  used: number;
  total: number;
}

export interface UnraidArrayDisk {
  idx: number;
  // "parity", "disk1", "cache", or a named-pool member.
  name: string;
  device?: string;
  size: number;
  // ArrayDiskStatus, e.g. "DISK_OK".
  status: string;
  // ArrayDiskType: DATA | PARITY | CACHE | FLASH.
  type: string;
  temp?: number | null;
  rotational?: boolean;
  isSpinning?: boolean;
  // Filesystem fields are null for parity disks (no filesystem).
  fsSize?: number | null;
  fsFree?: number | null;
  fsUsed?: number | null;
  fsType?: string | null;
}

export interface UnraidPhysicalDisk {
  id: string;
  device: string;
  name: string;
  vendor?: string;
  size: number;
  serialNum?: string;
  temperature?: number | null;
  smartStatus?: string;
  isSpinning?: boolean;
  interfaceType?: string;
}

export interface UnraidPool {
  name: string;
  disks: UnraidArrayDisk[];
}

export interface UnraidParityCheck {
  running: boolean;
  progress?: number | null;
  speed?: string | null;
  errors?: number | null;
}

// The grouped storage view the disks screen renders: unRAID's array plus the
// Pool / Unassigned grouping computed in groupUnraidStorage().
export interface UnraidStorage {
  // ArrayState, e.g. "STARTED" / "STOPPED".
  arrayState: string;
  capacity: UnraidCapacity;
  parityCheck: UnraidParityCheck | null;
  parities: UnraidArrayDisk[];
  dataDisks: UnraidArrayDisk[];
  pools: UnraidPool[];
  unassigned: UnraidPhysicalDisk[];
}

// --- Autobrr Types ---
// Wire shapes verified against autobrr's web/src/types/*.d.ts (snake_case JSON).

export interface AutobrrReleaseStats {
  total_count: number;
  filtered_count: number;
  filter_rejected_count: number;
  push_approved_count: number;
  push_rejected_count: number;
  push_error_count: number;
}

// ReleaseActionStatus.status values (domain.ReleasePushStatus).
export type AutobrrPushStatus = "PUSH_APPROVED" | "PUSH_REJECTED" | "PUSH_ERROR" | "PENDING";

export interface AutobrrActionStatus {
  id: number;
  status: AutobrrPushStatus | string;
  action: string;
  action_id: number;
  type: string;
  client: string;
  filter: string;
  rejections: string[];
  timestamp: string;
}

export interface AutobrrRelease {
  id: number;
  filter_status: string;
  rejections: string[];
  indexer: { id: number; name: string; identifier: string };
  filter: string;
  protocol: string;
  name: string;
  title: string;
  size: number;
  info_url: string;
  timestamp: string;
  // Empty when the release matched no filter action (filtered-only entry).
  action_status: AutobrrActionStatus[];
}

export interface AutobrrFindReleasesResponse {
  data: AutobrrRelease[];
  next_cursor: number;
  count: number;
}

export interface AutobrrFilter {
  id: number;
  name: string;
  enabled: boolean;
}

export interface AutobrrIrcChannel {
  id: number;
  enabled: boolean;
  name: string;
  monitoring: boolean;
  state?: string;
}

export interface AutobrrIrcNetwork {
  id: number;
  name: string;
  enabled: boolean;
  server: string;
  port: number;
  nick: string;
  connected: boolean;
  connected_since: string;
  channels: AutobrrIrcChannel[];
  connection_errors: string[];
  healthy: boolean;
}

// --- Cleanuparr Types ---
// Wire shapes verified against Cleanuparr's C# DTOs. MVC serializes camelCase
// property names but PascalCase enum STRING values (JsonStringEnumConverter
// with no naming policy) — so breakdown keys and enum-typed fields arrive as
// "StalledStrike" / "Warning" style names. Zero-activity breakdown keys are
// omitted entirely, never sent as 0.

export interface CleanuparrJobTypeStats {
  total: number;
  completed: number;
  failed: number;
  lastRunAt?: string;
  nextRunAt?: string;
}

export interface CleanuparrClientHealth {
  id: string;
  name: string;
  type: string;
  isHealthy: boolean;
  lastChecked: string;
  responseTimeMs?: number;
  errorMessage?: string | null;
}

export interface CleanuparrStats {
  events: {
    total: number;
    byType: Record<string, number>;
    bySeverity: Record<string, number>;
  };
  strikes: {
    total: number;
    byType: Record<string, number>;
    recovered: number;
  };
  removals: {
    total: number;
    byReason: Record<string, number>;
  };
  cleaned: {
    total: number;
    byReason: Record<string, number>;
  };
  searches: {
    total: number;
    completed: number;
    failed: number;
    grabbed: number;
    byReason: Record<string, number>;
  };
  jobs: {
    total: number;
    completed: number;
    failed: number;
    byType: Record<string, CleanuparrJobTypeStats>;
  };
  health: {
    downloadClients: CleanuparrClientHealth[];
    arrInstances: CleanuparrClientHealth[];
  };
  timeframeHours: number;
  generatedAt: string;
}

// JobType enum names — also the path segment for POST /api/jobs/{jobType}/trigger.
export type CleanuparrJobType =
  | "QueueCleaner"
  | "MalwareBlocker"
  | "DownloadCleaner"
  | "BlacklistSynchronizer"
  | "Seeker"
  | "CustomFormatScoreSyncer";

export interface CleanuparrJob {
  name: string;
  status: string;
  schedule: string;
  nextRunTime?: string | null;
  previousRunTime?: string | null;
  jobType: CleanuparrJobType | string;
}

export type CleanuparrEventSeverity = "Test" | "Information" | "Warning" | "Important" | "Error";

export interface CleanuparrEvent {
  id: string;
  timestamp: string;
  eventType: string;
  message: string;
  severity: CleanuparrEventSeverity | string;
  isDryRun: boolean;
  itemTitle?: string | null;
  strikeCount?: number | null;
}

export interface CleanuparrPaginatedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

// --- NZBHydra2 Types ---
//
// Wire shapes read off theotherp/nzbhydra2@master. There is no OpenAPI spec
// (springdoc is commented out in core/pom.xml) and the GitHub wiki is stale in
// several places, so these come from the Java DTOs; Jackson serializes them
// camelCase.

// NZBHydra2 emits THREE shapes for the same timestamp field: a raw number
// (epoch SECONDS), a numeric string, and an ISO-8601 string — its own Angular
// UI parses all three (parseAppTimestamp in indexer-statuses-controller.js).
// Never read one directly; run it through parseHydraTimestamp() in
// lib/nzbhydra2-normalize.ts.
export type Nzbhydra2Timestamp = number | string | null;

// Every newznab JSON attribute holder upstream is declared
// @JsonProperty("@attributes"), but the GraalVM native build (which BOTH
// mainstream Docker images ship) loses that rename and emits the bare field
// name `attributes`. Both spellings are live in the wild, so every holder is
// typed with both and read through hydraHolder() in lib/nzbhydra2-normalize.ts.
export interface Nzbhydra2AttrHolder<T> {
  "@attributes"?: T;
  attributes?: T;
}

// GET /api?t=caps&o=json. Only the parts we render are typed.
export interface Nzbhydra2Caps {
  server?: Nzbhydra2AttrHolder<{
      // The NZBHydra2 version string (UpdateManager.getCurrentVersionString()).
      appversion?: string;
      // The newznab API version, not the app version.
      version?: string;
      title?: string;
      url?: string;
      image?: string;
      email?: string;
    }>;
  limits?: Nzbhydra2AttrHolder<Record<string, string>>;
  searching?: Record<string, unknown>;
  categories?: { category?: unknown[] };
}

// The newznab error envelope. Every /api failure — wrong key included — comes
// back as HTTP 200 carrying this, because ExternalApi's @ExceptionHandler
// returns a NewznabXmlError whose default status is 200.
export interface Nzbhydra2ApiError {
  code?: string;
  description?: string;
}

export type Nzbhydra2IndexerState =
  | "ENABLED"
  | "DISABLED_SYSTEM_TEMPORARY"
  | "DISABLED_SYSTEM"
  | "DISABLED_USER";

// POST /api/stats/indexers answers with a BARE ARRAY of these. There is no
// envelope and no numeric id, so `indexer` (the display name) is the identity.
export interface Nzbhydra2IndexerStatus {
  indexer: string;
  state: Nzbhydra2IndexerState | string;
  // Consecutive-failure backoff level.
  level: number;
  disabledUntil: Nzbhydra2Timestamp;
  lastError: string | null;
  apiResetTime: Nzbhydra2Timestamp;
  downloadResetTime: Nzbhydra2Timestamp;
  apiHits: number | null;
  apiHitLimit: number | null;
  downloadHits: number | null;
  downloadHitLimit: number | null;
  // "YYYY-MM-DD" or the literal string "Lifetime".
  vipExpirationDate: string | null;
}

// POST /api/stats body is { apikey, request: StatsRequest }. ALWAYS send an
// explicit request: omit it and upstream's no-arg ApiStatsRequest constructor
// turns nearly every flag on, and the whole calculation is aborted at 30s.
// Fields left undefined stay false (StatsRequest's own no-arg ctor). `after`
// and `before` are Instants — send ISO-8601.
export interface Nzbhydra2StatsRequest {
  after?: string;
  before?: string;
  includeDisabled?: boolean;
  indexerApiAccessStats?: boolean;
  // NAMING MISMATCH: this REQUEST flag populates the `indexerScores` RESPONSE
  // field, not one named after the flag.
  avgIndexerUniquenessScore?: boolean;
  avgResponseTimes?: boolean;
  indexerDownloadShares?: boolean;
  downloadsPerDayOfWeek?: boolean;
  downloadsPerHourOfDay?: boolean;
  searchesPerDayOfWeek?: boolean;
  searchesPerHourOfDay?: boolean;
  downloadsPerAgeStats?: boolean;
  successfulDownloadsPerIndexer?: boolean;
  downloadSharesPerUser?: boolean;
  downloadSharesPerIp?: boolean;
  searchSharesPerUser?: boolean;
  searchSharesPerIp?: boolean;
  userAgentSearchShares?: boolean;
  userAgentDownloadShares?: boolean;
}

export interface Nzbhydra2IndexerApiAccessStat {
  indexerName: string;
  percentSuccessful: number | null;
  percentConnectionError: number | null;
  averageAccessesPerDay: number | null;
}

export interface Nzbhydra2IndexerScore {
  indexerName: string;
  averageUniquenessScore: number | null;
  involvedSearches: number;
  uniqueDownloads: number;
}

// Note the field name on this one only: `indexer`, not `indexerName`.
export interface Nzbhydra2AvgResponseTime {
  indexer: string;
  avgResponseTime: number;
  delta: number;
}

export interface Nzbhydra2DownloadShare {
  indexerName: string;
  total: number;
  share: number;
}

export interface Nzbhydra2SuccessfulDownloadsPerIndexer {
  indexerName: string;
  countAll: number;
  countSuccessful: number;
  countError: number;
  percentSuccessful: number | null;
}

// Every array is optional AND nullable: a section is only populated when its
// request flag was set, and upstream leaves the rest null.
export interface Nzbhydra2StatsResponse {
  after?: Nzbhydra2Timestamp;
  before?: Nzbhydra2Timestamp;
  indexerApiAccessStats?: Nzbhydra2IndexerApiAccessStat[] | null;
  // Populated by the avgIndexerUniquenessScore request flag.
  indexerScores?: Nzbhydra2IndexerScore[] | null;
  avgResponseTimes?: Nzbhydra2AvgResponseTime[] | null;
  indexerDownloadShares?: Nzbhydra2DownloadShare[] | null;
  successfulDownloadsPerIndexer?: Nzbhydra2SuccessfulDownloadsPerIndexer[] | null;
  // Always populated, whatever flags were requested.
  numberOfConfiguredIndexers?: number;
  numberOfEnabledIndexers?: number;
}

// POST /api/history/{searches,downloads} body is { apikey, request }.
export interface Nzbhydra2HistoryRequest {
  distinct: boolean;
  onlyCurrentUser: boolean;
  // ONE-based. Don't confuse it with Nzbhydra2HistoryPage.number, which is
  // zero-based.
  page: number;
  limit: number;
  filterModel: Record<string, unknown>;
  // sortMode 1 is ASC; upstream treats EVERY other value (0 included) as DESC.
  // sortModel is mandatory — History.getHistory dereferences it unconditionally
  // one line after its own null guard, so omitting it is a 500.
  sortModel: { column: string; sortMode: 0 | 1 | 2 };
}

// Spring's Page<T> envelope. `number` is the ZERO-based index of the page just
// returned while the request's `page` is one-based, so the next request page is
// `number + 2`.
export interface Nzbhydra2HistoryPage<T> {
  content: T[];
  last: boolean;
  first: boolean;
  totalElements: number;
  totalPages: number;
  numberOfElements: number;
  number: number;
  size: number;
}

export interface Nzbhydra2SearchHistoryRow {
  id: number;
  source: "API" | "INTERNAL" | string;
  searchType: "SEARCH" | "TVSEARCH" | "MOVIE" | "BOOK" | string;
  time: Nzbhydra2Timestamp;
  identifiers: unknown[];
  categoryName: string | null;
  query: string | null;
  season: number | null;
  episode: string | null;
  title: string | null;
  author: string | null;
  username: string | null;
  ip: string | null;
  userAgent: string | null;
}

export type Nzbhydra2DownloadStatus =
  | "NONE"
  | "REQUESTED"
  | "INTERNAL_ERROR"
  | "NZB_DOWNLOAD_SUCCESSFUL"
  | "NZB_DOWNLOAD_ERROR"
  | "NZB_ADDED"
  | "NZB_NOT_ADDED"
  | "NZB_ADD_ERROR"
  | "NZB_ADD_REJECTED"
  | "CONTENT_DOWNLOAD_SUCCESSFUL"
  | "CONTENT_DOWNLOAD_ERROR"
  | "CONTENT_DOWNLOAD_WARNING";

export interface Nzbhydra2DownloadHistoryRow {
  id: number;
  // Nullable: purging a search result leaves its download row behind.
  searchResult: {
    id: number | string;
    indexer: { id: number; name: string } | null;
    firstFound: Nzbhydra2Timestamp;
    title: string | null;
    indexerGuid: string | null;
    link: string | null;
    details: string | null;
    downloadType: "NZB" | "TORRENT" | string;
    pubDate: Nzbhydra2Timestamp;
  } | null;
  nzbAccessType: string | null;
  accessSource: "INTERNAL" | "API" | string;
  time: Nzbhydra2Timestamp;
  status: Nzbhydra2DownloadStatus | string;
  error: string | null;
  username: string | null;
  ip: string | null;
  userAgent: string | null;
  // Age of the release in days at download time.
  age: number | null;
  externalId: string | null;
}

// --- NZBHydra2 newznab search ---
//
// Passthrough of whatever the upstream indexer emitted, normalized only loosely
// by Hydra — so every field is optional and a missing enclosure or attr array
// must degrade to a row rather than crash the list.

export type Nzbhydra2SearchItemAttr = Nzbhydra2AttrHolder<{
  name?: string;
  value?: string | number;
}>;

export interface Nzbhydra2SearchItem {
  title?: string;
  guid?: string;
  id?: string;
  // Self-authenticating grab link built by Hydra's DownloadUrlBuilder:
  // <hydraBaseUrl>/getnzb/api/<searchResultId>?apikey=<install key>.
  link?: string;
  pubDate?: string;
  comments?: string;
  description?: string;
  category?: string;
  enclosure?: Nzbhydra2AttrHolder<{
    url?: string;
    length?: string | number;
    type?: string;
  }>;
  // The upstream indexer's newznab attributes plus Hydra's own
  // hydraIndexerName / hydraIndexerHost / hydraIndexerScore.
  attr?: Nzbhydra2SearchItemAttr[];
}

export interface Nzbhydra2SearchResponse {
  channel?: {
    title?: string;
    generator?: string;
    response?: Nzbhydra2AttrHolder<{
      offset?: string | number;
      total?: string | number;
    }>;
    // Jackson can collapse a single-element list to a bare object.
    item?: Nzbhydra2SearchItem[] | Nzbhydra2SearchItem;
  };
}

// --- Navidrome Types ---
//
// Two wire formats live behind one host. Everything under `/rest` is the
// Subsonic API (v1.16.1) and comes wrapped in a `subsonic-response` envelope
// that lib/navidrome-normalize.ts unwraps; everything under `/api` is
// Navidrome's own react-admin API and is plain JSON. Field names below are
// upstream verbatim (server/subsonic/responses/responses.go and model/*.go).

/** `POST /auth/login` response. `subsonicSalt`/`subsonicToken` are unused — we
 * derive our own pair locally so the read path never depends on this call. */
export interface NavidromeLoginResponse {
  id: string;
  name: string;
  username: string;
  isAdmin: boolean;
  token: string;
  avatar?: string;
  subsonicSalt?: string;
  subsonicToken?: string;
}

/** `GET /rest/getUser`. `adminRole` is how we learn whether the configured
 * account may scan or read /api/library, without spending a login. */
export interface NavidromeUser {
  username: string;
  adminRole: boolean;
  scrobblingEnabled?: boolean;
  settingsRole?: boolean;
  downloadRole?: boolean;
  playlistRole?: boolean;
  streamRole?: boolean;
  shareRole?: boolean;
  jukeboxRole?: boolean;
}

/** A Subsonic `Child` (song). Only the fields we render are listed. */
export interface NavidromeSong {
  id: string;
  parent?: string;
  title: string;
  album?: string;
  artist?: string;
  albumId?: string;
  artistId?: string;
  coverArt?: string;
  duration?: number;
  track?: number;
  year?: number;
  genre?: string;
  size?: number;
  suffix?: string;
  bitRate?: number;
  starred?: string;
  path?: string;
}

/** A Subsonic ID3 artist (`getArtists`, `search3`). */
export interface NavidromeArtist {
  id: string;
  name: string;
  albumCount?: number;
  coverArt?: string;
  artistImageUrl?: string;
  starred?: string;
}

/** A Subsonic ID3 album (`getAlbumList2`, `search3`). */
export interface NavidromeAlbum {
  id: string;
  name: string;
  artist?: string;
  artistId?: string;
  coverArt?: string;
  songCount?: number;
  duration?: number;
  year?: number;
  genre?: string;
  created?: string;
  starred?: string;
}

/** `getArtists` index buckets, one per initial letter. */
export interface NavidromeArtistIndex {
  name: string;
  artist?: NavidromeArtist[];
}

export interface NavidromeArtistsResult {
  index?: NavidromeArtistIndex[];
  ignoredArticles?: string;
  lastModified?: number;
}

/** `getNowPlaying`. Everything from `username` down is a Navidrome extension
 * on top of the Subsonic Child — see server/subsonic/responses/responses.go. */
export interface NavidromeNowPlayingEntry extends NavidromeSong {
  username: string;
  minutesAgo: number;
  playerId: number;
  playerName?: string;
  state: string;
  positionMs: number;
  playbackRate: number;
}

/** `getPlaylists` / `getPlaylist`. `entry` is present only on the singular. */
export interface NavidromePlaylist {
  id: string;
  name: string;
  comment?: string;
  songCount: number;
  duration: number;
  public?: boolean;
  owner?: string;
  created: string;
  changed: string;
  coverArt?: string;
  entry?: NavidromeSong[];
}

/** `search3`. All three arrays are omitted when empty. */
export interface NavidromeSearchResult {
  artist?: NavidromeArtist[];
  album?: NavidromeAlbum[];
  song?: NavidromeSong[];
}

/** What the Overview and the dashboard widget render. Built by
 * summarizeLibraries (admin) or scanStatusToSummary (everyone else). */
export interface NavidromeOverview {
  summary: import("@/lib/navidrome-normalize").NavidromeLibrarySummary;
  /** Subsonic `serverVersion` from any ping/response envelope, when known. */
  serverVersion: string | null;
  /** True when the configured account may scan and read /api/library. */
  isAdmin: boolean;
}

// --- Pi-hole Types ---
//
// Pi-hole v6 only. Every shape here is the FTL REST API's wire format; derived
// shapes (parsed CNAME records, chart series, gravity verdict) live in
// lib/pihole-normalize.ts instead, because they are ours, not Pi-hole's.

export interface PiholeSession {
  valid: boolean;
  totp: boolean;
  /**
   * The session id, sent back as the X-FTL-SID header on every later call.
   * NULL when the Pi-hole has no password configured at all — that is a valid
   * session, not a failed one, so never test this for truthiness to decide
   * whether login succeeded. Check `valid`.
   */
  sid: string | null;
  csrf: string | null;
  /** Seconds until the session expires. Any authenticated call extends it. */
  validity: number;
  message: string | null;
}

export interface PiholeAuthResponse {
  session: PiholeSession;
  took?: number;
}

/**
 * FTL's error envelope. Note it is NESTED — lib/http-client.ts's
 * getHttpErrorMessage looks for a top-level `message`, so it returns undefined
 * for every Pi-hole 4xx. lib/pihole-normalize.ts has a dedicated reader.
 */
export interface PiholeErrorBody {
  error?: { key?: string; message?: string; hint?: string | null };
}

/**
 * Four values, not two. "failed" and "unknown" must never render as enabled —
 * a boolean toggle over this enum is the most likely correctness bug here.
 */
export type PiholeBlockingState = "enabled" | "disabled" | "failed" | "unknown";

export interface PiholeBlockingStatus {
  blocking: PiholeBlockingState;
  /**
   * REMAINING seconds until the mode automatically flips back, measured at the
   * instant FTL answered — not an absolute time. null means the current mode is
   * permanent. Consumers anchor it to React Query's dataUpdatedAt rather than
   * decrementing it, or the countdown jumps backwards on cached data.
   */
  timer: number | null;
  took?: number;
}

export interface PiholeSummary {
  queries: {
    total: number;
    blocked: number;
    /** Already a percentage (34.5), not a fraction. */
    percent_blocked: number;
    unique_domains: number;
    forwarded: number;
    cached: number;
    /** Average queries per second. */
    frequency: number;
    types?: Record<string, number>;
    status?: Record<string, number>;
    replies?: Record<string, number>;
  };
  clients: { active: number; total: number };
  gravity: {
    domains_being_blocked: number;
    /** Unix SECONDS. 0 means unknown — do not render that as 1970. */
    last_update: number;
  };
  took?: number;
}

export interface PiholeTopDomain {
  domain: string;
  count: number;
}

export interface PiholeTopDomainsResponse {
  domains: PiholeTopDomain[];
  total_queries: number;
  blocked_queries: number;
}

export interface PiholeTopClient {
  ip: string;
  name: string | null;
  count: number;
}

export interface PiholeTopClientsResponse {
  clients: PiholeTopClient[];
  total_queries: number;
  blocked_queries: number;
}

export interface PiholeUpstream {
  ip: string | null;
  name: string | null;
  /** -1 when not applicable, e.g. the local cache. */
  port: number;
  count: number;
  statistics?: { response: number; variance: number };
}

export interface PiholeUpstreamsResponse {
  upstreams: PiholeUpstream[];
  forwarded_queries: number;
  total_queries: number;
}

/**
 * One 10-minute bucket of the 24h activity graph.
 *
 * `total` is the SUM of cached + blocked + forwarded (plus a small remainder
 * for statuses that fit no category). Stacking all four series double-counts
 * every bucket — chart code stacks blocked and (total - blocked) only.
 */
export interface PiholeHistoryBucket {
  /** Unix seconds, fractional. */
  timestamp: number;
  total: number;
  cached: number;
  blocked: number;
  forwarded: number;
}

export interface PiholeHistoryResponse {
  history: PiholeHistoryBucket[];
  took?: number;
}

export interface PiholeQuery {
  id: number;
  /** Unix seconds, fractional. */
  time: number;
  type: string;
  domain: string;
  /** Set when the block happened during deep CNAME inspection. */
  cname: string | null;
  status: string | null;
  client: { ip: string; name: string | null };
  dnssec: string | null;
  reply: { type: string | null; time: number };
  list_id: number | null;
  upstream: string | null;
  ede?: { code: number; text: string | null };
}

export interface PiholeQueriesResponse {
  queries: PiholeQuery[];
  /** Pass back as `cursor` to page further into the past. */
  cursor: number | null;
  recordsTotal: number;
  recordsFiltered: number;
  earliest_timestamp?: number;
  earliest_timestamp_disk?: number;
}

/** Camel-cased at our boundary; mapped to FTL's snake_case wire names. */
export interface PiholeQueryFilters {
  length?: number;
  cursor?: number;
  from?: number;
  until?: number;
  domain?: string;
  clientIp?: string;
  clientName?: string;
  upstream?: string;
  type?: string;
  status?: string;
  reply?: string;
  dnssec?: string;
  disk?: boolean;
}

export interface PiholeQuerySuggestions {
  suggestions: {
    domain?: string[];
    client_ip?: string[];
    client_name?: string[];
    upstream?: string[];
    type?: string[];
    status?: string[];
    reply?: string[];
    dnssec?: string[];
  };
}

/**
 * GET /api/config/{element} answers with the filtered NESTED subtree, not a
 * bare value — so cnameRecords arrives as {config:{dns:{cnameRecords:[…]}}}.
 */
export interface PiholeCnameConfigResponse {
  config?: { dns?: { cnameRecords?: string[] } };
  took?: number;
}

export interface PiholeVersionResponse {
  version: {
    core?: { local?: { branch: string | null; version: string | null; hash: string | null } };
    web?: { local?: { branch: string | null; version: string | null; hash: string | null } };
    ftl?: { local?: { branch: string | null; version: string | null; hash: string | null } };
  };
}

/**
 * GET /api/padd — one aggregated call covering what would otherwise be five.
 * Its field names are PADD's own, deliberately NOT the stats API's
 * (`gravity_size` vs `gravity.domains_being_blocked`), so this is its own type
 * and its own normalizer rather than an attempt to unify the two.
 */
export interface PiholePadd {
  blocking?: string | boolean;
  gravity_size?: number;
  active_clients?: number;
  recent_blocked?: string | null;
  top_domain?: string | null;
  top_blocked?: string | null;
  top_client?: string | null;
  queries?: {
    total?: number;
    blocked?: number;
    percent_blocked?: number;
    frequency?: number;
  };
  node_name?: string;
  took?: number;
}

// --- AdGuard Home Types ---
//
// Every shape here is the control API's wire format (openapi/openapi.yaml +
// internal/home/*.go on AdguardTeam/AdGuardHome); derived shapes (chart
// series, top-list rows) live in lib/adguard-normalize.ts instead, because
// they are ours, not AdGuard Home's.

export interface AdguardLoginRequest {
  name: string;
  password: string;
}

/**
 * POST /control/login sets the session as an `agh_session` cookie
 * (internal/home/authhttp.go) and answers 200 with a short plain-text body
 * ("OK", verified against a live instance — NOT empty, and NOT JSON) on
 * success — unlike Pi-hole, there is no session object to parse, so the body
 * is not worth reading either way. A wrong username/password answers 403 with
 * a PLAIN-TEXT body ("invalid username or password"), and repeated failures
 * answer 429 with a plain-text body ("auth: blocked for <duration>") plus a
 * `Retry-After` header — never treat a 429 as "wrong password", it means the
 * login rate limiter has kicked in.
 */
export type AdguardLoginResponse = void;

export interface AdguardServerStatus {
  dns_addresses: string[];
  dns_port: number;
  http_port: number;
  protection_enabled: boolean;
  /**
   * REMAINING milliseconds until protection automatically re-enables — a
   * timestamp-free duration, like Pi-hole's `timer`, so anchor countdowns to
   * React Query's `dataUpdatedAt` rather than decrementing in place. 0 means
   * disabled indefinitely (or not disabled at all — check `protection_enabled`
   * first).
   */
  protection_disabled_duration: number;
  dhcp_available?: boolean;
  running: boolean;
  version: string;
  language: string;
  /** Unix MILLISECONDS (not seconds — Pi-hole's gravity.last_update is seconds). */
  start_time?: number;
}

export interface AdguardProtectionRequest {
  enabled: boolean;
  /** Milliseconds. 0 (with enabled: false) disables protection indefinitely. */
  duration: number;
}

/**
 * Every "top" list in /control/stats is an array of single-key objects
 * (`[{"example.com": 42}, ...]`), not an array of {name, count} rows — the
 * normalizer flattens these into TopListRow-shaped data.
 */
export type AdguardTopArrayEntry = Record<string, number>;

export interface AdguardStats {
  time_units: "hours" | "days";
  num_dns_queries: number;
  num_blocked_filtering: number;
  num_replaced_safebrowsing: number;
  num_replaced_safesearch: number;
  num_replaced_parental: number;
  avg_processing_time: number;
  top_queried_domains: AdguardTopArrayEntry[];
  top_clients: AdguardTopArrayEntry[];
  top_blocked_domains: AdguardTopArrayEntry[];
  top_upstreams_responses: AdguardTopArrayEntry[];
  top_upstreams_avg_time: AdguardTopArrayEntry[];
  /** One bucket per hour (24) or per day (90), oldest first. */
  dns_queries: number[];
  blocked_filtering: number[];
  replaced_safebrowsing: number[];
  replaced_parental: number[];
}

export interface AdguardDnsQuestion {
  /** The queried domain. Confirmed against a live instance — `name`, NOT `host`. */
  name: string;
  type: string;
  class: string;
}

export interface AdguardDnsAnswer {
  ttl: number;
  type: string;
  value: string;
}

export interface AdguardQueryLogItemClient {
  name?: string;
  disallowed?: boolean;
  disallowed_rule?: string;
  whois?: Record<string, string>;
}

export interface AdguardResultRule {
  filter_list_id?: number;
  text?: string;
}

export interface AdguardQueryLogItem {
  answer?: AdguardDnsAnswer[];
  original_answer?: AdguardDnsAnswer[];
  cached?: boolean;
  upstream?: string;
  answer_dnssec?: boolean;
  client: string;
  client_id?: string;
  client_info?: AdguardQueryLogItemClient;
  client_proto?: "" | "dot" | "doh" | "doq" | "dnscrypt";
  ecs?: string;
  /** A numeric string of milliseconds ("54.023928"), not a number — same trap as Tdarr's ETA field. */
  elapsedMs: string;
  question: AdguardDnsQuestion;
  rules?: AdguardResultRule[];
  /**
   * One of AGH's FilteringReason enum values (NotFilteredNotFound,
   * FilteredBlackList, FilteredSafeBrowsing, Rewrite, ...) — kept as `string`
   * since the normalizer only distinguishes the handful the UI renders
   * differently, not the full enum.
   */
  reason: string;
  service_name?: string;
  status?: string;
  /** ISO 8601 timestamp, e.g. "2018-11-26T00:02:41+03:00". */
  time: string;
}

export interface AdguardQueryLogResponse {
  data: AdguardQueryLogItem[];
  /** ISO 8601 timestamp — pass back as `older_than` to page further into the past. */
  oldest?: string;
}

export interface AdguardQueryLogFilters {
  olderThan?: string;
  offset?: number;
  limit?: number;
  search?: string;
  /** Repeated `reason=` query params, one per value. */
  reason?: string[];
}

export interface AdguardFilter {
  enabled: boolean;
  id: number;
  last_updated?: string;
  name: string;
  rules_count: number;
  url: string;
}

export interface AdguardFilterStatus {
  enabled: boolean;
  interval: number;
  filters: AdguardFilter[];
  whitelist_filters: AdguardFilter[];
  user_rules: string[];
}

export interface AdguardRewriteEntry {
  domain: string;
  answer: string;
  enabled?: boolean;
}

// --- Shared Types ---

// Tri-state status for the green/orange/red dots:
//   - "ok"          server reachable AND credentials valid
//   - "auth_failed" server reachable but credentials rejected
//   - "offline"     server unreachable (network error, timeout, 5xx)
export type HealthStatusKind = "ok" | "auth_failed" | "offline";

// Health entry for a single configured instance — one kind can have many.
// `online` is preserved for back-compat consumers that only care about
// reachability (an auth_failed server is still "online" by that definition);
// `status` is the richer tri-state used by the dot indicators.
export interface ServiceInstanceHealthStatus {
  instanceId: string;
  instanceName: string;
  online: boolean;
  status: HealthStatusKind;
  responseTime?: number;
  // Server-supplied error message when status is "auth_failed" or "offline".
  // Surfaced verbatim in places like the instance row subtitle so the user
  // can tell whether it's a wrong API key vs. a TLS handshake failure.
  message?: string;
}

// Aggregated health for a service kind. The top-level `online`/`status`/
// `responseTime` are derived from `instances` so existing consumers
// (`healthData.find(s => s.id === "tautulli").online`) keep working as if
// each kind were a singleton. Aggregation prefers the best status across
// instances: any "ok" → kind is "ok"; otherwise any "auth_failed" →
// "auth_failed"; otherwise "offline".
export interface ServiceHealthStatus {
  id: string;
  name: string;
  online: boolean;
  status: HealthStatusKind;
  responseTime?: number;
  instances: ServiceInstanceHealthStatus[];
}

// --- Tdarr ---
// Field names below were confirmed against a live Tdarr instance (see
// services/tdarr-api.ts) rather than Tdarr's own (thin, auto-generated) API
// docs, since the public docs don't document response shapes.

export interface TdarrStatus {
  status: string; // "good" when healthy
  isProduction: boolean;
  os: string;
  version: string;
  buildDate: string;
  uptime: number; // ms
  serverEngine: string;
}

export interface TdarrResStats {
  process: { uptime: number; heapUsedMB: string; heapTotalMB: string };
  os: { cpuPerc: string; memUsedGB: string; memTotalGB: string };
}

// Shape of an in-progress worker job. No job was running on the reference
// instance, so this couldn't be captured from a live /get-nodes response —
// instead these field names were confirmed by grepping the Tdarr WebUI's own
// (minified) JS bundle for how it renders the worker/job objects (o.file,
// o.percentage, o.ETA, o.fps, o.container, o.workerType, o.estSize, and the
// *InGbytes size fields all appear verbatim there). Still treat optionally —
// verify against a real populated `workers` entry if precision matters.
export interface TdarrWorker {
  file?: string;
  fps?: number;
  percentage?: number;
  ETA?: string;
  container?: string;
  workerType?: string; // "transcodecpu" | "transcodegpu" | "healthcheckcpu" | "healthcheckgpu"
  estSize?: number; // GB
  sourcefileSizeInGbytes?: number;
  originalfileSizeInGbytes?: number;
  outputFileSizeInGbytes?: number;
  // Nested job metadata (footprintId, type, start timestamp, ...) — shape not
  // fully confirmed, kept loose.
  job?: Record<string, unknown>;
}

export interface TdarrWorkerLimits {
  healthcheckcpu: number;
  healthcheckgpu: number;
  transcodecpu: number;
  transcodegpu: number;
}

export interface TdarrNode {
  _id: string;
  nodeName: string;
  remoteAddress: string;
  workerLimits: TdarrWorkerLimits;
  workers: Record<string, TdarrWorker>;
  resStats: TdarrResStats;
  queueLengths: TdarrWorkerLimits;
  nodePaused: boolean;
  nodeEngine: string;
  protocolVersion: string;
}

// Response of GET /get-nodes — an object keyed by node id, not an array.
export type TdarrNodes = Record<string, TdarrNode>;

export interface TdarrStatistics {
  _id: string;
  totalFileCount: number;
  totalTranscodeCount: number;
  totalHealthCheckCount: number;
  sizeDiff: number; // GB saved by transcoding
  tdarrScore: string;
  healthCheckScore: string;
  table0Count: number;
  table1Count: number;
  table2Count: number;
  table3Count: number;
  table4Count: number;
  table5Count: number;
  table6Count: number;
}

export interface TdarrLibrary {
  _id: string;
  name: string;
  folder: string;
  processLibrary: boolean;
  processTranscodes: boolean;
  processHealthChecks: boolean;
}

export interface TdarrFileItem {
  _id: string; // file path, used as the DB doc id
  file: string;
  fileNameWithoutExtension: string;
  DB: string; // owning library id
  container: string;
  file_size: number; // MB
  video_resolution?: string;
  video_codec_name?: string;
  audio_codec_name?: string;
  bit_rate?: number;
  duration?: number;
  HealthCheck?: string;
  TranscodeDecisionMaker?: string;
  lastHealthCheckDate?: number; // epoch ms
  lastTranscodeDate?: number; // epoch ms
  oldSize?: number; // GB
  newSize?: number; // GB
  newVsOldRatio?: number;
  createdAt: number; // epoch ms
}

export type TdarrStatusTableId =
  | "table0" | "table1" | "table2" | "table3" | "table4" | "table5" | "table6";

/** A row of POST /client/status-tables: a file doc, plus queue flags. */
export interface TdarrStatusTableRow extends TdarrFileItem {
  bumped?: boolean | number; // Tdarr stores a bump as 1
  holdUntil?: number; // epoch ms
}

export interface TdarrStatusTablePage {
  array: TdarrStatusTableRow[];
  totalCount: number;
}

// Tdarr global settings doc (cruddb SettingsGlobalJSONDB / "globalsettings").
// Only the keys Dashboarr reads; the doc has many more.
export interface TdarrGlobalSettings {
  _id: string;
  ignoreSchedules?: boolean;
  queueSortType?: string;
  enableBumpedFiles?: boolean;
  alternateLibraries?: boolean;
  prioritiseLibraries?: boolean;
  prioritiseTranscodes?: boolean;
  prioritiseHealthChecks?: boolean;
}

export type TdarrQueueToggleKey =
  | "ignoreSchedules" | "enableBumpedFiles" | "alternateLibraries"
  | "prioritiseLibraries" | "prioritiseTranscodes" | "prioritiseHealthChecks";

// --- Maintainerr Types ---
// Maintainerr (github.com/Maintainerr/Maintainerr) curates Plex libraries: rules
// build collections of media, and each collection deletes its members
// `deleteAfterDays` after they were added. Its own API is unauthenticated (it
// expects reverse-proxy protection), so Dashboarr models it as userPass +
// httpAuth with optional Basic/Digest credentials. Shapes mirror the upstream
// @maintainerr/contracts package and the collection entities.

/** GET /api/health */
export interface MaintainerrHealth {
  status: "ok" | "degraded";
  uptimeSeconds: number;
  database: "ok" | "unreachable";
  timestamp: string;
}

/**
 * GET /api/app/status. Upstream returns this JSON.stringify'd with a text/html
 * content type, so it arrives as a single-encoded JSON string (fetched with
 * allowTextBody); parseVersionStatus() parses it back to this shape.
 */
export interface MaintainerrVersion {
  status: 1 | 0;
  version: string;
  commitTag: string;
  updateAvailable: boolean;
}

/** One entry from GET /api/collections (augmented with a media preview + mediaCount). */
export interface MaintainerrCollection {
  id: number;
  title: string;
  description?: string;
  libraryId: string;
  /** Plex media type of the collection, e.g. "movie" or "show". */
  type: string;
  isActive: boolean;
  /** Retention window in days; null means members are never auto-deleted. */
  deleteAfterDays: number | null;
  /**
   * Maintainerr's ServarrAction for the collection (numeric enum). 4 is
   * DO_NOTHING: the collection keeps its members but the worker never acts on
   * them, so those members are not scheduled for anything.
   */
  arrAction: number;
  addDate: string;
  handledMediaAmount: number;
  mediaCount: number;
  media: MaintainerrCollectionMedia[];
}

/** A member of a collection (GET /api/collections/media/:id/content/:page). */
export interface MaintainerrCollectionMedia {
  id: number;
  collectionId: number;
  mediaServerId: string;
  tmdbId?: number;
  tvdbId?: number;
  /** When the item entered the collection; deletion is addDate + deleteAfterDays. */
  addDate: string;
  image_path?: string;
  sizeBytes: number | null;
  isManual: boolean;
  /**
   * The media server's own record for the item, joined in by the paged content
   * route only (absent on the `media` array GET /api/collections embeds, and
   * when the server could not resolve the item).
   */
  mediaData?: MaintainerrMediaData;
}

/** The subset of Maintainerr's media-server item the app reads. */
export interface MaintainerrMediaData {
  title: string;
  year?: number;
  /** "movie" | "show" | "season" | "episode". */
  type?: string;
  /** A season's show, or an episode's season ("Season 2"). */
  parentTitle?: string;
  /** An episode's show. */
  grandparentTitle?: string;
  /** Season number for a season, episode number for an episode. */
  index?: number;
  /** An episode's season number. */
  parentIndex?: number;
}

/** GET /api/collections/media/:id/content/:page. */
export interface MaintainerrCollectionMediaPage {
  totalSize: number;
  items: MaintainerrCollectionMedia[];
}

/** One item of POST /api/rules/exclusions/bulk's per-item results. */
export interface MaintainerrBulkMediaResult {
  mediaId: string;
  /** 1 = done, 0 = failed (Maintainerr's ReturnStatus code). */
  code: 0 | 1;
  message?: string;
}

export interface MaintainerrBulkMediaResponse {
  results: MaintainerrBulkMediaResult[];
}

// --- Beszel Types ---
// Beszel (github.com/henrygd/beszel) is a hub-and-agent server monitor: one
// hub aggregates metrics for many monitored "systems" via a PocketBase-backed
// REST API. Auth is PocketBase's own POST /api/collections/{_superusers|
// users}/auth-with-password → {token, record}, sent back as a raw (unprefixed)
// Authorization header — see lib/beszel-session.ts. Field shapes below are
// verified against henrygd/beszel@main's internal/entities/system/system.go
// json tags AND a live v0.19.0 hub (see lib/beszel-normalize.ts for why the
// wire keys are this terse — space-optimized, not typos).

/** GET /api/collections/systems/records item — one monitored system. */
export interface BeszelSystemRecord {
  id: string;
  name: string;
  status: "up" | "down" | "paused" | "pending";
  host: string;
  port?: string;
  info: BeszelInfoWire;
  created: string;
  updated: string;
}

/**
 * The terse wire shape of `systems.info` (system.Info in Go), the live
 * per-system snapshot embedded directly in the systems list response — no
 * extra request needed. Every field is exactly as Beszel serializes it; do
 * not rename these to descriptive keys here, that's what
 * normalizeBeszelInfo() in lib/beszel-normalize.ts is for.
 */
export interface BeszelInfoWire {
  h?: string; // Hostname
  k?: string; // KernelVersion
  c?: number; // Cores
  t?: number; // Threads
  m?: string; // CpuModel
  u: number; // Uptime, seconds
  cpu: number; // Cpu %
  mp: number; // MemPct
  dp: number; // DiskPct
  v: string; // AgentVersion
  p?: boolean; // Podman
  g?: number; // GpuPct
  dt?: number; // DashboardTemp, °C
  os?: 0 | 1 | 2 | 3; // 0=Linux 1=Darwin 2=Windows 3=Freebsd
  bb: number; // BandwidthBytes
  la?: [number, number, number]; // LoadAvg 1/5/15
  ct?: 0 | 1 | 2; // ConnectionType: none/SSH/WebSocket
  efs?: Record<string, number>; // ExtraFsPct, mount name -> percent
  sv?: [number, number]; // Services [total, failed]
  bat?: [number, number]; // Battery [percent, chargeState]
  rdn?: string; // RootDiskName
}

/** GET /api/collections/system_stats/records item — one historical rollup. */
export interface BeszelSystemStatsRecord {
  id: string;
  system: string;
  type: BeszelRollup;
  stats: BeszelStatsWire;
  created: string;
}

/**
 * The terse wire shape of `system_stats.stats` (system.Stats in Go, checked
 * against v0.21.2). Only the fields the app reads are typed. Newer agents
 * report byte arrays (`mem`, `dio`, `b`, `swap`); older ones only the
 * deprecated MB/GB scalars (`m`/`mu`, `dr`/`dw`, `ns`/`nr`, `su`), which the
 * hub still serves — lib/beszel-normalize.ts reads both.
 */
export interface BeszelStatsWire {
  cpu?: number; // Cpu %
  m?: number; // Mem total, GB (deprecated)
  mu?: number; // MemUsed, GB (deprecated)
  mp?: number; // MemPct
  mem?: [number, number, number, number]; // [total, used, buff/cache, zfs arc] bytes
  d?: number; // DiskTotal, GB
  du?: number; // DiskUsed, GB
  dp?: number; // DiskPct
  dr?: number; // DiskReadPs, MB/s (agents < 0.13)
  dw?: number; // DiskWritePs, MB/s (agents < 0.13)
  dio?: [number, number]; // [read, write] bytes/s
  ns?: number; // NetworkSent, MB/s (deprecated)
  nr?: number; // NetworkRecv, MB/s (deprecated)
  b?: [number, number]; // Bandwidth [sent, recv] bytes/s
  su?: number; // SwapUsed, GB (deprecated)
  swap?: [number, number]; // [total, used] bytes
  t?: Record<string, number>; // Temperatures, sensor name -> celsius
  la?: [number, number, number]; // LoadAvg 1/5/15
  g?: Record<string, BeszelGpuWire>; // GPUData, gpu id -> reading
}

/** GET /api/collections/container_stats/records item — one rollup of every container. */
export interface BeszelContainerStatsRecord {
  id: string;
  system: string;
  type: BeszelRollup;
  stats: BeszelContainerStatWire[];
  created: string;
}

/** container.Stats in Go: `m` is MB; `b` (bytes/s) replaced `ns`/`nr` (MB) in 0.18.3. */
export interface BeszelContainerStatWire {
  n: string; // Name
  c: number; // Cpu %
  m: number; // Mem, MB
  b?: [number, number]; // [sent, recv] bytes/s
  ns?: number; // NetworkSent, MB/s (deprecated)
  nr?: number; // NetworkRecv, MB/s (deprecated)
}

export interface BeszelGpuWire {
  n: string; // Name
  u: number; // Usage %
  p?: number; // Power
}

/**
 * GET /api/collections/containers/records item. Unlike the two shapes above,
 * the hub flattens this to descriptive field names on ingestion — verified
 * live, no terse-key translation needed. `updated` is the one inconsistency:
 * numeric epoch-ms here, an ISO string everywhere else.
 */
export interface BeszelContainerRecord {
  id: string;
  system: string;
  name: string;
  status: string; // free text, e.g. "Up 11 minutes"
  health: 0 | 1 | 2 | 3; // none/starting/healthy/unhealthy
  cpu: number; // %
  memory: number; // MB
  net: number; // bytes
  image: string;
  ports: string;
  updated: number; // epoch ms
}

/** Normalized shape the UI actually renders — see lib/beszel-normalize.ts. */
export interface BeszelSystem {
  id: string;
  name: string;
  status: "up" | "down" | "paused" | "pending";
  host: string;
  cpuPct: number;
  memPct: number;
  diskPct: number;
  gpuPct?: number;
  uptimeSeconds: number;
  loadAvg?: [number, number, number];
  agentVersion: string;
  dashboardTempC?: number;
  hostname?: string;
}

/** Normalized chart-friendly point derived from a BeszelSystemStatsRecord. */
export interface BeszelStatsPoint {
  createdAt: string;
  cpuPct?: number;
  memPct?: number;
  memUsedBytes?: number;
  memTotalBytes?: number;
  diskPct?: number;
  diskUsedBytes?: number;
  diskTotalBytes?: number;
  diskReadBps?: number;
  diskWriteBps?: number;
  netSentBps?: number;
  netRecvBps?: number;
  load?: [number, number, number];
  /** Sensor name -> °C; empty when the agent reports none. */
  temps: Record<string, number>;
  /** GPU name -> usage %; empty without a GPU. */
  gpus: Record<string, number>;
  swapUsedBytes?: number;
}

export interface BeszelContainerStatsPoint {
  createdAt: string;
  containers: Record<string, { cpuPct: number; memBytes: number; netBps?: number }>;
}
