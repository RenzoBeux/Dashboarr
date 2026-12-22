import type { ServiceId } from "@/lib/constants";
import { getDateOffset } from "@/lib/utils";

// Local day, not toISOString()'s UTC day — date-only demo dates flow through
// releaseDateKey verbatim and must land on the viewer's calendar day.
function daysFromNow(days: number): string {
  return getDateOffset(days);
}

function daysFromNowFull(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

const NOW_TS = Math.floor(Date.now() / 1000);

// --- qBittorrent ---

const DEMO_QB_TRANSFER_INFO = {
  dl_info_speed: 5242880,
  dl_info_data: 107374182400,
  up_info_speed: 1048576,
  up_info_data: 21474836480,
  dl_rate_limit: 0,
  up_rate_limit: 0,
  dht_nodes: 156,
  connection_status: "connected",
};

// /sync/maindata response shape — the Speed Stats widget reads the all-time
// counters (alltime_dl/alltime_ul) so demo mode shows realistic lifetime
// totals rather than just the small session deltas above.
const DEMO_QB_MAINDATA = {
  rid: 0,
  full_update: true,
  server_state: {
    alltime_dl: 891289600000,
    alltime_ul: 892323840000,
    dl_info_speed: 5242880,
    dl_info_data: 107374182400,
    up_info_speed: 1048576,
    up_info_data: 21474836480,
    connection_status: "connected",
  },
};

// Mirrors GET /torrents/categories — keyed by name. Matches the categories
// used by the demo torrents below so the category filter has something to show.
const DEMO_QB_CATEGORIES = {
  movies: { name: "movies", savePath: "/data/torrents/movies" },
  tv: { name: "tv", savePath: "/data/torrents/tv" },
};

const DEMO_QB_TORRENTS = [
  {
    hash: "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2",
    name: "The.Dark.Knight.2008.2160p.UHD.BluRay.x265-TERMINAL",
    size: 48318382080,
    progress: 0.63,
    dlspeed: 4194304,
    upspeed: 524288,
    priority: 1,
    num_seeds: 42,
    num_leechs: 7,
    num_complete: 118,
    num_incomplete: 24,
    ratio: 0.18,
    eta: 10800,
    state: "downloading",
    category: "movies",
    tags: "",
    added_on: NOW_TS - 7200,
    completion_on: -1,
    save_path: "/downloads/movies/",
    content_path: "/downloads/movies/The.Dark.Knight.2008.2160p.UHD.BluRay.x265-TERMINAL",
    amount_left: 17877286912,
    completed: 30441095168,
    downloaded: 30441095168,
    uploaded: 5476352000,
  },
  {
    hash: "b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3",
    name: "Fallout.S01E01-E08.1080p.AMZN.WEB-DL.DDP5.1.H.264-NTb",
    size: 22548578304,
    progress: 0.41,
    dlspeed: 1048576,
    upspeed: 204800,
    priority: 2,
    num_seeds: 18,
    num_leechs: 3,
    num_complete: 61,
    num_incomplete: 9,
    ratio: 0.09,
    eta: 20160,
    state: "downloading",
    category: "tv",
    tags: "",
    added_on: NOW_TS - 3600,
    completion_on: -1,
    save_path: "/downloads/tv/",
    content_path: "/downloads/tv/Fallout.S01E01-E08",
    amount_left: 13303661568,
    completed: 9244916736,
    downloaded: 9244916736,
    uploaded: 832716800,
  },
  {
    hash: "c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4",
    name: "Dune.Part.Two.2024.1080p.BluRay.x264-SPARKS",
    size: 14495514624,
    progress: 1.0,
    dlspeed: 0,
    upspeed: 786432,
    priority: 0,
    num_seeds: 96,
    num_leechs: 22,
    num_complete: 340,
    num_incomplete: 47,
    ratio: 2.14,
    eta: 8640000,
    state: "uploading",
    category: "movies",
    tags: "",
    added_on: NOW_TS - 86400,
    completion_on: NOW_TS - 72000,
    save_path: "/downloads/movies/",
    content_path: "/downloads/movies/Dune.Part.Two.2024.1080p.BluRay.x264-SPARKS",
    amount_left: 0,
    completed: 14495514624,
    downloaded: 14495514624,
    uploaded: 31020401664,
  },
  {
    hash: "d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5",
    name: "House.of.the.Dragon.S02E08.1080p.MAX.WEB-DL.DDP5.1.H.264-FLUX",
    size: 4831838208,
    progress: 1.0,
    dlspeed: 0,
    upspeed: 0,
    priority: 0,
    num_seeds: 0,
    num_leechs: 0,
    num_complete: 54,
    num_incomplete: 2,
    ratio: 0.87,
    eta: 8640000,
    state: "pausedUP",
    category: "tv",
    tags: "",
    added_on: NOW_TS - 172800,
    completion_on: NOW_TS - 169200,
    save_path: "/downloads/tv/",
    content_path: "/downloads/tv/House.of.the.Dragon.S02E08",
    amount_left: 0,
    completed: 4831838208,
    downloaded: 4831838208,
    uploaded: 4203599488,
  },
];

// --- SABnzbd ---

const DEMO_SAB_QUEUE = {
  queue: {
    paused: false,
    speed: "4.2 M",
    speedlimit: "0",
    speedlimit_abs: "0",
    size: "8.4 GB",
    sizeleft: "5.1 GB",
    noofslots: 3,
    noofslots_total: 3,
    diskspace1: "248.7",
    diskspace2: "1428.3",
    status: "Downloading",
    kbpersec: "4300.5",
    slots: [
      {
        nzo_id: "SABnzbd_nzo_demo01",
        filename: "Shogun.S01E08.1080p.AMZN.WEB-DL.DDP5.1.H.264-NTb",
        cat: "tv",
        status: "Downloading",
        priority: "Normal",
        mb: "3072.0",
        mbleft: "1843.2",
        size: "3.0 GB",
        sizeleft: "1.8 GB",
        percentage: "40",
        timeleft: "0:07:08",
        index: 0,
        time_added: NOW_TS - 3 * 3600,
      },
      {
        nzo_id: "SABnzbd_nzo_demo02",
        filename: "The.Boys.S04E06.2160p.AMZN.WEB-DL.DDP5.1.HDR.H.265-NTb",
        cat: "tv",
        status: "Downloading",
        priority: "High",
        mb: "5120.0",
        mbleft: "2867.2",
        size: "5.0 GB",
        sizeleft: "2.8 GB",
        percentage: "44",
        timeleft: "0:11:06",
        index: 1,
        // High priority: added last, but SAB slots it above the Normal jobs.
        time_added: NOW_TS - 20 * 60,
      },
      {
        nzo_id: "SABnzbd_nzo_demo03",
        filename: "A.Quiet.Place.Day.One.2024.1080p.WEB-DL.DDP5.1.H.264-FLUX",
        cat: "movies",
        status: "Queued",
        priority: "Normal",
        mb: "4915.2",
        mbleft: "4915.2",
        size: "4.8 GB",
        sizeleft: "4.8 GB",
        percentage: "0",
        timeleft: "0:00:00",
        index: 2,
        time_added: NOW_TS - 2 * 3600,
      },
    ],
  },
};

// mode=queue with SAB's own windowing and filters (api.py _api_queue_default,
// NzbQueue.queue_info): nzo_ids and status narrow the list, start/limit window
// it (limit 0 = all), `index` counts from `start`, and `noofslots` is the whole
// queue's length unless nzo_ids is sent.
function demoSabQueue(params?: Record<string, string | number | boolean>) {
  const list = (v: unknown) =>
    String(v ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  const nzoIds = list(params?.nzo_ids);
  const statuses = list(params?.status);
  const start = Number(params?.start ?? 0) || 0;
  const limit = Number(params?.limit ?? 0) || 0;
  const all = DEMO_SAB_QUEUE.queue.slots;
  const matched = all.filter(
    (s) =>
      (nzoIds.length === 0 || nzoIds.includes(s.nzo_id)) &&
      (statuses.length === 0 || statuses.includes(s.status)),
  );
  const window = limit ? matched.slice(start, start + limit) : matched;
  return {
    queue: {
      ...DEMO_SAB_QUEUE.queue,
      noofslots: nzoIds.length ? matched.length : all.length,
      slots: window.map((s, i) => ({ ...s, index: (limit ? start : 0) + i })),
    },
  };
}

const DEMO_SAB_HISTORY = {
  history: {
    total_size: "142.3 GB",
    noofslots: 4,
    slots: [
      {
        nzo_id: "SABnzbd_nzo_done01",
        name: "Dune.Part.Two.2024.2160p.UHD.BluRay.HDR.x265-TERMINAL",
        category: "movies",
        status: "Completed",
        fail_message: "",
        size: "48.3 GB",
        bytes: 51858063360,
        download_time: 4320,
        completed: NOW_TS - 7200,
        storage: "/downloads/movies/Dune.Part.Two.2024",
      },
      {
        nzo_id: "SABnzbd_nzo_done02",
        name: "Fallout.S01E07.1080p.AMZN.WEB-DL.DDP5.1.H.264-NTb",
        category: "tv",
        status: "Completed",
        fail_message: "",
        size: "2.6 GB",
        bytes: 2791728742,
        download_time: 480,
        completed: NOW_TS - 14400,
        storage: "/downloads/tv/Fallout.S01E07",
      },
      {
        nzo_id: "SABnzbd_nzo_done03",
        name: "Severance.S02E01.1080p.ATVP.WEB-DL.DDP5.1.H.264-FLUX",
        category: "tv",
        status: "Completed",
        fail_message: "",
        size: "3.1 GB",
        bytes: 3328599654,
        download_time: 545,
        completed: NOW_TS - 86400,
        storage: "/downloads/tv/Severance.S02E01",
      },
      {
        nzo_id: "SABnzbd_nzo_done04",
        name: "Civil.War.2024.1080p.WEB-DL.DDP5.1.Atmos.H.264-NaB",
        category: "movies",
        status: "Failed",
        fail_message: "Unpack failed: missing files",
        size: "4.5 GB",
        bytes: 4831838208,
        download_time: 720,
        completed: NOW_TS - 172800,
        storage: "",
      },
    ],
  },
};

const DEMO_SAB_VERSION = { version: "4.3.3" };

// --- NZBGet ---
// 64-bit byte counts split across Lo/Hi pairs as the real API does. The split
// boundary is 2^32: bytes >= 2^32 set Hi=1+; tiny demo files all stay Lo-only.

const DEMO_NZBGET_GROUPS = [
  {
    NZBID: 101,
    NZBName: "Demo.Documentary.S01E04.1080p.WEB.x264-DEMO",
    Kind: "NZB",
    Category: "movies",
    Status: "DOWNLOADING",
    Priority: 0,
    Health: 1000,
    FileSizeLo: 2_500_000_000,
    FileSizeHi: 0,
    RemainingSizeLo: 875_000_000,
    RemainingSizeHi: 0,
    DownloadedSizeLo: 1_625_000_000,
    DownloadedSizeHi: 0,
    DownloadRate: 12_500_000,
  },
  {
    NZBID: 102,
    NZBName: "Demo.Album.FLAC.WEB-DEMO",
    Kind: "NZB",
    Category: "music",
    Status: "PAUSED",
    Priority: 0,
    Health: 1000,
    FileSizeLo: 480_000_000,
    FileSizeHi: 0,
    RemainingSizeLo: 320_000_000,
    RemainingSizeHi: 0,
    DownloadedSizeLo: 160_000_000,
    DownloadedSizeHi: 0,
    DownloadRate: 0,
  },
  {
    NZBID: 103,
    NZBName: "Demo.Software.ISO.x86_64.WEB-DEMO",
    Kind: "NZB",
    Category: "",
    Status: "QUEUED",
    Priority: 0,
    Health: 1000,
    FileSizeLo: 4_700_000_000,
    FileSizeHi: 0,
    RemainingSizeLo: 4_700_000_000,
    RemainingSizeHi: 0,
    DownloadedSizeLo: 0,
    DownloadedSizeHi: 0,
    DownloadRate: 0,
  },
];

const DEMO_NZBGET_HISTORY = [
  {
    NZBID: 200,
    NZBName: "Demo.Show.S02E03.720p.WEB.x264-DEMO",
    Category: "tv",
    Status: "SUCCESS/ALL",
    HistoryTime: NOW_TS - 86400,
    FileSizeLo: 1_350_000_000,
    FileSizeHi: 0,
    DownloadedSizeLo: 1_350_000_000,
    DownloadedSizeHi: 0,
    ParStatus: "SUCCESS",
    ScriptStatus: "SUCCESS",
    Kind: "NZB",
  },
  {
    NZBID: 201,
    NZBName: "Demo.Movie.2024.2160p.WEB.x265-DEMO",
    Category: "movies",
    Status: "FAILURE/PAR",
    HistoryTime: NOW_TS - 172800,
    FileSizeLo: 0,
    FileSizeHi: 5,
    DownloadedSizeLo: 0,
    DownloadedSizeHi: 4,
    ParStatus: "FAILURE",
    ScriptStatus: "NONE",
    Kind: "NZB",
  },
];

const DEMO_NZBGET_STATUS = {
  RemainingSizeLo: 5_895_000_000,
  RemainingSizeHi: 0,
  DownloadRate: 12_500_000,
  AverageDownloadRate: 11_800_000,
  DownloadLimit: 0,
  ServerStandBy: false,
  DownloadPaused: false,
  Download2Paused: false,
  ServerPaused: false,
  PostPaused: false,
  ScanPaused: false,
  FreeDiskSpaceLo: 0,
  FreeDiskSpaceHi: 1, // ~4 GB free in the demo
  UpTimeSec: 86400,
  DownloadTimeSec: 36000,
  ThreadCount: 8,
  ResumeTime: 0,
  FeedActive: false,
};

// --- Demo *arr tags ---
// Each *arr numbers its tags independently, so the three lists below overlap in
// id but not in meaning — which is exactly the per-instance behaviour the tag
// filter has to cope with. Assignments are deliberately partial: the poster
// grid's untagged path and the badge row's "+N" overflow both need to be
// visible in demo mode, and one long label exercises the ellipsize fallback.
const DEMO_RADARR_TAGS = [
  { id: 1, label: "4k" },
  { id: 2, label: "kids" },
  { id: 3, label: "rewatch" },
  { id: 4, label: "documentary" },
  { id: 5, label: "director-commentary" },
];

const DEMO_RADARR_MOVIE_TAGS: Record<number, number[]> = {
  1: [1, 3],
  2: [1, 4, 3, 2],
  3: [1],
  4: [3],
  5: [5],
  7: [2],
};

const DEMO_SONARR_TAGS = [
  { id: 1, label: "anime" },
  { id: 2, label: "kids" },
  { id: 3, label: "4k" },
  { id: 4, label: "weekly" },
];

const DEMO_SONARR_SERIES_TAGS: Record<number, number[]> = {
  1: [3, 4],
  2: [3],
  3: [4, 2, 3],
  5: [1],
};

const DEMO_LIDARR_TAGS = [
  { id: 1, label: "lossless" },
  { id: 2, label: "live" },
];

const DEMO_LIDARR_ARTIST_TAGS: Record<number, number[]> = {
  1: [1],
  3: [1, 2],
};

// POST /tag (#485) echoes the new tag the way TagService.Add does, lowercased.
// Fixtures are static, so it lives only in the app's tag cache until a refetch.
// Ids start well above the fixtures' so a demo tag never collides with one.
let demoNextTagId = 1000;
function demoCreatedTag(body?: string): { id: number; label: string } {
  let label = "";
  try {
    const parsed = body ? (JSON.parse(body) as { label?: unknown }) : undefined;
    if (typeof parsed?.label === "string") label = parsed.label;
  } catch {
    // Malformed body: fall through to an empty label, as the server would 400.
  }
  return { id: demoNextTagId++, label: label.toLowerCase() };
}

// --- Radarr ---

function makeMovie(id: number, title: string, year: number, tmdbId: number, hasFile: boolean) {
  return {
    id,
    title,
    sortTitle: title.toLowerCase(),
    year,
    tmdbId,
    imdbId: `tt${String(tmdbId).padStart(7, "0")}`,
    overview: `An acclaimed ${year} film praised for its storytelling and performances.`,
    monitored: true,
    hasFile,
    isAvailable: hasFile,
    status: hasFile ? "released" : "announced",
    added: daysFromNowFull(-30),
    sizeOnDisk: hasFile ? 14495514624 : 0,
    images: [],
    ratings: { votes: 3200, value: 7.8 },
    runtime: 138,
    qualityProfileId: 1,
    rootFolderPath: "/movies",
    tags: DEMO_RADARR_MOVIE_TAGS[id] ?? [],
    ...(hasFile
      ? {
          movieFile: {
            id: id * 10,
            movieId: id,
            relativePath: `${title.replace(/[\s:]/g, ".")}.${year}.1080p.BluRay.mkv`,
            size: 14495514624,
            quality: { quality: { name: "Bluray-1080p" } },
            mediaInfo: {
              audioChannels: 5.1,
              audioCodec: "EAC3",
              audioLanguages: id % 2 === 0 ? "eng/ger" : "eng/eng/fre",
              videoCodec: "x264",
              videoDynamicRange: "",
              videoDynamicRangeType: "",
              resolution: "1920x1080",
              subtitles: "eng",
              videoFps: 23.976,
            },
          },
        }
      : {}),
    originalLanguage: { id: 1, name: "English" },
  };
}

const DEMO_RADARR_MOVIES = [
  makeMovie(1, "Dune: Part Two", 2024, 693134, true),
  makeMovie(2, "Oppenheimer", 2023, 872585, true),
  makeMovie(3, "Interstellar", 2014, 157336, true),
  makeMovie(4, "The Batman", 2022, 414906, true),
  makeMovie(5, "Inception", 2010, 27205, true),
  makeMovie(6, "Everything Everywhere All at Once", 2022, 545611, true),
  makeMovie(7, "Deadpool & Wolverine", 2024, 779782, false),
  makeMovie(8, "Kingdom of the Planet of the Apes", 2024, 653346, false),
];

const DEMO_RADARR_QUEUE = {
  page: 1,
  pageSize: 100,
  totalRecords: 4,
  records: [
    {
      id: 101,
      movieId: 7,
      title: "Deadpool.Wolverine.2024.1080p.BluRay.x264-GROUP",
      status: "downloading",
      trackedDownloadStatus: "ok",
      trackedDownloadState: "downloading",
      statusMessages: [],
      size: 14495514624,
      sizeleft: 8674508390,
      timeleft: "01:45:00",
      estimatedCompletionTime: daysFromNowFull(0.07),
      protocol: "torrent",
      downloadClient: "qBittorrent",
      quality: { quality: { name: "Bluray-1080p" } },
      movie: makeMovie(7, "Deadpool & Wolverine", 2024, 779782, false),
    },
    {
      id: 102,
      movieId: 8,
      title: "Kingdom.of.the.Planet.of.the.Apes.2024.1080p.WEB-DL-GROUP",
      status: "queued",
      trackedDownloadStatus: "ok",
      trackedDownloadState: "queued",
      statusMessages: [],
      size: 9663676416,
      sizeleft: 9663676416,
      timeleft: null,
      protocol: "torrent",
      downloadClient: "qBittorrent",
      quality: { quality: { name: "WEBDL-1080p" } },
      movie: makeMovie(8, "Kingdom of the Planet of the Apes", 2024, 653346, false),
    },
    // Finished downloading but Radarr refuses to import it — drives the import
    // issues banner (#285) and its Force import action (#325). The "not an
    // upgrade" message is the exact scenario force import resolves, and the
    // downloadId links it to DEMO_RADARR_MANUAL_IMPORT below.
    {
      id: 103,
      movieId: 11,
      title: "Furiosa.A.Mad.Max.Saga.2024.2160p.UHD.BluRay.x265-GROUP",
      status: "completed",
      trackedDownloadStatus: "warning",
      trackedDownloadState: "importPending",
      statusMessages: [
        {
          title: "Furiosa.A.Mad.Max.Saga.2024.2160p.UHD.BluRay.x265-GROUP",
          messages: [
            "Not an upgrade for existing movie file(s). Existing quality: Bluray-1080p",
          ],
        },
      ],
      size: 62277025792,
      sizeleft: 0,
      timeleft: null,
      protocol: "torrent",
      downloadClient: "qBittorrent",
      downloadId: "DEMO-FURIOSA-2160P",
      quality: { quality: { name: "Bluray-2160p" } },
      movie: makeMovie(11, "Furiosa: A Mad Max Saga", 2024, 786892, false),
    },
    // Held by a delay profile (#484): Radarr's own pending release, which
    // /queue appends with status "delay", no trackedDownload* fields, no
    // downloadId and nothing downloaded. Its timeleft counts down to the grab.
    // Drives the dashed purple on the calendar rows, Queue tab and widget.
    {
      id: 104,
      movieId: 10,
      title: "Twisters.2024.1080p.WEB-DL.DDP5.1.H.264-GROUP",
      status: "delay",
      size: 7516192768,
      sizeleft: 7516192768,
      timeleft: "00:41:59.5123456",
      estimatedCompletionTime: daysFromNowFull(0.03),
      protocol: "usenet",
      quality: { quality: { name: "WEBDL-1080p" } },
      movie: makeMovie(10, "Twisters", 2024, 1019237, false),
    },
  ],
};

// GET /manualimport candidates for the blocked grab above — lets demo mode
// exercise the whole force-import flow (#325).
const DEMO_RADARR_MANUAL_IMPORT = [
  {
    id: 1,
    path: "/downloads/complete/Furiosa.A.Mad.Max.Saga.2024.2160p.UHD.BluRay.x265-GROUP/furiosa.a.mad.max.saga.2024.2160p.mkv",
    relativePath: "furiosa.a.mad.max.saga.2024.2160p.mkv",
    folderName: "Furiosa.A.Mad.Max.Saga.2024.2160p.UHD.BluRay.x265-GROUP",
    size: 62277025792,
    movie: makeMovie(11, "Furiosa: A Mad Max Saga", 2024, 786892, false),
    quality: { quality: { id: 19, name: "Bluray-2160p" } },
    languages: [{ id: 1, name: "English" }],
    releaseGroup: "GROUP",
    downloadId: "DEMO-FURIOSA-2160P",
    indexerFlags: 0,
    rejections: [{ reason: "Not an upgrade for existing movie file(s)" }],
  },
];

// GET /qualitydefinition — the quality list the manual-import screen offers for
// a file *arr parsed no quality off (#306). Trimmed to the common tiers.
const DEMO_ARR_QUALITY_DEFINITIONS = [
  { id: 1, title: "Unknown", weight: 1, quality: { id: 0, name: "Unknown" } },
  { id: 2, title: "SDTV", weight: 2, quality: { id: 1, name: "SDTV", resolution: 480 } },
  { id: 3, title: "HDTV-720p", weight: 3, quality: { id: 4, name: "HDTV-720p", resolution: 720 } },
  { id: 4, title: "WEBDL-1080p", weight: 4, quality: { id: 3, name: "WEBDL-1080p", resolution: 1080 } },
  { id: 5, title: "Bluray-1080p", weight: 5, quality: { id: 7, name: "Bluray-1080p", resolution: 1080 } },
  { id: 6, title: "Bluray-2160p", weight: 6, quality: { id: 19, name: "Bluray-2160p", resolution: 2160 } },
];

// GET /filesystem for the "Import from folder" browser (#470). A tiny tree: the
// server root holds the library and a downloads folder with one hand-copied
// drop; anything deeper is an empty folder, the shape the real endpoint gives
// a folder with no subfolders.
function demoArrFilesystem(path: unknown, libraryRoot: string) {
  const dir = (p: string) => ({
    type: "folder",
    name: p.split("/").filter(Boolean).pop(),
    path: p,
  });
  const at = typeof path === "string" ? path : "";
  if (at === "" || at === "/") {
    return { directories: [dir("/downloads/"), dir(`${libraryRoot}/`)], files: [] };
  }
  if (at === "/downloads/") {
    return { parent: "/", directories: [dir("/downloads/manual/")], files: [] };
  }
  return { parent: at.replace(/[^/]+\/?$/, "") || "/", directories: [], files: [] };
}

const DEMO_RADARR_WANTED = {
  page: 1,
  pageSize: 20,
  totalRecords: 2,
  records: [
    makeMovie(7, "Deadpool & Wolverine", 2024, 779782, false),
    makeMovie(8, "Kingdom of the Planet of the Apes", 2024, 653346, false),
  ],
};

const DEMO_RADARR_CALENDAR = [
  { ...makeMovie(9, "Alien: Romulus", 2024, 945961, false), digitalRelease: daysFromNow(3) },
  { ...makeMovie(10, "Twisters", 2024, 1019237, false), inCinemas: daysFromNow(-7), digitalRelease: daysFromNow(5) },
];

// The paged envelope both *arrs' /history answers with.
function arrHistoryPage<T>(records: T[]) {
  return { page: 1, pageSize: 50, totalRecords: records.length, records };
}

// Global /history, newest first. The poster map and the grab/import
// notification watchers poll it, so without a fixture every poll failed. It
// never changes, so the watchers only ever see their first-load baseline and
// never notify. No downloadId, so nothing lands in the persisted poster cache.
function makeRadarrHistoryRecord(
  id: number,
  eventType: "grabbed" | "downloadFolderImported",
  movieId: number,
  daysAgo: number,
) {
  const movie = DEMO_RADARR_MOVIES.find((m) => m.id === movieId)!;
  const release = `${movie.title.replace(/:/g, "").replace(/\s/g, ".")}.${movie.year}.1080p.BluRay.x264-GROUP`;
  return {
    id,
    eventType,
    movieId,
    sourceTitle: release,
    date: daysFromNowFull(-daysAgo),
    quality: { quality: { name: "Bluray-1080p" } },
    languages: [{ id: 1, name: "English" }],
    data:
      eventType === "grabbed"
        ? { indexer: "DemoTracker", releaseGroup: "GROUP", size: "14495514624", downloadClient: "qBittorrent", protocol: "torrent" }
        : { downloadClient: "qBittorrent", importedPath: `/movies/${movie.title} (${movie.year})/${release}.mkv` },
    movie,
  };
}

const DEMO_RADARR_HISTORY = arrHistoryPage([
  makeRadarrHistoryRecord(504, "downloadFolderImported", 1, 2),
  makeRadarrHistoryRecord(503, "grabbed", 1, 2.1),
  makeRadarrHistoryRecord(502, "downloadFolderImported", 2, 9),
  makeRadarrHistoryRecord(501, "grabbed", 2, 9.1),
]);

// --- Sonarr ---

function makeSeries(
  id: number,
  title: string,
  year: number,
  tvdbId: number,
  tmdbId: number,
) {
  return {
    id,
    title,
    sortTitle: title.toLowerCase(),
    seasonCount: 2,
    totalEpisodeCount: 16,
    episodeCount: 14,
    episodeFileCount: 14,
    sizeOnDisk: 28991029248,
    status: "continuing",
    overview: `An acclaimed series praised for its writing and performances.`,
    network: "HBO",
    year,
    tvdbId,
    // Sonarr only exposes this from 4.0.5 on; the Seerr "Requested by" block
    // keys on it (#378), so demo mode ships it like a current server would.
    tmdbId,
    monitored: true,
    added: daysFromNowFull(-60),
    images: [],
    seasons: [
      { seasonNumber: 1, monitored: true, statistics: { episodeFileCount: 8, episodeCount: 8, totalEpisodeCount: 8, sizeOnDisk: 14495514624, percentOfEpisodes: 100 } },
      { seasonNumber: 2, monitored: true, statistics: { episodeFileCount: 6, episodeCount: 6, totalEpisodeCount: 8, sizeOnDisk: 14495514624, percentOfEpisodes: 75 } },
    ],
    qualityProfileId: 1,
    rootFolderPath: "/tv",
    tags: DEMO_SONARR_SERIES_TAGS[id] ?? [],
    statistics: { seasonCount: 2, episodeFileCount: 14, episodeCount: 14, totalEpisodeCount: 16, sizeOnDisk: 28991029248, percentOfEpisodes: 87.5 },
  };
}

const DEMO_SONARR_SERIES = [
  makeSeries(1, "House of the Dragon", 2022, 362696, 94997),
  makeSeries(2, "The Last of Us", 2023, 392367, 100088),
  makeSeries(3, "Fallout", 2024, 456789, 106379),
  makeSeries(4, "Shogun", 2024, 345678, 126308),
  makeSeries(5, "Severance", 2022, 403891, 95396),
];

// The embedded `series` object on a calendar row, queue record or manual-import
// candidate: the same fixture the library list serves, so ids can never drift
// between the two.
const demoSeries = (id: number) =>
  DEMO_SONARR_SERIES.find((series) => series.id === id)!;

// Neutral episode titles, cycled per season. Demo mode needs a real episode
// list so the series screen and manual import's season/episode pickers (#306)
// are usable, but inventing 80 titles for five real shows is worse than a
// small honest pool.
const DEMO_EPISODE_TITLES = [
  "Cold Open",
  "Fault Lines",
  "The Long Way Down",
  "Static",
  "Borrowed Time",
  "The Quiet Part",
  "Fallout Shelter",
  "Last Light",
];

// Matches the season shape makeSeries reports: two seasons of eight, all of
// season 1 on disk and the last two of season 2 still missing.
function makeEpisodes(seriesId: number) {
  const out = [];
  for (const seasonNumber of [1, 2]) {
    for (let episodeNumber = 1; episodeNumber <= 8; episodeNumber += 1) {
      // Weekly airings ending on the 15th episode, so the two without a file
      // are the two most recent rather than something that aired a year ago.
      const airedDaysAgo = ((seasonNumber - 1) * 8 + episodeNumber - 15) * 7;
      const id = seriesId * 1000 + seasonNumber * 100 + episodeNumber;
      const hasFile = seasonNumber === 1 || episodeNumber <= 6;
      out.push({
        // Distinct from the calendar's 20x ids so the two fixtures can't collide.
        id,
        seriesId,
        seasonNumber,
        episodeNumber,
        title: DEMO_EPISODE_TITLES[episodeNumber - 1]!,
        airDate: daysFromNow(airedDaysAgo),
        airDateUtc: daysFromNowFull(airedDaysAgo),
        hasFile,
        episodeFileId: hasFile ? id : undefined,
        monitored: true,
      });
    }
  }
  return out;
}

const DEMO_SONARR_EPISODES = DEMO_SONARR_SERIES.flatMap((series) =>
  makeEpisodes(series.id),
);

const DEMO_SONARR_CALENDAR = [
  {
    id: 201,
    seriesId: 1,
    episodeNumber: 3,
    seasonNumber: 2,
    title: "The Burning Mill",
    airDate: daysFromNow(1),
    airDateUtc: daysFromNowFull(1),
    hasFile: false,
    monitored: true,
    series: demoSeries(1),
  },
  {
    id: 202,
    seriesId: 2,
    episodeNumber: 5,
    seasonNumber: 2,
    title: "When Winter Falls",
    airDate: daysFromNow(2),
    airDateUtc: daysFromNowFull(2),
    hasFile: false,
    monitored: true,
    series: demoSeries(2),
  },
  {
    id: 203,
    seriesId: 3,
    episodeNumber: 6,
    seasonNumber: 1,
    title: "The Radio",
    airDate: daysFromNow(3),
    airDateUtc: daysFromNowFull(3),
    hasFile: false,
    monitored: true,
    series: demoSeries(3),
  },
  {
    id: 204,
    seriesId: 5,
    episodeNumber: 2,
    seasonNumber: 2,
    title: "Goodbye, Mrs. Selvig",
    airDate: daysFromNow(5),
    airDateUtc: daysFromNowFull(5),
    hasFile: false,
    monitored: true,
    series: demoSeries(5),
  },
];

const DEMO_SONARR_QUEUE = {
  page: 1,
  pageSize: 100,
  totalRecords: 3,
  records: [
    {
      id: 301,
      seriesId: 3,
      episodeId: 3106,
      title: "Fallout.S01E06.1080p.AMZN.WEB-DL.DDP5.1.H.264-NTb",
      status: "downloading",
      trackedDownloadStatus: "ok",
      trackedDownloadState: "downloading",
      size: 2684354560,
      sizeleft: 1610612736,
      timeleft: "00:35:00",
      estimatedCompletionTime: daysFromNowFull(0.03),
      protocol: "torrent",
      quality: { quality: { name: "WEBDL-1080p" } },
      series: demoSeries(3),
    },
    // Finished downloading but Sonarr refuses to import it — drives the import
    // issues banner (#285) and its Force import action (#325); the downloadId
    // links it to DEMO_SONARR_MANUAL_IMPORT below.
    {
      id: 302,
      seriesId: 3,
      episodeId: 3107,
      title: "Fallout.S01E07.1080p.AMZN.WEB-DL.DDP5.1.H.264-NTb",
      status: "completed",
      trackedDownloadStatus: "warning",
      trackedDownloadState: "importBlocked",
      statusMessages: [
        {
          title: "Fallout.S01E07.1080p.AMZN.WEB-DL.DDP5.1.H.264-NTb",
          messages: [
            "One or more episodes expected in this release were not imported or missing",
          ],
        },
      ],
      size: 2952790016,
      sizeleft: 0,
      timeleft: null,
      protocol: "torrent",
      downloadId: "DEMO-FALLOUT-S01E07",
      quality: { quality: { name: "WEBDL-1080p" } },
      series: demoSeries(3),
    },
    // Held by a delay profile (#484), the same shape as the Radarr one: the
    // episode that aired today (S02E07, see makeEpisodes) waits out its delay,
    // so the TV grid, series screen and widget draw it dashed.
    {
      id: 303,
      seriesId: 1,
      episodeId: 1207,
      title: "House.of.the.Dragon.S02E07.1080p.WEB.H264-GROUP",
      status: "delay",
      size: 3221225472,
      sizeleft: 3221225472,
      timeleft: "00:17:59.8765432",
      estimatedCompletionTime: daysFromNowFull(0.0125),
      protocol: "usenet",
      quality: { quality: { name: "WEBDL-1080p" } },
      series: demoSeries(1),
    },
  ],
};

// GET /manualimport candidates for the blocked grab above — lets demo mode
// exercise the whole force-import flow (#325).
const DEMO_SONARR_MANUAL_IMPORT = [
  {
    id: 1,
    path: "/downloads/complete/Fallout.S01E07.1080p.AMZN.WEB-DL.DDP5.1.H.264-NTb/fallout.s01e07.1080p.mkv",
    relativePath: "fallout.s01e07.1080p.mkv",
    folderName: "Fallout.S01E07.1080p.AMZN.WEB-DL.DDP5.1.H.264-NTb",
    size: 2952790016,
    series: demoSeries(3),
    seasonNumber: 1,
    episodes: [{ id: 3107 }],
    episodeFileId: 0,
    releaseType: "singleEpisode",
    quality: { quality: { id: 3, name: "WEBDL-1080p" } },
    languages: [{ id: 1, name: "English" }],
    releaseGroup: "NTb",
    downloadId: "DEMO-FALLOUT-S01E07",
    indexerFlags: 0,
    rejections: [
      {
        reason:
          "One or more episodes expected in this release were not imported or missing",
      },
    ],
  },
];

// Global /history, as DEMO_RADARR_HISTORY: polled, static, no downloadId.
function makeSonarrHistoryRecord(
  id: number,
  eventType: "grabbed" | "downloadFolderImported",
  episodeId: number,
  daysAgo: number,
) {
  const episode = DEMO_SONARR_EPISODES.find((e) => e.id === episodeId)!;
  const series = demoSeries(episode.seriesId);
  const code = `S${String(episode.seasonNumber).padStart(2, "0")}E${String(episode.episodeNumber).padStart(2, "0")}`;
  const release = `${series.title.replace(/\s/g, ".")}.${code}.1080p.WEB-DL.DDP5.1.H.264-NTb`;
  return {
    id,
    eventType,
    seriesId: series.id,
    episodeId,
    sourceTitle: release,
    date: daysFromNowFull(-daysAgo),
    quality: { quality: { name: "WEBDL-1080p" } },
    languages: [{ id: 1, name: "English" }],
    data:
      eventType === "grabbed"
        ? { indexer: "DemoTracker", releaseGroup: "NTb", size: "2684354560", downloadClient: "qBittorrent", protocol: "torrent" }
        : { downloadClient: "qBittorrent", importedPath: `/tv/${series.title}/Season ${episode.seasonNumber}/${release}.mkv` },
    series,
    episode,
  };
}

const DEMO_SONARR_HISTORY = arrHistoryPage([
  makeSonarrHistoryRecord(604, "downloadFolderImported", 1206, 6),
  makeSonarrHistoryRecord(603, "grabbed", 1206, 6.1),
  makeSonarrHistoryRecord(602, "downloadFolderImported", 2206, 6.5),
  makeSonarrHistoryRecord(601, "grabbed", 2206, 6.6),
]);

// --- Lidarr ---

function makeArtist(
  id: number,
  name: string,
  foreignId: string,
  albumCount: number,
  trackCount: number,
  fileCount: number,
  status = "continuing",
) {
  return {
    id,
    artistName: name,
    foreignArtistId: foreignId,
    sortName: name.toLowerCase(),
    overview: `${name} is an acclaimed act with a deep, genre-defining catalog.`,
    artistType: "Group",
    status,
    ended: status === "ended",
    monitored: true,
    qualityProfileId: 1,
    metadataProfileId: 1,
    rootFolderPath: "/music",
    path: `/music/${name}`,
    tags: DEMO_LIDARR_ARTIST_TAGS[id] ?? [],
    genres: ["Rock", "Electronic"],
    images: [],
    added: daysFromNowFull(-180),
    statistics: {
      albumCount,
      trackFileCount: fileCount,
      trackCount,
      totalTrackCount: trackCount,
      sizeOnDisk: fileCount * 8_000_000,
      percentOfTracks: trackCount ? (fileCount / trackCount) * 100 : 0,
    },
  };
}

function makeAlbum(
  id: number,
  title: string,
  artistId: number,
  year: number,
  trackCount: number,
  fileCount: number,
) {
  return {
    id,
    title,
    artistId,
    foreignAlbumId: `album-${id}`,
    overview: `${title} is a landmark release.`,
    monitored: true,
    albumType: "Album",
    releaseDate: `${year}-05-01`,
    genres: ["Rock"],
    images: [],
    duration: trackCount * 240_000,
    mediumCount: 1,
    statistics: {
      trackFileCount: fileCount,
      trackCount,
      totalTrackCount: trackCount,
      sizeOnDisk: fileCount * 8_000_000,
      percentOfTracks: trackCount ? (fileCount / trackCount) * 100 : 0,
    },
  };
}

const DEMO_LIDARR_ARTISTS = [
  makeArtist(1, "Radiohead", "a74b1b7f-71a5-4011-9441-d0b5e4122711", 9, 92, 92),
  makeArtist(2, "Daft Punk", "056e4f3e-d505-4dad-8ec1-d04f521cbb56", 4, 41, 28),
  makeArtist(3, "Pink Floyd", "83d91898-7763-47d7-b03b-b92132375c47", 15, 165, 165, "ended"),
];

const DEMO_LIDARR_ALBUMS = [
  { ...makeAlbum(11, "OK Computer", 1, 1997, 12, 12), artist: DEMO_LIDARR_ARTISTS[0] },
  { ...makeAlbum(12, "In Rainbows", 1, 2007, 10, 10), artist: DEMO_LIDARR_ARTISTS[0] },
  { ...makeAlbum(21, "Discovery", 2, 2001, 14, 14), artist: DEMO_LIDARR_ARTISTS[1] },
  { ...makeAlbum(22, "Random Access Memories", 2, 2013, 13, 6), artist: DEMO_LIDARR_ARTISTS[1] },
  { ...makeAlbum(31, "The Dark Side of the Moon", 3, 1973, 10, 10), artist: DEMO_LIDARR_ARTISTS[2] },
];

const DEMO_LIDARR_TRACKS = [
  { id: 1101, title: "Airbag", trackNumber: "1", absoluteTrackNumber: 1, duration: 284_000, mediumNumber: 1, hasFile: true, albumId: 11, artistId: 1 },
  { id: 1102, title: "Paranoid Android", trackNumber: "2", absoluteTrackNumber: 2, duration: 383_000, mediumNumber: 1, hasFile: true, albumId: 11, artistId: 1 },
  { id: 1103, title: "Subterranean Homesick Alien", trackNumber: "3", absoluteTrackNumber: 3, duration: 267_000, mediumNumber: 1, hasFile: true, albumId: 11, artistId: 1 },
  { id: 1104, title: "Exit Music (For a Film)", trackNumber: "4", absoluteTrackNumber: 4, duration: 264_000, mediumNumber: 1, hasFile: true, albumId: 11, artistId: 1 },
];

const DEMO_LIDARR_QUEUE = {
  page: 1,
  pageSize: 100,
  totalRecords: 2,
  records: [
    {
      id: 401,
      artistId: 2,
      albumId: 22,
      title: "Daft.Punk.Random.Access.Memories.2013.FLAC",
      status: "downloading",
      trackedDownloadStatus: "ok",
      trackedDownloadState: "downloading",
      statusMessages: [],
      size: 524_288_000,
      sizeleft: 262_144_000,
      timeleft: "00:08:00",
      estimatedCompletionTime: daysFromNowFull(0.01),
      protocol: "torrent",
      downloadClient: "qBittorrent",
      quality: { quality: { name: "FLAC" } },
      artist: DEMO_LIDARR_ARTISTS[1],
      album: DEMO_LIDARR_ALBUMS[3],
    },
    // Finished downloading but Lidarr refuses to import it — drives the queue
    // issues banner (#285) on the Music screen, matching Radarr and Sonarr.
    {
      id: 402,
      artistId: 1,
      albumId: 11,
      title: "Radiohead.OK.Computer.1997.24bit.96kHz.FLAC",
      status: "completed",
      trackedDownloadStatus: "warning",
      trackedDownloadState: "importPending",
      statusMessages: [
        {
          title: "Radiohead.OK.Computer.1997.24bit.96kHz.FLAC",
          messages: [
            "No files found are eligible for import in /downloads/complete/Radiohead.OK.Computer.1997.24bit.96kHz.FLAC",
          ],
        },
      ],
      size: 1_073_741_824,
      sizeleft: 0,
      timeleft: null,
      protocol: "torrent",
      downloadClient: "qBittorrent",
      quality: { quality: { name: "FLAC 24bit" } },
      artist: DEMO_LIDARR_ARTISTS[0],
      album: DEMO_LIDARR_ALBUMS[0],
    },
  ],
};

const DEMO_LIDARR_WANTED = {
  page: 1,
  pageSize: 20,
  totalRecords: 1,
  records: [DEMO_LIDARR_ALBUMS[3]],
};

// --- Overseerr ---

// The tmdbIds match DEMO_RADARR_MOVIES / DEMO_SONARR_SERIES so the movie and
// series detail screens can resolve a "Requested by" row from them (#378).
const DEMO_OVERSEERR_REQUESTS = {
  pageInfo: { pages: 1, pageSize: 10, results: 3, page: 1 },
  results: [
    {
      id: 1,
      status: 1,
      is4k: false,
      media: { id: 101, mediaType: "movie", tmdbId: 779782, status: 3, createdAt: daysFromNowFull(-2), updatedAt: daysFromNowFull(-1) },
      createdAt: daysFromNowFull(-2),
      updatedAt: daysFromNowFull(-1),
      requestedBy: { id: 1, displayName: "John Smith" },
    },
    {
      id: 2,
      status: 1,
      is4k: false,
      media: { id: 102, mediaType: "tv", tmdbId: 106379, tvdbId: 456789, status: 2, createdAt: daysFromNowFull(-3), updatedAt: daysFromNowFull(-3) },
      createdAt: daysFromNowFull(-3),
      updatedAt: daysFromNowFull(-3),
      requestedBy: { id: 2, displayName: "Sarah Connor" },
    },
    {
      id: 3,
      status: 2,
      is4k: true,
      media: { id: 103, mediaType: "movie", tmdbId: 545611, status: 5, createdAt: daysFromNowFull(-7), updatedAt: daysFromNowFull(-5) },
      createdAt: daysFromNowFull(-7),
      updatedAt: daysFromNowFull(-5),
      requestedBy: { id: 3, displayName: "Alex Johnson" },
      modifiedBy: { id: 1, displayName: "Admin" },
    },
  ],
};

/**
 * The TMDB id in `/movie/{id}` or `/tv/{id}`, or null when the path is a
 * sub-route of one (`/movie/{id}/recommendations`, `/tv/{id}/season/1`) that
 * these fixtures do not answer.
 */
function seerrTmdbIdFromPath(path: string, prefix: string): number | null {
  if (!path.startsWith(prefix)) return null;
  const rest = path.slice(prefix.length);
  return /^\d+$/.test(rest) ? Number(rest) : null;
}

/**
 * The `mediaInfo` a details call carries for a title demo mode "tracks": the
 * matching rows from DEMO_OVERSEERR_REQUESTS, shaped the way Seerr's
 * Media.getMedia does (#378). An untracked tmdbId gets no mediaInfo at all,
 * which is exactly how a hand-added movie behaves against a real server.
 */
function demoSeerrMediaInfo(mediaType: "movie" | "tv", tmdbId: number) {
  const requests = DEMO_OVERSEERR_REQUESTS.results.filter(
    (r) => r.media.mediaType === mediaType && r.media.tmdbId === tmdbId,
  );
  if (requests.length === 0) return {};
  return {
    mediaInfo: {
      id: requests[0]!.media.id,
      status: requests[0]!.media.status,
      requests: requests.map((r) => ({
        id: r.id,
        status: r.status,
        is4k: r.is4k,
        createdAt: r.createdAt,
        requestedBy: r.requestedBy,
      })),
    },
  };
}

// The accounts behind the requests above, for the "Request As" pickers (#332).
const DEMO_OVERSEERR_USERS = {
  pageInfo: { pages: 1, pageSize: 100, results: 3, page: 1 },
  results: [
    { id: 1, displayName: "John Smith", requestCount: 12 },
    { id: 2, displayName: "Sarah Connor", requestCount: 5 },
    { id: 3, displayName: "Alex Johnson", requestCount: 3 },
  ],
};

// The account demo mode acts as (#332). ADMIN (bit 2) short-circuits every
// permission check upstream, so demo keeps every control visible.
const DEMO_SEERR_ME = { id: 1, displayName: "John Smith", permissions: 2, avatar: "" };

// GET /settings/public is anonymous and tells the editor which sign-in
// methods the server offers; a Jellyfin-backed Seerr with everything on.
const DEMO_SEERR_PUBLIC_SETTINGS = {
  localLogin: true,
  mediaServerLogin: true,
  mediaServerType: 2,
  newPlexLogin: true,
  applicationTitle: "Seerr",
};

const DEMO_OVERSEERR_REQUEST_COUNT = {
  total: 3,
  movie: 2,
  tv: 1,
  pending: 2,
  approved: 1,
  declined: 0,
  processing: 1,
  available: 1,
};

const DEMO_OVERSEERR_SEARCH = {
  page: 1,
  totalPages: 2,
  totalResults: 12,
  results: [
    { id: 779782, mediaType: "movie", title: "Deadpool & Wolverine", overview: "Deadpool is recruited by the TVA.", posterPath: "/8cdWjvZQUExUUTzyp4t6EDMubfO.jpg", releaseDate: "2024-07-26", voteAverage: 7.8, mediaInfo: { status: 3 } },
    { id: 693134, mediaType: "movie", title: "Dune: Part Two", overview: "Paul Atreides unites with the Fremen.", posterPath: "/8b8R8l88Qje9dn9OE8PY05Nxl1X.jpg", releaseDate: "2024-03-01", voteAverage: 8.2, mediaInfo: { status: 5 } },
    { id: 872585, mediaType: "movie", title: "Oppenheimer", overview: "The story of J. Robert Oppenheimer.", posterPath: "/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg", releaseDate: "2023-07-21", voteAverage: 8.1, mediaInfo: { status: 5 } },
    { id: 762441, mediaType: "movie", title: "A Quiet Place: Day One", overview: "New York City faces the apocalypse.", posterPath: "/yrpP9gPaPsYJXMmBhDcChCMIXkv.jpg", releaseDate: "2024-06-28", voteAverage: 7.0 },
    { id: 114472, mediaType: "tv", name: "Fallout", overview: "Survivors compete in a post-apocalyptic future.", posterPath: "/AnsSKR4UlA3n4Xd2Kp95SKfNtV6.jpg", firstAirDate: "2024-04-11", voteAverage: 8.5, mediaInfo: { status: 5 } },
    { id: 87108, mediaType: "tv", name: "Chernobyl", overview: "The true story of the nuclear catastrophe.", posterPath: "/hlLXt2tOPT6RRnjiUmoxyG1LTFi.jpg", firstAirDate: "2019-05-06", voteAverage: 9.3 },
  ],
};

function demoSeerrCredits(director: string, writer: string, actors: [string, string, string?][]) {
  return {
    cast: actors.map(([name, character, profilePath], order) => ({
      id: order + 1, name, character, profilePath, order,
    })),
    crew: [{ name: director, job: "Director" }, { name: writer, job: "Writer" }],
  };
}

const DEMO_SEERR_FILMS = [
  {
    id: 779782, imdbId: "tt6263850", runtime: 128, budget: 200000000, revenue: 1338073645,
    studio: "Marvel Studios", genres: ["Action", "Comedy"], rating: "R",
    digital: "2024-10-01", physical: "2024-10-22",
    credits: demoSeerrCredits("Shawn Levy", "Rhett Reese", [
      ["Ryan Reynolds", "Wade Wilson", "/4SYTH5FdB0dAORV98Nwg3llgVnY.jpg"],
      ["Hugh Jackman", "Logan"], ["Emma Corrin", "Cassandra Nova"],
    ]),
  },
  {
    id: 693134, imdbId: "tt15239678", runtime: 167, budget: 190000000, revenue: 714444358,
    studio: "Legendary Pictures", genres: ["Science Fiction", "Adventure"], rating: "PG-13",
    digital: "2024-04-16", physical: "2024-05-14",
    credits: demoSeerrCredits("Denis Villeneuve", "Jon Spaihts", [
      ["Timothée Chalamet", "Paul Atreides"], ["Zendaya", "Chani"],
    ]),
  },
  {
    id: 872585, imdbId: "tt15398776", runtime: 181, budget: 100000000, revenue: 975811278,
    studio: "Syncopy", genres: ["Drama", "History"], rating: "R",
    digital: "2023-11-21", physical: "2023-11-21",
    credits: demoSeerrCredits("Christopher Nolan", "Christopher Nolan", [
      ["Cillian Murphy", "J. Robert Oppenheimer"], ["Emily Blunt", "Kitty Oppenheimer"],
    ]),
  },
  {
    id: 762441, imdbId: "tt13433802", runtime: 99, budget: 67000000, revenue: 261786322,
    studio: "Platinum Dunes", genres: ["Horror", "Thriller"], rating: "PG-13",
    digital: "2024-07-30", physical: "2024-10-08",
    credits: demoSeerrCredits("Michael Sarnoski", "Michael Sarnoski", [
      ["Lupita Nyong'o", "Samira"], ["Joseph Quinn", "Eric"],
    ]),
  },
];

function demoSeerrFilmDetails(id: number) {
  const film = DEMO_SEERR_FILMS.find((f) => f.id === id);
  const item = DEMO_OVERSEERR_SEARCH.results.find((r) => r.id === id);
  if (!film || !item) return {};
  return {
    title: item.title, releaseDate: item.releaseDate, status: "Released",
    tagline: id === 693134 ? "Long live the fighters." : undefined,
    imdbId: film.imdbId, runtime: film.runtime, budget: film.budget, revenue: film.revenue,
    genres: film.genres.map((name) => ({ name })), credits: film.credits,
    originalLanguage: "en", spokenLanguages: [{ iso_639_1: "en", english_name: "English" }],
    productionCompanies: [{ name: film.studio }],
    releases: { results: [{ iso_3166_1: "US", release_dates: [
      { type: 3, release_date: item.releaseDate, certification: film.rating },
      { type: 4, release_date: film.digital },
      { type: 5, release_date: film.physical },
    ] }] },
  };
}

function demoSeerrSeriesDetails(id: number) {
  const chernobyl = id === 87108;
  if (!chernobyl && id !== 106379 && id !== 114472) return {};
  return {
    name: chernobyl ? "Chernobyl" : "Fallout",
    externalIds: { imdbId: chernobyl ? "tt7366338" : "tt12637874" },
    status: chernobyl ? "Ended" : "Returning Series",
    firstAirDate: chernobyl ? "2019-05-06" : "2024-04-11",
    lastAirDate: chernobyl ? "2019-06-03" : "2026-02-04",
    episodeRunTime: [60], numberOfSeasons: chernobyl ? 1 : 2, numberOfEpisodes: chernobyl ? 5 : 16,
    genres: [{ name: "Drama" }, { name: chernobyl ? "History" : "Science Fiction" }],
    originalLanguage: "en", spokenLanguages: [{ iso_639_1: "en", englishName: "English" }],
    productionCompanies: [{ name: chernobyl ? "Sister Pictures" : "Kilter Films" }],
    networks: [{ name: chernobyl ? "HBO" : "Prime Video" }],
    contentRatings: { results: [{ iso_3166_1: "US", rating: "TV-MA" }] },
    createdBy: chernobyl ? [{ name: "Craig Mazin" }] : [{ name: "Geneva Robertson-Dworet" }, { name: "Graham Wagner" }],
    credits: chernobyl
      ? demoSeerrCredits("Johan Renck", "Craig Mazin", [["Jared Harris", "Valery Legasov"], ["Emily Watson", "Ulana Khomyuk"]])
      : demoSeerrCredits("Jonathan Nolan", "Graham Wagner", [["Ella Purnell", "Lucy"], ["Walton Goggins", "The Ghoul"], ["Aaron Moten", "Maximus"]]),
  };
}

// --- Tautulli ---

const DEMO_TAUTULLI_ACTIVITY = {
  stream_count: "2",
  stream_count_direct_play: 1,
  stream_count_direct_stream: 0,
  stream_count_transcode: 1,
  // kbps — consistent with the two demo sessions below (8000 + 6000).
  total_bandwidth: 14000,
  wan_bandwidth: 8000,
  lan_bandwidth: 6000,
  sessions: [
    {
      session_key: "abc123",
      session_id: "sess1",
      media_type: "movie",
      title: "Dune: Part Two",
      parent_title: "",
      grandparent_title: "",
      full_title: "Dune: Part Two",
      year: "2024",
      thumb: "",
      parent_thumb: "",
      grandparent_thumb: "",
      state: "playing",
      progress_percent: "47",
      transcode_decision: "direct play",
      video_resolution: "1080",
      stream_video_resolution: "1080",
      bandwidth: "8000",
      quality_profile: "Original",
      user: "john_smith",
      player: "Apple TV 4K",
      platform: "tvOS",
      product: "Plex for Apple TV",
      duration: "9960000",
      view_offset: "4681200",
      ip_address: "192.168.1.45",
      video_decision: "direct play",
      audio_decision: "direct play",
      subtitle_decision: "",
      video_codec: "hevc",
      stream_video_codec: "hevc",
      video_full_resolution: "1080p",
      stream_video_full_resolution: "1080p",
      audio_codec: "eac3",
      stream_audio_codec: "eac3",
      audio_channel_layout: "5.1",
      stream_audio_channel_layout: "5.1",
      subtitle_codec: "",
      subtitle_language: "",
      container: "mkv",
      stream_container: "mkv",
      bitrate: "8000",
      stream_bitrate: "8000",
      video_bitrate: "7232",
      stream_video_bitrate: "7232",
      audio_bitrate: "768",
      stream_audio_bitrate: "768",
    },
    {
      session_key: "def456",
      session_id: "sess2",
      media_type: "episode",
      title: "The Big Door Prize",
      parent_title: "Season 1",
      grandparent_title: "Fallout",
      full_title: "Fallout - The Big Door Prize",
      parent_media_index: "1",
      media_index: "5",
      year: "2024",
      thumb: "",
      parent_thumb: "",
      grandparent_thumb: "",
      state: "playing",
      progress_percent: "23",
      transcode_decision: "transcode",
      video_resolution: "1080",
      stream_video_resolution: "720",
      bandwidth: "6000",
      quality_profile: "4 Mbps 720p",
      user: "sarah_c",
      player: "Chrome",
      platform: "Chrome",
      product: "Plex Web",
      duration: "3720000",
      view_offset: "855600",
      ip_address: "74.125.100.1",
      video_decision: "transcode",
      audio_decision: "transcode",
      subtitle_decision: "burn",
      video_codec: "hevc",
      stream_video_codec: "h264",
      video_full_resolution: "1080p",
      stream_video_full_resolution: "720p",
      audio_codec: "truehd",
      stream_audio_codec: "aac",
      audio_channel_layout: "7.1",
      stream_audio_channel_layout: "2.0",
      subtitle_codec: "pgs",
      subtitle_language: "English",
      container: "mkv",
      stream_container: "mp4",
      bitrate: "9000",
      stream_bitrate: "6000",
      video_bitrate: "9000",
      stream_video_bitrate: "5232",
      audio_bitrate: "1509",
      stream_audio_bitrate: "256",
    },
  ],
};

const DEMO_TAUTULLI_HISTORY = {
  draw: 1,
  recordsTotal: 50,
  recordsFiltered: 50,
  data: [
    { reference_id: 1, row_id: 1, id: 1001, date: NOW_TS - 3600, started: NOW_TS - 7200, stopped: NOW_TS - 3600, duration: 3600, paused_counter: 0, user: "john_smith", friendly_name: "John Smith", platform: "tvOS", player: "Apple TV 4K", full_title: "Oppenheimer", title: "Oppenheimer", parent_title: "", grandparent_title: "", year: 2023, media_type: "movie", thumb: "", percent_complete: 100, watched_status: 1 },
    { reference_id: 2, row_id: 2, id: 1002, date: NOW_TS - 86400, started: NOW_TS - 90000, stopped: NOW_TS - 86400, duration: 3600, paused_counter: 120, user: "sarah_c", friendly_name: "Sarah Connor", platform: "Chrome", player: "Plex Web", full_title: "Fallout - The Big Door Prize", title: "The Big Door Prize", parent_title: "Season 1", grandparent_title: "Fallout", year: 2024, media_type: "episode", thumb: "", percent_complete: 85, watched_status: 0 },
    { reference_id: 3, row_id: 3, id: 1003, date: NOW_TS - 172800, started: NOW_TS - 179200, stopped: NOW_TS - 172800, duration: 6400, paused_counter: 0, user: "john_smith", friendly_name: "John Smith", platform: "tvOS", player: "Apple TV 4K", full_title: "Dune: Part Two", title: "Dune: Part Two", parent_title: "", grandparent_title: "", year: 2024, media_type: "movie", thumb: "", percent_complete: 100, watched_status: 1 },
  ],
};

const DEMO_TAUTULLI_LIBRARIES = {
  data: [
    { section_id: 1, section_name: "Movies", section_type: "movie", count: "847" },
    { section_id: 2, section_name: "TV Shows", section_type: "show", count: "142", parent_count: "621", child_count: "11847" },
    { section_id: 3, section_name: "Music", section_type: "artist", count: "38", parent_count: "214", child_count: "3891" },
  ],
};

const DEMO_TAUTULLI_SERVER_IDENTITY = {
  machine_identifier: "a1b2c3d4e5f6a7b8c9d0",
  version: "2.13.4",
};

// --- Tracearr ---
// Shapes match the read-only public API (/api/v1/public). posterUrl is null in
// demo mode (no image proxy), so tiles fall back to the placeholder.

const DEMO_TRACEARR_STREAMS = {
  data: [
    {
      id: "11111111-1111-1111-1111-111111111111",
      serverId: "aaaaaaaa-0000-0000-0000-000000000001",
      serverName: "Main Plex",
      username: "john_smith",
      userAvatarUrl: null,
      mediaTitle: "Dune: Part Two",
      mediaType: "movie",
      showTitle: null,
      seasonNumber: null,
      episodeNumber: null,
      year: 2024,
      durationMs: 9960000,
      state: "playing",
      progressMs: 4681200,
      startedAt: new Date((NOW_TS - 2800) * 1000).toISOString(),
      thumbPath: null,
      posterUrl: null,
      isTranscode: false,
      videoDecision: "directplay",
      audioDecision: "directplay",
      resolution: "4K",
      device: "Apple TV",
      player: "Plex for Apple TV",
      product: "Plex for Apple TV",
      platform: "tvOS",
    },
    {
      id: "22222222-2222-2222-2222-222222222222",
      serverId: "aaaaaaaa-0000-0000-0000-000000000002",
      serverName: "Jellyfin",
      username: "sarah_c",
      userAvatarUrl: null,
      mediaTitle: "The Big Door Prize",
      mediaType: "episode",
      showTitle: "Fallout",
      seasonNumber: 1,
      episodeNumber: 3,
      year: 2024,
      durationMs: 3720000,
      state: "paused",
      progressMs: 855600,
      startedAt: new Date((NOW_TS - 1200) * 1000).toISOString(),
      thumbPath: null,
      posterUrl: null,
      isTranscode: true,
      videoDecision: "transcode",
      audioDecision: "copy",
      resolution: "1080p",
      device: "Chrome",
      player: "Jellyfin Web",
      product: "Jellyfin Web",
      platform: "Chrome",
    },
  ],
  summary: {
    total: 2,
    transcodes: 1,
    directStreams: 0,
    directPlays: 1,
    totalBitrate: "22.5 Mbps",
  },
};

const DEMO_TRACEARR_HISTORY = {
  data: [
    {
      id: "aaaa1111-0000-0000-0000-000000000001",
      serverId: "aaaaaaaa-0000-0000-0000-000000000001",
      serverName: "Main Plex",
      state: "stopped",
      mediaTitle: "Oppenheimer",
      mediaType: "movie",
      showTitle: null,
      seasonNumber: null,
      episodeNumber: null,
      year: 2023,
      durationMs: 3600000,
      progressMs: 3600000,
      totalDurationMs: 3600000,
      startedAt: new Date((NOW_TS - 7200) * 1000).toISOString(),
      stoppedAt: new Date((NOW_TS - 3600) * 1000).toISOString(),
      watched: true,
      resolution: "4K",
      thumbPath: null,
      posterUrl: null,
      device: "Apple TV",
      player: "Plex for Apple TV",
      platform: "tvOS",
      user: { id: "u1", username: "john_smith", thumbUrl: null, avatarUrl: null },
    },
    {
      id: "aaaa1111-0000-0000-0000-000000000002",
      serverId: "aaaaaaaa-0000-0000-0000-000000000002",
      serverName: "Jellyfin",
      state: "stopped",
      mediaTitle: "The Big Door Prize",
      mediaType: "episode",
      showTitle: "Fallout",
      seasonNumber: 1,
      episodeNumber: 3,
      year: 2024,
      durationMs: 3060000,
      progressMs: 3060000,
      totalDurationMs: 3720000,
      startedAt: new Date((NOW_TS - 90000) * 1000).toISOString(),
      stoppedAt: new Date((NOW_TS - 86400) * 1000).toISOString(),
      watched: false,
      resolution: "1080p",
      thumbPath: null,
      posterUrl: null,
      device: "Chrome",
      player: "Jellyfin Web",
      platform: "Chrome",
      user: { id: "u2", username: "sarah_c", thumbUrl: null, avatarUrl: null },
    },
  ],
  meta: { total: 2, page: 1, pageSize: 30 },
};

// --- Prowlarr ---

const DEMO_PROWLARR_INDEXERS = [
  { id: 1, name: "RARBG", protocol: "torrent", enable: true, priority: 25, added: daysFromNowFull(-90), fields: [], tags: [], appProfileId: 1 },
  { id: 2, name: "1337x", protocol: "torrent", enable: true, priority: 25, added: daysFromNowFull(-90), fields: [], tags: [], appProfileId: 1 },
  { id: 3, name: "NZBgeek", protocol: "usenet", enable: true, priority: 25, added: daysFromNowFull(-60), fields: [], tags: [], appProfileId: 1 },
  { id: 4, name: "The Pirate Bay", protocol: "torrent", enable: false, priority: 50, added: daysFromNowFull(-120), fields: [], tags: [], appProfileId: 1 },
  { id: 5, name: "NZBHydra2", protocol: "usenet", enable: true, priority: 25, added: daysFromNowFull(-45), fields: [], tags: [], appProfileId: 1 },
  { id: 6, name: "EZTV", protocol: "torrent", enable: true, priority: 25, added: daysFromNowFull(-75), fields: [], tags: [], appProfileId: 1 },
];

// Health "Test all" (#268). Mirrors the real ProviderControllerBase.TestAll
// shape and covers only the ENABLED indexers above (the server skips disabled
// ones), with 1337x failing so it lines up with DEMO_PROWLARR_HEALTH's message.
const DEMO_PROWLARR_TESTALL = [
  { id: 1, isValid: true, validationFailures: [] },
  {
    id: 2,
    isValid: false,
    validationFailures: [
      {
        propertyName: "",
        errorMessage: "Unable to connect to indexer, please check your DNS settings",
      },
    ],
  },
  { id: 3, isValid: true, validationFailures: [] },
  { id: 5, isValid: true, validationFailures: [] },
  { id: 6, isValid: true, validationFailures: [] },
];

const DEMO_PROWLARR_INDEXER_STATUSES = [
  { indexerId: 4, disabledTill: daysFromNowFull(2), mostRecentFailure: daysFromNowFull(-1), initialFailure: daysFromNowFull(-3) },
];

const DEMO_PROWLARR_STATS = {
  indexers: [
    { indexerId: 1, indexerName: "RARBG", averageResponseTime: 312, numberOfQueries: 847, numberOfGrabs: 124, numberOfFailures: 3 },
    { indexerId: 2, indexerName: "1337x", averageResponseTime: 445, numberOfQueries: 623, numberOfGrabs: 89, numberOfFailures: 7 },
    { indexerId: 3, indexerName: "NZBgeek", averageResponseTime: 287, numberOfQueries: 412, numberOfGrabs: 56, numberOfFailures: 1 },
    { indexerId: 5, indexerName: "NZBHydra2", averageResponseTime: 198, numberOfQueries: 291, numberOfGrabs: 42, numberOfFailures: 0 },
    { indexerId: 6, indexerName: "EZTV", averageResponseTime: 521, numberOfQueries: 189, numberOfGrabs: 23, numberOfFailures: 12 },
  ],
};

const DEMO_PROWLARR_SEARCH_RESULTS = [
  { guid: "prowlarr-1-tt123456", indexerId: 1, indexer: "RARBG", title: "Demo.Movie.2024.1080p.BluRay.x264-GROUP", size: 9663676416, publishDate: daysFromNowFull(-2), categories: [{ id: 2000, name: "Movies" }], seeders: 482, leechers: 23, protocol: "torrent", age: 2, ageMinutes: 2880 },
  { guid: "prowlarr-2-tt789012", indexerId: 2, indexer: "1337x", title: "Demo.Movie.2024.2160p.UHD.BluRay.HDR.x265-GROUP", size: 48318382080, publishDate: daysFromNowFull(-3), categories: [{ id: 2000, name: "Movies" }], seeders: 127, leechers: 8, protocol: "torrent", age: 3, ageMinutes: 4320 },
];

// --- Jackett ---

// Torznab t=indexers response — a raw XML string because the real endpoint is
// XML and services/jackett-api.ts parses whatever serviceRequest returns.
const DEMO_JACKETT_INDEXERS_XML = `<?xml version="1.0" encoding="utf-8"?>
<indexers>
  <indexer id="1337x" configured="true">
    <title>1337x</title>
    <description>1337x is a Public torrent site that offers verified torrent downloads</description>
    <link>https://1337x.to/</link>
    <language>en-US</language>
    <type>public</type>
  </indexer>
  <indexer id="eztv" configured="true">
    <title>EZTV</title>
    <description>EZTV is a Public torrent site for TV shows</description>
    <link>https://eztvx.to/</link>
    <language>en-US</language>
    <type>public</type>
  </indexer>
  <indexer id="demo-tracker" configured="true">
    <title>DemoTracker</title>
    <description>A Private tracker for demo releases</description>
    <link>https://demo-tracker.example/</link>
    <language>en-US</language>
    <type>private</type>
  </indexer>
</indexers>`;

// JSON manual-search response. One magnet-only and one Link-only release so
// the grab sheet's uri fallback chain is exercised in demo mode.
// --- NZBHydra2 ---
// Timestamps are epoch SECONDS, matching the shape NZBHydra2 actually emits
// (see parseHydraTimestamp in lib/nzbhydra2-normalize.ts), so demo mode
// exercises the same normalizer path a real server does.
function hydraSeconds(days: number): number {
  return (Date.now() + days * 86_400_000) / 1000;
}

const DEMO_NZBHYDRA2_CAPS = {
  server: {
    attributes: {
      appversion: "8.9.0",
      version: "0.1",
      title: "NZBHydra 2",
      url: "https://github.com/theotherp/nzbhydra2",
    },
  },
  limits: { attributes: { max: "100", default: "100" } },
  searching: {},
  categories: { category: [] },
};

const DEMO_NZBHYDRA2_INDEXERS = [
  {
    indexer: "DemoNZB",
    state: "ENABLED",
    level: 0,
    disabledUntil: null,
    lastError: null,
    apiResetTime: hydraSeconds(0.4),
    downloadResetTime: null,
    apiHits: 46,
    apiHitLimit: 100,
    downloadHits: 3,
    downloadHitLimit: 10,
    vipExpirationDate: "Lifetime",
  },
  {
    indexer: "DemoUsenet",
    state: "ENABLED",
    level: 0,
    disabledUntil: null,
    lastError: null,
    apiResetTime: null,
    downloadResetTime: null,
    apiHits: 12,
    apiHitLimit: null,
    downloadHits: 1,
    downloadHitLimit: null,
    // Inside the 7-day warning window, so the expiry badge is exercised.
    vipExpirationDate: daysFromNow(4),
  },
  {
    indexer: "DemoFlaky",
    state: "DISABLED_SYSTEM_TEMPORARY",
    level: 2,
    disabledUntil: hydraSeconds(0.02),
    lastError: "Connection timed out after 30000ms",
    apiResetTime: null,
    downloadResetTime: null,
    apiHits: 4,
    apiHitLimit: 50,
    downloadHits: 0,
    downloadHitLimit: null,
    vipExpirationDate: null,
  },
  {
    indexer: "DemoRetired",
    state: "DISABLED_USER",
    level: 0,
    disabledUntil: null,
    lastError: null,
    apiResetTime: null,
    downloadResetTime: null,
    apiHits: null,
    apiHitLimit: null,
    downloadHits: null,
    downloadHitLimit: null,
    vipExpirationDate: null,
  },
];

const DEMO_NZBHYDRA2_STATS = {
  indexerApiAccessStats: [
    { indexerName: "DemoNZB", percentSuccessful: 99, percentConnectionError: 1, averageAccessesPerDay: 41.2 },
    { indexerName: "DemoUsenet", percentSuccessful: 96, percentConnectionError: 4, averageAccessesPerDay: 18.7 },
    { indexerName: "DemoFlaky", percentSuccessful: 62, percentConnectionError: 38, averageAccessesPerDay: 6.1 },
  ],
  avgResponseTimes: [
    { indexer: "DemoNZB", avgResponseTime: 412, delta: -118 },
    { indexer: "DemoUsenet", avgResponseTime: 530, delta: 0 },
    { indexer: "DemoFlaky", avgResponseTime: 1840, delta: 1310 },
  ],
  indexerDownloadShares: [
    { indexerName: "DemoNZB", total: 63, share: 0.63 },
    { indexerName: "DemoUsenet", total: 31, share: 0.31 },
    { indexerName: "DemoFlaky", total: 6, share: 0.06 },
  ],
  successfulDownloadsPerIndexer: [
    { indexerName: "DemoNZB", countAll: 63, countSuccessful: 62, countError: 1, percentSuccessful: 98.4 },
    { indexerName: "DemoUsenet", countAll: 31, countSuccessful: 29, countError: 2, percentSuccessful: 93.5 },
    { indexerName: "DemoFlaky", countAll: 6, countSuccessful: 4, countError: 2, percentSuccessful: 66.7 },
  ],
  numberOfConfiguredIndexers: 4,
  numberOfEnabledIndexers: 2,
};

// Spring Page<T>: `number` is ZERO-based even though the request page is one-
// based, and `last: true` stops the infinite query after the first page.
function hydraPage<T>(content: T[]) {
  return {
    content,
    last: true,
    first: true,
    totalElements: content.length,
    totalPages: 1,
    numberOfElements: content.length,
    number: 0,
    size: 50,
  };
}

const DEMO_NZBHYDRA2_SEARCH_HISTORY = hydraPage([
  {
    id: 412, source: "API", searchType: "TVSEARCH", time: hydraSeconds(-0.02),
    identifiers: [], categoryName: "TV HD", query: "demo show",
    season: 1, episode: "5", title: null, author: null,
    username: null, ip: "127.0.0.1", userAgent: "Sonarr",
  },
  {
    id: 411, source: "INTERNAL", searchType: "MOVIE", time: hydraSeconds(-0.3),
    identifiers: [], categoryName: "Movies", query: "demo movie",
    season: null, episode: null, title: null, author: null,
    username: null, ip: "127.0.0.1", userAgent: "Mozilla",
  },
  {
    id: 410, source: "API", searchType: "SEARCH", time: hydraSeconds(-1.4),
    identifiers: [], categoryName: "All", query: null,
    season: null, episode: null, title: null, author: null,
    username: null, ip: "127.0.0.1", userAgent: "Radarr",
  },
]);

const DEMO_NZBHYDRA2_DOWNLOAD_HISTORY = hydraPage([
  {
    id: 1253,
    searchResult: {
      id: 88231, indexer: { id: 1, name: "DemoNZB" }, firstFound: hydraSeconds(-2),
      title: "Demo.Show.S01E05.1080p.WEB.h264-GROUP",
      indexerGuid: "demo-1", link: null, details: null,
      downloadType: "NZB", pubDate: hydraSeconds(-2),
    },
    nzbAccessType: "REDIRECT", accessSource: "API", time: hydraSeconds(-0.02),
    status: "CONTENT_DOWNLOAD_SUCCESSFUL", error: null,
    username: null, ip: "127.0.0.1", userAgent: "Sonarr", age: 2, externalId: null,
  },
  {
    id: 1252,
    searchResult: {
      id: 88104, indexer: { id: 2, name: "DemoUsenet" }, firstFound: hydraSeconds(-5),
      title: "Demo.Movie.2024.2160p.UHD.WEB-DL-GROUP",
      indexerGuid: "demo-2", link: null, details: null,
      downloadType: "NZB", pubDate: hydraSeconds(-5),
    },
    nzbAccessType: "PROXY", accessSource: "INTERNAL", time: hydraSeconds(-0.6),
    status: "NZB_ADDED", error: null,
    username: null, ip: "127.0.0.1", userAgent: "Mozilla", age: 5, externalId: null,
  },
  {
    id: 1251,
    // A purged search result leaves its download row behind — exercises the
    // "(release no longer in the database)" fallback.
    searchResult: null,
    nzbAccessType: "REDIRECT", accessSource: "API", time: hydraSeconds(-3),
    status: "NZB_DOWNLOAD_ERROR", error: "Indexer returned 429 Too Many Requests",
    username: null, ip: "127.0.0.1", userAgent: "Radarr", age: null, externalId: null,
  },
]);

// Newznab JSON as NewznabJsonTransformer emits it. The attribute holders use
// the bare `attributes` key, which is what a real server sends: upstream
// declares @JsonProperty("@attributes"), but the GraalVM native build that both
// mainstream Docker images ship loses that rename (measured against 8.9.0). The
// mapper accepts either spelling; the "@attributes" one is covered in unit tests.
const DEMO_NZBHYDRA2_SEARCH = {
  channel: {
    title: "NZBHydra 2",
    generator: "NZBHydra2",
    response: { attributes: { offset: 0, total: 3 } },
    item: [
      {
        title: "Demo.Movie.2024.1080p.WEB-DL.DDP5.1.H.264-GROUP",
        guid: "88231",
        id: "88231",
        link: "http://127.0.0.1:5076/getnzb/api/88231?apikey=demo",
        pubDate: daysFromNowFull(-2),
        comments: "https://demo-indexer.example/details/88231",
        category: "Movies HD",
        enclosure: {
          attributes: {
            url: "http://127.0.0.1:5076/getnzb/api/88231?apikey=demo",
            length: "9663676416",
            type: "application/x-nzb",
          },
        },
        attr: [
          { attributes: { name: "size", value: "9663676416" } },
          { attributes: { name: "hydraIndexerName", value: "DemoNZB" } },
        ],
      },
      {
        title: "Demo.Movie.2024.2160p.UHD.WEB-DL.HDR.H.265-GROUP",
        guid: "88232",
        id: "88232",
        link: "http://127.0.0.1:5076/getnzb/api/88232?apikey=demo",
        pubDate: daysFromNowFull(-5),
        category: "Movies UHD",
        enclosure: {
          attributes: {
            url: "http://127.0.0.1:5076/getnzb/api/88232?apikey=demo",
            length: "48318382080",
            type: "application/x-nzb",
          },
        },
        attr: [
          { attributes: { name: "size", value: "48318382080" } },
          { attributes: { name: "hydraIndexerName", value: "DemoUsenet" } },
        ],
      },
      {
        title: "Demo.Show.S01E05.1080p.WEB.h264-GROUP",
        guid: "88233",
        id: "88233",
        link: "http://127.0.0.1:5076/getnzb/api/88233?apikey=demo",
        pubDate: daysFromNowFull(-1),
        category: "TV HD",
        enclosure: {
          attributes: {
            url: "http://127.0.0.1:5076/getnzb/api/88233?apikey=demo",
            length: "2147483648",
            type: "application/x-nzb",
          },
        },
        attr: [
          { attributes: { name: "size", value: "2147483648" } },
          { attributes: { name: "hydraIndexerName", value: "DemoNZB" } },
        ],
      },
    ],
  },
};

const DEMO_JACKETT_RESULTS = {
  Results: [
    {
      Guid: "https://1337x.to/torrent/demo-1",
      Title: "Demo.Movie.2024.1080p.BluRay.x264-GROUP",
      Tracker: "1337x",
      TrackerId: "1337x",
      CategoryDesc: "Movies",
      PublishDate: daysFromNowFull(-2),
      Size: 9663676416,
      Seeders: 482,
      Peers: 23,
      Grabs: 87,
      Link: null,
      MagnetUri: "magnet:?xt=urn:btih:0000000000000000000000000000000000000001&dn=Demo.Movie.2024",
      Details: "https://1337x.to/torrent/demo-1",
    },
    {
      Guid: "https://demo-tracker.example/details/42",
      Title: "Demo.Movie.2024.2160p.UHD.BluRay.HDR.x265-GROUP",
      Tracker: "DemoTracker",
      TrackerId: "demo-tracker",
      CategoryDesc: "Movies/UHD",
      PublishDate: daysFromNowFull(-3),
      Size: 48318382080,
      Seeders: 127,
      Peers: 8,
      Grabs: 31,
      Link: "https://demo-tracker.example/dl/42.torrent",
      MagnetUri: null,
      Details: "https://demo-tracker.example/details/42",
    },
    {
      Guid: "https://eztvx.to/ep/demo-3",
      Title: "Demo.Show.S01E05.1080p.WEB.h264-GROUP",
      Tracker: "EZTV",
      TrackerId: "eztv",
      CategoryDesc: "TV",
      PublishDate: daysFromNowFull(-1),
      Size: 2147483648,
      Seeders: 913,
      Peers: 64,
      Grabs: 210,
      Link: "https://eztvx.to/dl/demo-3.torrent",
      MagnetUri: "magnet:?xt=urn:btih:0000000000000000000000000000000000000003&dn=Demo.Show.S01E05",
      Details: "https://eztvx.to/ep/demo-3",
    },
  ],
  Indexers: [
    { ID: "1337x", Name: "1337x", Status: 0, Results: 1, Error: null },
    { ID: "eztv", Name: "EZTV", Status: 0, Results: 1, Error: null },
    { ID: "demo-tracker", Name: "DemoTracker", Status: 0, Results: 1, Error: null },
  ],
};

// --- Plex ---

const DEMO_PLEX_LIBRARIES = {
  MediaContainer: {
    Directory: [
      { key: "1", title: "Movies", type: "movie", scanner: "Plex Movie", count: 847 },
      { key: "2", title: "TV Shows", type: "show", scanner: "Plex TV Series", count: 142 },
      { key: "3", title: "Music", type: "artist", scanner: "Plex Music", count: 38 },
    ],
  },
};

// Three sessions, one per play decision, so demo mode actually exercises all
// three badges. The Media > Part > Stream tree is what decides: Plex omits a
// stream's `decision` when it plays it as-is, and a TranscodeSession can be
// attached to a session that is direct-playing (issue #407).
const DEMO_PLEX_SESSIONS = {
  MediaContainer: {
    size: 3,
    Metadata: [
      {
        sessionKey: "abc123",
        ratingKey: "12345",
        type: "movie",
        title: "Dune: Part Two",
        year: 2024,
        thumb: "",
        duration: 9960000,
        viewOffset: 4681200,
        Player: { title: "Apple TV 4K", platform: "tvOS", state: "playing", local: true, address: "192.168.1.45" },
        Session: { id: "sess1", bandwidth: 8000, location: "lan" },
        User: { id: 1, title: "john_smith" },
        // Direct Play: no stream carries a decision.
        Media: [
          {
            selected: true,
            container: "mkv",
            videoResolution: "4k",
            Part: [
              {
                selected: true,
                decision: "directplay",
                container: "mkv",
                Stream: [
                  { streamType: 1, decision: undefined, location: "direct", codec: "hevc" },
                  { streamType: 2, selected: true, decision: undefined, location: "direct", codec: "truehd" },
                ],
              },
            ],
          },
        ],
      },
      {
        sessionKey: "abc124",
        ratingKey: "12347",
        type: "episode",
        title: "The Big Door Prize",
        grandparentTitle: "Fallout",
        parentIndex: 1,
        index: 5,
        thumb: "",
        grandparentThumb: "",
        duration: 3720000,
        viewOffset: 900000,
        Player: { title: "Chrome", platform: "Linux", state: "playing", local: false, address: "203.0.113.9" },
        Session: { id: "sess2", bandwidth: 4200, location: "wan" },
        User: { id: 2, title: "sarah" },
        // Transcode: video is copied, audio is re-encoded. Reads Transcode even
        // though videoDecision is "copy".
        Media: [
          {
            selected: true,
            container: "mkv",
            videoResolution: "1080",
            Part: [
              {
                selected: true,
                decision: "transcode",
                container: "mkv",
                Stream: [
                  { streamType: 1, decision: "copy", location: "segments-video", codec: "h264" },
                  { streamType: 2, selected: true, decision: "transcode", location: "segments-audio", codec: "eac3" },
                ],
              },
            ],
          },
        ],
        TranscodeSession: {
          videoDecision: "copy",
          audioDecision: "transcode",
          throttled: true,
          complete: false,
          context: "streaming",
          progress: 41.2,
          speed: 3.4,
        },
      },
      {
        sessionKey: "abc125",
        ratingKey: "12346",
        type: "movie",
        title: "Oppenheimer",
        year: 2023,
        thumb: "",
        duration: 11040000,
        viewOffset: 2208000,
        Player: { title: "iPhone", platform: "iOS", state: "paused", local: true, address: "192.168.1.72" },
        Session: { id: "sess3", bandwidth: 6100, location: "lan" },
        User: { id: 3, title: "mike" },
        // Direct Stream: a container remux. A full TranscodeSession is attached
        // while nothing is being re-encoded.
        Media: [
          {
            selected: true,
            container: "mkv",
            videoResolution: "1080",
            Part: [
              {
                selected: true,
                decision: "transcode",
                container: "mp4",
                Stream: [
                  { streamType: 1, decision: "copy", location: "segments-video", codec: "h264" },
                  { streamType: 2, selected: true, decision: "copy", location: "segments-audio", codec: "aac" },
                ],
              },
            ],
          },
        ],
        TranscodeSession: {
          videoDecision: "copy",
          audioDecision: "copy",
          throttled: false,
          complete: false,
          context: "streaming",
          progress: 20,
          speed: 1.8,
        },
      },
    ],
  },
};

const DEMO_PLEX_DUNE = { ratingKey: "12345", key: "/library/metadata/12345", type: "movie", title: "Dune: Part Two", year: 2024, contentRating: "PG-13", studio: "Legendary Pictures", summary: "Paul Atreides unites with the Fremen while on a path of revenge against the conspirators who destroyed his family.", audienceRating: 8.6, thumb: "", duration: 9960000, addedAt: NOW_TS - 86400, viewCount: 2, Genre: [{ tag: "Science Fiction" }, { tag: "Adventure" }], Media: [{ id: 1, duration: 9960000, bitrate: 24000, videoResolution: "4k", videoCodec: "hevc", audioCodec: "eac3", container: "mkv" }] };
const DEMO_PLEX_OPPENHEIMER = { ratingKey: "12346", key: "/library/metadata/12346", type: "movie", title: "Oppenheimer", year: 2023, contentRating: "R", summary: "The story of J. Robert Oppenheimer and his role in the development of the atomic bomb.", audienceRating: 9.1, thumb: "", duration: 11040000, addedAt: NOW_TS - 172800, viewCount: 1, Genre: [{ tag: "Drama" }, { tag: "History" }], Media: [{ id: 2, duration: 11040000, bitrate: 12000, videoResolution: "1080", videoCodec: "h264", audioCodec: "dts", container: "mkv" }] };
const DEMO_PLEX_FALLOUT = { ratingKey: "20001", key: "/library/metadata/20001/children", type: "show", title: "Fallout", year: 2024, contentRating: "TV-MA", summary: "In a future, post-apocalyptic Los Angeles brought about by nuclear decimation, citizens must live in underground bunkers to protect themselves.", audienceRating: 8.4, thumb: "", addedAt: NOW_TS - 3600, childCount: 1, leafCount: 8, viewedLeafCount: 6, Genre: [{ tag: "Drama" }, { tag: "Science Fiction" }] };
const DEMO_PLEX_FALLOUT_S1 = { ratingKey: "20002", key: "/library/metadata/20002/children", type: "season", title: "Season 1", index: 1, parentTitle: "Fallout", parentRatingKey: "20001", thumb: "", addedAt: NOW_TS - 3600, leafCount: 8, viewedLeafCount: 6 };
const DEMO_PLEX_EPISODE_BASE = { type: "episode", parentTitle: "Season 1", grandparentTitle: "Fallout", parentRatingKey: "20002", grandparentRatingKey: "20001", parentIndex: 1, thumb: "" };
const DEMO_PLEX_FALLOUT_EPISODES = [
  { ...DEMO_PLEX_EPISODE_BASE, ratingKey: "12348", key: "/library/metadata/12348", title: "The End", index: 1, duration: 4200000, originallyAvailableAt: "2024-04-10", addedAt: NOW_TS - 7200, viewCount: 1 },
  { ...DEMO_PLEX_EPISODE_BASE, ratingKey: "12347", key: "/library/metadata/12347", title: "The Big Door Prize", index: 5, duration: 3720000, originallyAvailableAt: "2024-04-10", addedAt: NOW_TS - 3600 },
];

const DEMO_PLEX_MEDIA_CONTAINER = {
  MediaContainer: {
    size: 4,
    Metadata: [DEMO_PLEX_DUNE, DEMO_PLEX_OPPENHEIMER, DEMO_PLEX_FALLOUT_EPISODES[1], DEMO_PLEX_FALLOUT_EPISODES[0]],
  },
};

const DEMO_PLEX_METADATA: Record<string, unknown> = Object.fromEntries(
  [DEMO_PLEX_DUNE, DEMO_PLEX_OPPENHEIMER, DEMO_PLEX_FALLOUT, DEMO_PLEX_FALLOUT_S1, ...DEMO_PLEX_FALLOUT_EPISODES].map(
    (item) => [item.ratingKey, item],
  ),
);

const DEMO_PLEX_CHILDREN: Record<string, unknown[]> = {
  "20001": [DEMO_PLEX_FALLOUT_S1],
  "20002": DEMO_PLEX_FALLOUT_EPISODES,
};

const DEMO_PLEX_SECTION_CONTENTS: Record<string, unknown[]> = {
  "1": [DEMO_PLEX_DUNE, DEMO_PLEX_OPPENHEIMER],
  "2": [DEMO_PLEX_FALLOUT],
};

function demoPlexContainer(items: unknown[]) {
  return { MediaContainer: { size: items.length, totalSize: items.length, Metadata: items } };
}

// --- Jellyfin ---

const DEMO_JELLYFIN_USER_ID = "demo-user-id-0001";

const DEMO_JELLYFIN_ME = {
  Id: DEMO_JELLYFIN_USER_ID,
  Name: "demo",
  Policy: { IsAdministrator: true, IsDisabled: false },
};

const DEMO_JELLYFIN_USERS = [DEMO_JELLYFIN_ME];

const DEMO_JELLYFIN_VIEWS = {
  Items: [
    { Id: "lib-movies", Name: "Movies", CollectionType: "movies", ImageTags: { Primary: "tag-movies" } },
    { Id: "lib-tv", Name: "TV Shows", CollectionType: "tvshows", ImageTags: { Primary: "tag-tv" } },
    { Id: "lib-music", Name: "Music", CollectionType: "music", ImageTags: { Primary: "tag-music" } },
  ],
  TotalRecordCount: 3,
};

const DEMO_JELLYFIN_LATEST: unknown[] = [
  { Id: "jf-1", Name: "Dune: Part Two", Type: "Movie", ProductionYear: 2024, RunTimeTicks: 9960000 * 10000, DateCreated: new Date(NOW_TS * 1000 - 3600 * 1000).toISOString(), ImageTags: { Primary: "tag-1" } },
  { Id: "jf-2", Name: "Oppenheimer", Type: "Movie", ProductionYear: 2023, RunTimeTicks: 11040000 * 10000, DateCreated: new Date(NOW_TS * 1000 - 86400 * 1000).toISOString(), ImageTags: { Primary: "tag-2" } },
  { Id: "jf-3", Name: "The End", Type: "Episode", SeriesName: "Fallout", SeriesId: "jf-series-fallout", SeasonName: "Season 1", ParentIndexNumber: 1, IndexNumber: 8, RunTimeTicks: 4200000 * 10000, DateCreated: new Date(NOW_TS * 1000 - 7200 * 1000).toISOString(), ImageTags: { Primary: "tag-3" }, SeriesPrimaryImageTag: "tag-series-fallout" },
  { Id: "jf-4", Name: "The Big Door Prize", Type: "Episode", SeriesName: "Fallout", SeriesId: "jf-series-fallout", SeasonName: "Season 1", ParentIndexNumber: 1, IndexNumber: 5, RunTimeTicks: 3720000 * 10000, DateCreated: new Date(NOW_TS * 1000 - 3600 * 1000).toISOString(), ImageTags: { Primary: "tag-4" }, SeriesPrimaryImageTag: "tag-series-fallout" },
];

const DEMO_JELLYFIN_RESUME = {
  Items: [
    { Id: "jf-r1", Name: "Dune: Part Two", Type: "Movie", ProductionYear: 2024, RunTimeTicks: 9960000 * 10000, UserData: { PlaybackPositionTicks: 4681200 * 10000, PlayedPercentage: 47 }, ImageTags: { Primary: "tag-1" } },
    { Id: "jf-r2", Name: "The Radio", Type: "Episode", SeriesName: "Fallout", SeriesId: "jf-series-fallout", ParentIndexNumber: 1, IndexNumber: 6, RunTimeTicks: 3780000 * 10000, UserData: { PlaybackPositionTicks: 1500000 * 10000, PlayedPercentage: 39 }, ImageTags: { Primary: "tag-r2" }, SeriesPrimaryImageTag: "tag-series-fallout" },
  ],
  TotalRecordCount: 2,
};

const DEMO_JELLYFIN_SESSIONS = [
  {
    Id: "session-demo-1",
    UserId: DEMO_JELLYFIN_USER_ID,
    UserName: "demo",
    Client: "Jellyfin Web",
    DeviceName: "Living Room TV",
    DeviceId: "device-1",
    ApplicationVersion: "10.8.13",
    RemoteEndPoint: "192.168.1.45",
    IsActive: true,
    NowPlayingItem: {
      Id: "jf-1",
      Name: "Dune: Part Two",
      Type: "Movie",
      ProductionYear: 2024,
      RunTimeTicks: 9960000 * 10000,
      ImageTags: { Primary: "tag-1" },
    },
    PlayState: { PositionTicks: 4681200 * 10000, IsPaused: false, PlayMethod: "Transcode" },
    // Local transcode → LAN bucket (4 Mbps).
    TranscodingInfo: { VideoCodec: "h264", Bitrate: 4000000, CompletionPercentage: 0 },
  },
  {
    Id: "session-demo-2",
    UserId: DEMO_JELLYFIN_USER_ID,
    UserName: "alex",
    Client: "Jellyfin Android",
    DeviceName: "Pixel 8",
    DeviceId: "device-2",
    ApplicationVersion: "2.6.1",
    RemoteEndPoint: "203.0.113.45",
    IsActive: true,
    NowPlayingItem: {
      Id: "jf-2",
      Name: "Half Loop",
      Type: "Episode",
      SeriesName: "Severance",
      ParentIndexNumber: 1,
      IndexNumber: 2,
      ProductionYear: 2024,
      RunTimeTicks: 3120000 * 10000,
      ImageTags: { Primary: "tag-1" },
    },
    PlayState: { PositionTicks: 1200000 * 10000, IsPaused: false, PlayMethod: "Transcode" },
    // Remote transcode → WAN bucket (8 Mbps).
    TranscodingInfo: { VideoCodec: "h264", Bitrate: 8000000, CompletionPercentage: 0 },
  },
];

// --- Glances ---

const DEMO_GLANCES_CPU = { total: 43.2, user: 29.8, system: 11.4, idle: 56.8, iowait: 1.8, cpucore: 8 };
const DEMO_GLANCES_MEM = { total: 17179869184, used: 10871635968, free: 6308233216, available: 8053063680, percent: 63.3, cached: 3758096384, buffers: 1073741824 };
const DEMO_GLANCES_FS = [
  { device_name: "/dev/sda1", mnt_point: "/", fs_type: "ext4", size: 2000398934016, used: 1236398080000, free: 764000854016, percent: 61.8 },
  { device_name: "/dev/sdb1", mnt_point: "/media", fs_type: "ext4", size: 4000787030016, used: 3216512491520, free: 784274538496, percent: 80.4 },
];
const DEMO_GLANCES_PERCPU = [
  { cpu_number: 0, total: 52.1, user: 38.2, system: 13.1, idle: 47.9 },
  { cpu_number: 1, total: 34.7, user: 22.3, system: 10.8, idle: 65.3 },
  { cpu_number: 2, total: 61.4, user: 45.2, system: 14.7, idle: 38.6 },
  { cpu_number: 3, total: 28.9, user: 18.6, system: 9.1, idle: 71.1 },
];
const DEMO_GLANCES_LOAD = { min1: 3.42, min5: 2.87, min15: 2.61, cpucore: 8 };
// Device names match DEMO_UNRAID_ARRAY/DEMO_UNRAID_DISKS so the unRAID disk
// rows light up too (they look I/O up by device). sdd is the hot one — heavy
// reads, light writes, the "something is hammering the array" picture. sdf/sdg
// are deliberately absent: they're the spun-down demo disks. sde1 is a
// partition, which a real /diskio payload always carries next to its whole
// disk and which must never be mistaken for one.
const DEMO_GLANCES_DISKIO = [
  { disk_name: "sda", read_bytes: 4096000, write_bytes: 1048576, read_count: 128, write_count: 32, time_since_update: 1 },
  { disk_name: "sdb", read_bytes: 20971520, write_bytes: 8388608, read_count: 512, write_count: 256, time_since_update: 1 },
  { disk_name: "sdd", read_bytes: 148897792, write_bytes: 2097152, read_count: 3634, write_count: 64, time_since_update: 1 },
  { disk_name: "sde", read_bytes: 6291456, write_bytes: 524288, read_count: 192, write_count: 16, time_since_update: 1 },
  { disk_name: "sde1", read_bytes: 6291456, write_bytes: 524288, read_count: 192, write_count: 16, time_since_update: 1 },
  { disk_name: "nvme0n1", read_bytes: 12582912, write_bytes: 41943040, read_count: 384, write_count: 1280, time_since_update: 1 },
];
const DEMO_GLANCES_NET = [
  { interface_name: "eth0", is_up: true, bytes_recv: 8650752, bytes_sent: 1153024, bytes_recv_rate_per_sec: 8650752, bytes_sent_rate_per_sec: 1153024, speed: 1000000000, time_since_update: 1 },
  { interface_name: "wg0", is_up: true, bytes_recv: 245760, bytes_sent: 92160, bytes_recv_rate_per_sec: 245760, bytes_sent_rate_per_sec: 92160, speed: 0, time_since_update: 1 },
  // Virtual (Docker) interfaces — grouped/hidden in the picker, excluded from "all".
  { interface_name: "docker0", is_up: true, bytes_recv: 131072, bytes_sent: 196608, bytes_recv_rate_per_sec: 131072, bytes_sent_rate_per_sec: 196608, speed: 0, time_since_update: 1 },
  { interface_name: "veth9a1b2c", is_up: true, bytes_recv: 40960, bytes_sent: 20480, bytes_recv_rate_per_sec: 40960, bytes_sent_rate_per_sec: 20480, speed: 10000000000, time_since_update: 1 },
  { interface_name: "lo", is_up: true, bytes_recv: 524288, bytes_sent: 524288, bytes_recv_rate_per_sec: 524288, bytes_sent_rate_per_sec: 524288, speed: 0, time_since_update: 1 },
];
const DEMO_GLANCES_SENSORS = [
  { label: "Package id 0", type: "temperature_core", unit: "C", value: 43, warning: 80, critical: 100 },
  { label: "Composite", type: "temperature_core", unit: "C", value: 34, warning: 70, critical: 80 },
];

const DEMO_GLANCES_GPU = [
  { key: "gpu_id", gpu_id: "0", name: "NVIDIA GeForce RTX 3060", mem: 42.5, proc: 28.0, temperature: 54, fan_speed: 38 },
];
const DEMO_GLANCES_CONTAINERS = [
  { id: "a1b2c3d4e5f6", name: "plex", status: "running", image: ["plexinc/pms-docker:latest"], cpu_percent: 18.4, memory_usage: 1503238553, memory_limit: 8589934592, uptime: "6 days", engine: "docker" },
  { id: "b2c3d4e5f6a1", name: "qbittorrent", status: "running", image: ["lscr.io/linuxserver/qbittorrent:latest"], cpu_percent: 4.2, memory_usage: 524288000, memory_limit: 8589934592, uptime: "6 days", engine: "docker" },
  { id: "c3d4e5f6a1b2", name: "sonarr", status: "running", image: ["lscr.io/linuxserver/sonarr:latest"], cpu_percent: 1.1, memory_usage: 312475648, memory_limit: 8589934592, uptime: "2 days", engine: "docker" },
  { id: "d4e5f6a1b2c3", name: "radarr", status: "running", image: ["lscr.io/linuxserver/radarr:latest"], cpu_percent: 0.9, memory_usage: 298844160, memory_limit: 8589934592, uptime: "2 days", engine: "docker" },
  { id: "e5f6a1b2c3d4", name: "prowlarr", status: "paused", image: ["lscr.io/linuxserver/prowlarr:latest"], cpu_percent: 0, memory_usage: 0, memory_limit: 8589934592, uptime: "", engine: "docker" },
  { id: "f6a1b2c3d4e5", name: "bazarr", status: "exited", image: ["lscr.io/linuxserver/bazarr:latest"], cpu_percent: 0, memory_usage: 0, memory_limit: 8589934592, uptime: "", engine: "docker" },
];

// --- Bazarr ---

// Bazarr formats parsed_timestamp with Python's "%x %X"; Docker images run
// the C locale, i.e. "10/09/26 14:22:05".
function bazarrTimestamp(hoursAgo: number): string {
  const d = new Date(Date.now() - hoursAgo * 3_600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}/${p(d.getDate())}/${p(d.getFullYear() % 100)} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const demoHistory = (
  hoursAgo: number,
  action: number,
  code2: "en" | "de" | "fr",
  extra: Record<string, unknown>,
) => ({
  action,
  timestamp: hoursAgo < 24 ? `${Math.max(1, Math.round(hoursAgo))} hours ago` : `${Math.round(hoursAgo / 24)} days ago`,
  parsed_timestamp: bazarrTimestamp(hoursAgo),
  // Bazarr's own wording per action; the detail sheet shows it.
  description: {
    0: "Subtitle file deleted.",
    1: "Subtitle downloaded from opensubtitlescom.",
    2: "Subtitle manually downloaded from opensubtitlescom.",
    3: "Subtitle upgraded from opensubtitlescom.",
    4: "Subtitle uploaded.",
    5: "Subtitle synced with the audio track (offset 1.2 s).",
    6: "Subtitle translated from English.",
    7: "Embedded subtitle extracted.",
  }[action] ?? "",
  language: {
    name: { en: "English", de: "German", fr: "French" }[code2],
    code2,
    code3: { en: "eng", de: "ger", fr: "fre" }[code2],
    forced: false,
    hi: false,
  },
  provider: action === 4 ? null : "opensubtitlescom",
  score: action === 1 || action === 2 || action === 3 ? `${90 + (Math.round(hoursAgo) % 9)}.0%` : null,
  subs_id: `demo-${hoursAgo}-${code2}`,
  upgradable: action === 1,
  blacklisted: false,
  // Only scored downloads (downloaded, manual, upgraded) carry matches.
  matches: action >= 1 && action <= 3 ? ["title", "year", "source", "resolution"] : [],
  dont_matches: action === 1 || action === 2 ? ["release_group"] : [],
  ...extra,
});

const DEMO_BAZARR_MOVIE_HISTORY = {
  data: [
    demoHistory(2, 1, "de", { title: "Oppenheimer", radarrId: 2, subtitles_path: "/movies/Oppenheimer (2023)/Oppenheimer.2023.de.srt" }),
    demoHistory(5, 3, "en", { title: "Dune: Part Two", radarrId: 1, subtitles_path: "/movies/Dune: Part Two (2024)/Dune.Part.Two.2024.en.srt" }),
    demoHistory(27, 5, "en", { title: "Interstellar", radarrId: 3, subtitles_path: "/movies/Interstellar (2014)/Interstellar.2014.en.srt" }),
    demoHistory(30, 4, "fr", { title: "Inception", radarrId: 5, subtitles_path: "/movies/Inception (2010)/Inception.2010.fr.srt" }),
    demoHistory(52, 6, "fr", { title: "The Batman", radarrId: 4, subtitles_path: "/movies/The Batman (2022)/The.Batman.2022.fr.srt" }),
    demoHistory(80, 2, "en", { title: "Everything Everywhere All at Once", radarrId: 6, subtitles_path: "/movies/Everything Everywhere All at Once (2022)/Everything.Everywhere.All.at.Once.2022.en.srt" }),
    demoHistory(120, 7, "en", { title: "Oppenheimer", radarrId: 2, subtitles_path: "/movies/Oppenheimer (2023)/Oppenheimer.2023.en.srt" }),
    demoHistory(200, 0, "de", { title: "Interstellar", radarrId: 3, subtitles_path: "/movies/Interstellar (2014)/Interstellar.2014.de.srt" }),
  ],
  total: 8,
};

const DEMO_BAZARR_EPISODE_HISTORY = {
  data: [
    demoHistory(1, 1, "en", { seriesTitle: "Fallout", episodeTitle: "Fault Lines", episode_number: "1x02", sonarrSeriesId: 3, sonarrEpisodeId: 3102, subtitles_path: "/tv/Fallout/Season 1/Fallout - S01E02.en.srt" }),
    demoHistory(26, 1, "de", { seriesTitle: "Severance", episodeTitle: "Static", episode_number: "2x04", sonarrSeriesId: 5, sonarrEpisodeId: 5204, subtitles_path: "/tv/Severance/Season 2/Severance - S02E04.de.srt" }),
    demoHistory(75, 3, "en", { seriesTitle: "Shogun", episodeTitle: "Cold Open", episode_number: "1x01", sonarrSeriesId: 4, sonarrEpisodeId: 4101, subtitles_path: "/tv/Shogun/Season 1/Shogun - S01E01.en.srt" }),
  ],
  total: 3,
};

// --- Bazarr subtitle fixtures ---
// Derived from the demo Radarr/Sonarr libraries so radarrId / sonarrSeriesId /
// sonarrEpisodeId always match what the movie and series screens ask for, and
// varied by id so every chip state (file, embedded, forced, HI, missing) shows.

const demoLang = (code2: string) =>
  ({
    en: { name: "English", code2: "en", code3: "eng" },
    de: { name: "German", code2: "de", code3: "ger" },
    fr: { name: "French", code2: "fr", code3: "fre" },
  })[code2]!;

function demoBazarrMovie(radarrId: number) {
  const movie = DEMO_RADARR_MOVIES.find((m) => m.id === radarrId);
  if (!movie || !movie.hasFile) return null;
  const dir = `/movies/${movie.title} (${movie.year})`;
  const base = `${dir}/${movie.title.replace(/[\s:]/g, ".")}.${movie.year}`;
  const subtitles = [
    { ...demoLang("en"), path: `${base}.en.srt`, forced: false, hi: radarrId % 3 === 0, file_size: 98304, embedded_track_id: null, id: radarrId * 10 + 1 },
    { ...demoLang("en"), path: null, forced: false, hi: false, file_size: null, embedded_track_id: 3, id: radarrId * 10 + 2 },
    ...(radarrId % 2 === 0
      ? [
          // Bazarr counts a forced German file only against a forced item, so
          // the profile's plain German needs its own file to be covered.
          { ...demoLang("de"), path: `${base}.de.srt`, forced: false, hi: false, file_size: 90112, embedded_track_id: null, id: radarrId * 10 + 3 },
          { ...demoLang("de"), path: `${base}.de.forced.srt`, forced: true, hi: false, file_size: 4096, embedded_track_id: null, id: radarrId * 10 + 4 },
        ]
      : []),
  ];
  return {
    radarrId,
    title: movie.title,
    year: String(movie.year),
    path: `${base}.1080p.BluRay.mkv`,
    // Inception has no language profile, so the "No profile" chip has a match.
    profileId: radarrId === 5 ? null : 1,
    monitored: true,
    sceneName: null,
    audio_language: radarrId % 2 === 0 ? [demoLang("en"), demoLang("de")] : [demoLang("en"), demoLang("fr")],
    subtitles,
    missing_subtitles:
      radarrId === 5 || radarrId % 2 === 0 ? [] : [{ ...demoLang("de"), forced: false, hi: false }],
    tags: [],
  };
}

function demoBazarrEpisodes(seriesId: number) {
  const series = DEMO_SONARR_SERIES.find((x) => x.id === seriesId);
  if (!series) return [];
  return DEMO_SONARR_EPISODES.filter((e) => e.seriesId === seriesId && e.hasFile)
    .map((e) => {
      const base = `/tv/${series.title}/Season ${e.seasonNumber}/${series.title} - S0${e.seasonNumber}E0${e.episodeNumber}`;
      // Shogun has no profile (see demoBazarrSeriesItem): nothing is wanted.
      const noProfile = seriesId === 4;
      const germanMissing = !noProfile && e.episodeNumber % 3 === 0;
      return {
        sonarrSeriesId: seriesId,
        sonarrEpisodeId: e.id,
        season: e.seasonNumber,
        episode: e.episodeNumber,
        title: e.title,
        path: `${base}.mkv`,
        profileId: noProfile ? null : 1,
        monitored: true,
        sceneName: null,
        audio_language: [demoLang("en")],
        subtitles: [
          { ...demoLang("en"), path: `${base}.en.srt`, forced: false, hi: e.episodeNumber === 2, file_size: 52000, embedded_track_id: null, id: e.id * 10 + 1 },
          ...(germanMissing
            ? []
            : [
                e.episodeNumber % 2 === 0
                  ? { ...demoLang("de"), path: null, forced: false, hi: false, file_size: null, embedded_track_id: 4, id: e.id * 10 + 2 }
                  : { ...demoLang("de"), path: `${base}.de.srt`, forced: false, hi: false, file_size: 51000, embedded_track_id: null, id: e.id * 10 + 2 },
              ]),
        ],
        missing_subtitles: germanMissing ? [{ ...demoLang("de"), forced: false, hi: false }] : [],
      };
    })
    .sort((a, b) => b.season - a.season || b.episode - a.episode);
}

// The Wanted lists come from the same per-item fixtures, so the Bazarr tab
// and the movie/series pages agree on what is missing.
function demoBazarrWantedMovies() {
  const data = DEMO_RADARR_MOVIES.flatMap((m) => {
    const item = demoBazarrMovie(m.id);
    return item && item.missing_subtitles.length > 0
      ? [{ radarrId: item.radarrId, title: item.title, missing_subtitles: item.missing_subtitles, year: item.year }]
      : [];
  });
  return { data, total: data.length };
}

function demoBazarrWantedEpisodes() {
  const data = DEMO_SONARR_SERIES.flatMap((series) =>
    demoBazarrEpisodes(series.id)
      .filter((e) => e.missing_subtitles.length > 0)
      .map((e) => ({
        sonarrSeriesId: series.id,
        sonarrEpisodeId: e.sonarrEpisodeId,
        seriesTitle: series.title,
        episodeTitle: e.title,
        episode_number: `${e.season}x${String(e.episode).padStart(2, "0")}`,
        missing_subtitles: e.missing_subtitles,
      })),
  );
  return { data, total: data.length };
}

function demoBazarrSeriesItem(seriesId: number) {
  const series = DEMO_SONARR_SERIES.find((x) => x.id === seriesId);
  if (!series) return null;
  const episodes = demoBazarrEpisodes(seriesId);
  return {
    sonarrSeriesId: seriesId,
    title: series.title,
    year: String(series.year),
    path: `/tv/${series.title}`,
    // Shogun has no language profile, so the "No profile" chip has a match.
    profileId: seriesId === 4 ? null : 1,
    poster: null,
    audio_language: [demoLang("en")],
    episodeFileCount: episodes.length,
    episodeMissingCount: episodes.filter((e) => e.missing_subtitles.length > 0).length,
    ended: false,
    monitored: true,
    tags: [],
  };
}

const DEMO_BAZARR_PROFILES = [
  {
    profileId: 1,
    name: "English + German",
    cutoff: null,
    items: [
      { id: 1, language: "en", forced: "False", hi: "False", audio_exclude: "False" },
      { id: 2, language: "de", forced: "False", hi: "False", audio_exclude: "False" },
    ],
  },
  {
    profileId: 2,
    name: "English only",
    cutoff: null,
    items: [{ id: 1, language: "en", forced: "False", hi: "False", audio_exclude: "False" }],
  },
];

const demoResult = (
  provider: string,
  language: string,
  score: number,
  release: string,
  extra: { hi?: boolean; forced?: boolean; misses?: string[] } = {},
) => ({
  provider,
  subtitle: `demo:${provider}:${language}:${score}`,
  language,
  forced: extra.forced ? "True" : "False",
  hearing_impaired: extra.hi ? "True" : "False",
  original_format: "False",
  release_info: [release],
  matches: ["title", "year", "source", "resolution", ...(extra.misses?.includes("release_group") ? [] : ["release_group"])],
  dont_matches: extra.misses ?? [],
  score,
  orig_score: score,
  score_without_hash: score,
  uploader: provider === "opensubtitlescom" ? "subsmaster" : null,
  url: null,
});

const DEMO_BAZARR_MANUAL_RESULTS = [
  demoResult("opensubtitlescom", "de", 96, "Movie.2024.1080p.BluRay.x264-GROUP"),
  demoResult("subdl", "de", 88, "Movie.2024.1080p.WEB-DL.DDP5.1-OTHER", { misses: ["release_group"] }),
  demoResult("addic7ed", "de", 71, "Movie.2024.720p.HDTV", { misses: ["release_group", "resolution"] }),
  demoResult("opensubtitlescom", "en", 97, "Movie.2024.1080p.BluRay.x264-GROUP", { hi: true }),
  demoResult("podnapisi", "en", 90, "Movie.2024.1080p.BluRay.x264-GROUP"),
  demoResult("subdl", "en", 64, "Movie.2024.2160p.WEB-DL", { misses: ["resolution", "source"] }),
  demoResult("opensubtitlescom", "de", 82, "Movie.2024.1080p.BluRay.x264-GROUP.Forced", { forced: true }),
  demoResult("gestdown", "en", 58, "Movie.2024.DVDRip", { misses: ["source", "resolution", "release_group"] }),
];

// Only the connection fields link detection reads. Demo instances carry no
// API keys, so detection finds nothing and the demo links set in
// config-store's pairDemoBazarrLinks stay in charge.
const DEMO_BAZARR_SETTINGS = {
  general: { use_radarr: true, use_sonarr: true },
  radarr: { ip: "radarr", port: 7878, apikey: "" },
  sonarr: { ip: "sonarr", port: 8989, apikey: "" },
};

const DEMO_SYSTEM_STATUS = { version: "5.14.0.9376", isDebug: false, isProduction: true };

// --- Lookup functions ---

// --- rtorrent (XML-RPC) demo fixtures ---
// The rtorrent api POSTs XML-RPC and runs the response through the real XML
// parser (lib/xmlrpc.ts), so the demo router must return canned XML STRINGS,
// not JS objects. The fixtures deliberately mix <i8> (byte counts) and <i4>
// (rates/flags) so the parser's typed-value path is exercised in demo too.
type RtVal = { s: string } | { i: number } | { i8: number };
function rtValue(v: RtVal): string {
  if ("s" in v) return `<value><string>${v.s}</string></value>`;
  if ("i8" in v) return `<value><i8>${v.i8}</i8></value>`;
  return `<value><i4>${v.i}</i4></value>`;
}
function rtArray(vals: RtVal[]): string {
  return `<value><array><data>${vals.map(rtValue).join("")}</data></array></value>`;
}
function rtResponse(topValue: string): string {
  return `<?xml version="1.0"?><methodResponse><params><param>${topValue}</param></params></methodResponse>`;
}
// d.multicall2 rows, in services/rtorrent-api.ts D_FIELDS order: hash, name,
// size_bytes, bytes_done, completed_bytes, left_bytes, down.rate, up.rate,
// state, is_active, complete, hashing, is_hash_checking, ratio(per-mille),
// message, custom1(label), directory, base_path, timestamp.started.
const DEMO_RTORRENT_ROWS: RtVal[][] = [
  [
    { s: "00000000000000000000000000000000000000A1" },
    { s: "Ubuntu 24.04.1 LTS Desktop amd64" },
    { i8: 5_400_000_000 }, { i8: 2_160_000_000 }, { i8: 2_160_000_000 },
    { i8: 3_240_000_000 }, { i: 5_400_000 }, { i: 180_000 },
    { i: 1 }, { i: 1 }, { i: 0 }, { i: 0 }, { i: 0 }, { i: 240 },
    { s: "" }, { s: "linux-isos" }, { s: "/downloads" },
    { s: "/downloads/ubuntu-24.04.1-desktop-amd64.iso" }, { i: 1_716_800_000 },
  ],
  [
    { s: "00000000000000000000000000000000000000B2" },
    { s: "Debian 12.5.0 amd64 netinst" },
    { i8: 3_900_000_000 }, { i8: 3_900_000_000 }, { i8: 3_900_000_000 },
    { i8: 0 }, { i: 0 }, { i: 920_000 },
    { i: 1 }, { i: 1 }, { i: 1 }, { i: 0 }, { i: 0 }, { i: 1_840 },
    { s: "" }, { s: "linux-isos" }, { s: "/downloads" },
    { s: "/downloads/debian-12.5.0-amd64-netinst.iso" }, { i: 1_716_600_000 },
  ],
  [
    { s: "00000000000000000000000000000000000000C3" },
    { s: "Arch Linux 2024.05.01 x86_64" },
    { i8: 1_050_000_000 }, { i8: 525_000_000 }, { i8: 525_000_000 },
    { i8: 525_000_000 }, { i: 0 }, { i: 0 },
    { i: 1 }, { i: 0 }, { i: 0 }, { i: 0 }, { i: 0 }, { i: 0 },
    { s: "" }, { s: "" }, { s: "/downloads" },
    { s: "/downloads/archlinux-2024.05.01-x86_64.iso" }, { i: 1_716_500_000 },
  ],
];
const DEMO_RTORRENT_MULTICALL_XML = rtResponse(
  `<value><array><data>${DEMO_RTORRENT_ROWS.map(rtArray).join("")}</data></array></value>`,
);
// system.multicall wraps each sub-call result in a single-element array. Stats
// order matches getRtorrentGlobalStats: down.rate, up.rate, down.total,
// up.total, down.max_rate, up.max_rate.
const DEMO_RTORRENT_STATS_XML = rtResponse(
  `<value><array><data>${[
    rtArray([{ i: 5_400_000 }]),
    rtArray([{ i: 1_100_000 }]),
    rtArray([{ i8: 850_000_000_000 }]),
    rtArray([{ i8: 420_000_000_000 }]),
    rtArray([{ i: 0 }]),
    rtArray([{ i: 0 }]),
  ].join("")}</data></array></value>`,
);
// Generic system.multicall ack for actions (start/stop/erase/set-limits). The
// action helpers ignore the body, so any well-formed array decodes fine.
const DEMO_RTORRENT_OK_XML = rtResponse(
  `<value><array><data>${rtArray([{ i: 0 }])}</data></array></value>`,
);
// Single-value response for load.start (add torrent).
const DEMO_RTORRENT_SCALAR_OK_XML = rtResponse(`<value><i4>0</i4></value>`);

// --- Transmission (JSON-RPC) demo fixtures ---
// transmissionRpc returns getDemoResponse() verbatim in demo mode, so these are
// the `arguments` payloads as plain JS objects (camelCase torrent fields,
// hyphenated session/stats keys) — the same shapes the service maps.
const DEMO_TRANSMISSION_TORRENTS = [
  {
    hashString: "0000000000000000000000000000000000000a01",
    name: "Ubuntu 24.04.1 LTS Desktop amd64",
    totalSize: 5_400_000_000,
    percentDone: 0.4,
    rateDownload: 5_400_000,
    rateUpload: 180_000,
    eta: 600,
    uploadRatio: 0.12,
    status: 4,
    downloadDir: "/downloads",
    addedDate: 1_716_800_000,
    doneDate: 0,
    leftUntilDone: 3_240_000_000,
    downloadedEver: 2_160_000_000,
    uploadedEver: 259_000_000,
    error: 0,
    errorString: "",
    labels: ["linux-isos"],
    files: [
      { name: "ubuntu-24.04.1-desktop-amd64.iso", length: 5_400_000_000, bytesCompleted: 2_160_000_000 },
    ],
    fileStats: [{ bytesCompleted: 2_160_000_000, wanted: true, priority: 0 }],
    trackerStats: [
      {
        announce: "https://torrent.ubuntu.com/announce",
        host: "torrent.ubuntu.com",
        seederCount: 1240,
        leecherCount: 86,
        lastAnnounceResult: "Success",
      },
    ],
    seedRatioLimit: 2,
    seedRatioMode: 0,
    seedIdleLimit: 30,
    seedIdleMode: 0,
  },
  {
    hashString: "0000000000000000000000000000000000000b02",
    name: "Debian 12.5.0 amd64 netinst",
    totalSize: 3_900_000_000,
    percentDone: 1,
    rateDownload: 0,
    rateUpload: 920_000,
    eta: -1,
    uploadRatio: 1.34,
    status: 6,
    downloadDir: "/downloads",
    addedDate: 1_716_600_000,
    doneDate: 1_716_690_000,
    leftUntilDone: 0,
    downloadedEver: 3_900_000_000,
    uploadedEver: 5_226_000_000,
    error: 0,
    errorString: "",
    labels: ["linux-isos"],
    files: [
      { name: "debian-12.5.0-amd64-netinst.iso", length: 3_900_000_000, bytesCompleted: 3_900_000_000 },
    ],
    fileStats: [{ bytesCompleted: 3_900_000_000, wanted: true, priority: 0 }],
    trackerStats: [
      {
        announce: "https://bttracker.debian.org:6969/announce",
        host: "bttracker.debian.org",
        seederCount: 870,
        leecherCount: 14,
        lastAnnounceResult: "Success",
      },
    ],
    seedRatioLimit: 2,
    seedRatioMode: 0,
    seedIdleLimit: 30,
    seedIdleMode: 0,
  },
  {
    hashString: "0000000000000000000000000000000000000c03",
    name: "Arch Linux 2024.05.01 x86_64",
    totalSize: 1_050_000_000,
    percentDone: 0.5,
    rateDownload: 0,
    rateUpload: 0,
    eta: -1,
    uploadRatio: 0.4,
    status: 0,
    downloadDir: "/downloads",
    addedDate: 1_716_500_000,
    doneDate: 0,
    leftUntilDone: 525_000_000,
    downloadedEver: 525_000_000,
    uploadedEver: 210_000_000,
    error: 0,
    errorString: "",
    labels: [],
    files: [
      { name: "archlinux-2024.05.01-x86_64.iso", length: 1_050_000_000, bytesCompleted: 525_000_000 },
    ],
    fileStats: [{ bytesCompleted: 525_000_000, wanted: true, priority: 0 }],
    trackerStats: [],
    seedRatioLimit: 0,
    seedRatioMode: 0,
    seedIdleLimit: 0,
    seedIdleMode: 0,
  },
];
const DEMO_TRANSMISSION_STATS = {
  downloadSpeed: 5_400_000,
  uploadSpeed: 1_100_000,
  "cumulative-stats": {
    downloadedBytes: 850_000_000_000,
    uploadedBytes: 420_000_000_000,
  },
};
const DEMO_TRANSMISSION_SESSION = {
  "speed-limit-down": 0,
  "speed-limit-down-enabled": false,
  "speed-limit-up": 500,
  "speed-limit-up-enabled": true,
  "alt-speed-down": 100,
  "alt-speed-up": 50,
  "alt-speed-enabled": false,
};

// --- Deluge (JSON-RPC) demo fixtures ---
// delugeRpc returns getDemoResponse() verbatim as the JSON-RPC `result`, so
// these are the raw payloads the service maps. core.get_torrents_status answers
// with a dict KEYED BY INFO HASH (lowercase hex), `progress` is 0-100 and
// `file_progress` is 0-1 — the three shapes most easily got wrong.
const DEMO_DELUGE_TORRENTS: Record<string, Record<string, unknown>> = {
  "00000000000000000000000000000000000d0a01": {
    name: "Ubuntu 24.04.1 LTS Desktop amd64",
    state: "Downloading",
    progress: 40,
    total_size: 5_400_000_000,
    total_wanted: 5_400_000_000,
    total_done: 2_160_000_000,
    total_remaining: 3_240_000_000,
    download_payload_rate: 5_400_000,
    upload_payload_rate: 180_000,
    eta: 600,
    ratio: 0.12,
    all_time_download: 2_160_000_000,
    total_uploaded: 259_000_000,
    time_added: 1_716_800_000,
    completed_time: 0,
    save_path: "/downloads",
    message: "OK",
    label: "linux-isos",
    files: [
      { index: 0, path: "ubuntu-24.04.1-desktop-amd64.iso", size: 5_400_000_000, offset: 0 },
    ],
    file_progress: [0.4],
    trackers: [{ url: "https://torrent.ubuntu.com/announce", tier: 0 }],
    tracker_host: "ubuntu.com",
    tracker_status: "Announce OK",
    num_seeds: 42,
    total_seeds: 1240,
    num_peers: 8,
    total_peers: 86,
    stop_at_ratio: false,
    stop_ratio: 2,
    remove_at_ratio: false,
  },
  "00000000000000000000000000000000000d0b02": {
    name: "Debian 12.5.0 amd64 netinst",
    state: "Seeding",
    progress: 100,
    total_size: 3_900_000_000,
    total_wanted: 3_900_000_000,
    total_done: 3_900_000_000,
    total_remaining: 0,
    download_payload_rate: 0,
    upload_payload_rate: 920_000,
    eta: 0,
    ratio: 1.34,
    all_time_download: 3_900_000_000,
    total_uploaded: 5_226_000_000,
    time_added: 1_716_600_000,
    completed_time: 1_716_690_000,
    save_path: "/downloads",
    message: "OK",
    label: "linux-isos",
    files: [
      { index: 0, path: "debian-12.5.0-amd64-netinst.iso", size: 3_900_000_000, offset: 0 },
    ],
    file_progress: [1],
    trackers: [{ url: "https://bttracker.debian.org:6969/announce", tier: 0 }],
    tracker_host: "debian.org",
    tracker_status: "Announce OK",
    num_seeds: 12,
    total_seeds: 870,
    num_peers: 3,
    total_peers: 14,
    stop_at_ratio: true,
    stop_ratio: 2,
    remove_at_ratio: false,
  },
  "00000000000000000000000000000000000d0c03": {
    name: "Arch Linux 2024.05.01 x86_64",
    state: "Paused",
    progress: 50,
    total_size: 1_050_000_000,
    total_wanted: 1_050_000_000,
    total_done: 525_000_000,
    total_remaining: 525_000_000,
    download_payload_rate: 0,
    upload_payload_rate: 0,
    eta: 0,
    ratio: 0.4,
    all_time_download: 525_000_000,
    total_uploaded: 210_000_000,
    time_added: 1_716_500_000,
    completed_time: 0,
    save_path: "/downloads",
    message: "OK",
    label: "",
    files: [
      { index: 0, path: "archlinux-2024.05.01-x86_64.iso", size: 1_050_000_000, offset: 0 },
    ],
    file_progress: [0.5],
    trackers: [],
    tracker_host: "",
    tracker_status: "",
    num_seeds: 0,
    total_seeds: 0,
    num_peers: 0,
    total_peers: 0,
    stop_at_ratio: false,
    stop_ratio: 2,
    remove_at_ratio: false,
  },
};
// Legacy libtorrent session-status names, the ones Deluge 2.x back-compat-maps
// and the only ones 1.3 knows.
const DEMO_DELUGE_SESSION_STATUS = {
  payload_download_rate: 5_400_000,
  payload_upload_rate: 1_100_000,
  total_payload_download: 850_000_000_000,
  total_payload_upload: 420_000_000_000,
};
// KiB/s, negative = unlimited (0 would throttle to a standstill).
const DEMO_DELUGE_CONFIG_VALUES = {
  max_download_speed: -1,
  max_upload_speed: 500,
};

// Shared across radarr/sonarr/lidarr — the /diskspace payload is identical on
// all three. Percentages chosen to exercise the amber (≥70%) and red (≥85%)
// bar thresholds in demo screenshots.
const DEMO_ARR_DISKSPACE = [
  { path: "/", label: "/", freeSpace: 48_000_000_000, totalSpace: 250_000_000_000 }, // ~81% used → amber
  { path: "/data", label: "/data", freeSpace: 2_400_000_000_000, totalSpace: 16_000_000_000_000 }, // ~85% used → red
];

// System > Health issues for the *arr alert badge (#210). Sonarr shows the
// issue from the feature request (a long-down indexer) plus an update notice;
// Radarr/Prowlarr a warning each; Lidarr is healthy (empty) to show the
// no-badge case.
const DEMO_SONARR_HEALTH = [
  {
    source: "IndexerStatusCheck",
    type: "error",
    message: "Indexers unavailable due to failures for more than 6 hours: NZBgeek",
    wikiUrl: "https://wiki.servarr.com/sonarr/system#indexers-are-unavailable-due-to-failures",
  },
  {
    source: "UpdateCheck",
    type: "warning",
    message: "New update is available",
    wikiUrl: "https://wiki.servarr.com/sonarr/system#updates",
  },
];
const DEMO_RADARR_HEALTH = [
  {
    source: "ImportListStatusCheck",
    type: "warning",
    message: "Lists unavailable due to failures: Trakt Watchlist",
    wikiUrl: "https://wiki.servarr.com/radarr/system#lists-are-unavailable-due-to-failures",
  },
];
const DEMO_PROWLARR_HEALTH = [
  {
    source: "IndexerStatusCheck",
    type: "warning",
    message: "Indexers unavailable due to failures for more than 6 hours: 1337x",
    wikiUrl: "https://wiki.servarr.com/prowlarr/system#indexers-are-unavailable-due-to-failures",
  },
];

// --- unRAID (GraphQL) ---
// unraid-api.ts unwraps the {data} envelope itself, so these payloads are
// envelope-shaped. BigInt fields are strings on the wire — kept as strings
// here to exercise the toNum coercion path.

const DEMO_UNRAID_CONTAINERS = [
  { id: "c1", names: ["/plex"], image: "lscr.io/linuxserver/plex:latest", state: "RUNNING", status: "Up 12 days", autoStart: true, isUpdateAvailable: false, isOrphaned: false },
  { id: "c2", names: ["/radarr"], image: "lscr.io/linuxserver/radarr:latest", state: "RUNNING", status: "Up 12 days", autoStart: true, isUpdateAvailable: true, isOrphaned: false },
  { id: "c3", names: ["/sonarr"], image: "lscr.io/linuxserver/sonarr:latest", state: "RUNNING", status: "Up 12 days", autoStart: true, isUpdateAvailable: false, isOrphaned: false },
  { id: "c4", names: ["/qbittorrent"], image: "lscr.io/linuxserver/qbittorrent:latest", state: "RUNNING", status: "Up 3 days", autoStart: true, isUpdateAvailable: false, isOrphaned: false },
  { id: "c5", names: ["/postgres"], image: "postgres:16", state: "EXITED", status: "Exited (0) 2 weeks ago", autoStart: false, isUpdateAvailable: false, isOrphaned: false },
  { id: "c6", names: ["/homeassistant"], image: "ghcr.io/home-assistant/home-assistant:stable", state: "RUNNING", status: "Up 12 days", autoStart: true, isUpdateAvailable: false, isOrphaned: false },
];

// One ArrayDisk row per role: 2 parity, 4 data (one warm at 86% to exercise
// the red bar), a 2-disk "cache" pool + a named "nvme" pool.
const DEMO_UNRAID_ARRAY = {
  state: "STARTED",
  capacity: { disks: { free: "24", used: "4", total: "28" }, kilobytes: { free: "14200000000", used: "25800000000", total: "40000000000" } },
  parities: [
    { idx: 0, name: "parity", device: "sdb", size: "9766436864", status: "DISK_OK", type: "PARITY", temp: 34, rotational: true, isSpinning: true, fsSize: null, fsFree: null, fsUsed: null, fsType: null },
    { idx: 29, name: "parity2", device: "sdc", size: "9766436864", status: "DISK_OK", type: "PARITY", temp: 33, rotational: true, isSpinning: false, fsSize: null, fsFree: null, fsUsed: null, fsType: null },
  ],
  disks: [
    { idx: 1, name: "disk1", device: "sdd", size: "9766436864", status: "DISK_OK", type: "DATA", temp: 36, rotational: true, isSpinning: true, fsSize: "10000000000", fsFree: "1400000000", fsUsed: "8600000000", fsType: "xfs" },
    { idx: 2, name: "disk2", device: "sde", size: "9766436864", status: "DISK_OK", type: "DATA", temp: 35, rotational: true, isSpinning: true, fsSize: "10000000000", fsFree: "4200000000", fsUsed: "5800000000", fsType: "xfs" },
    { idx: 3, name: "disk3", device: "sdf", size: "9766436864", status: "DISK_OK", type: "DATA", temp: 31, rotational: true, isSpinning: false, fsSize: "10000000000", fsFree: "5100000000", fsUsed: "4900000000", fsType: "xfs" },
    { idx: 4, name: "disk4", device: "sdg", size: "9766436864", status: "DISK_OK", type: "DATA", temp: 30, rotational: true, isSpinning: false, fsSize: "10000000000", fsFree: "3500000000", fsUsed: "6500000000", fsType: "xfs" },
  ],
  caches: [
    { idx: 30, name: "cache", device: "nvme0n1", size: "976762584", status: "DISK_OK", type: "CACHE", temp: 42, rotational: false, isSpinning: true, fsSize: "2000000000", fsFree: "1240000000", fsUsed: "760000000", fsType: "btrfs" },
    { idx: 31, name: "cache2", device: "nvme1n1", size: "976762584", status: "DISK_OK", type: "CACHE", temp: 44, rotational: false, isSpinning: true, fsSize: "2000000000", fsFree: "1240000000", fsUsed: "760000000", fsType: "btrfs" },
    { idx: 32, name: "apps", device: "nvme2n1", size: "488386584", status: "DISK_OK", type: "CACHE", temp: 39, rotational: false, isSpinning: true, fsSize: "500000000", fsFree: "310000000", fsUsed: "190000000", fsType: "btrfs" },
  ],
  boot: { idx: 33, name: "flash", device: "sda", size: "30302208" },
};

// Physical disks: everything the array claims plus two unassigned devices
// (drives the Unassigned group in demo mode).
const DEMO_UNRAID_DISKS = [
  ...["sdb", "sdc", "sdd", "sde", "sdf", "sdg"].map((device, i) => ({
    id: `disk-${device}`,
    device,
    name: `WDC WD100EFAX-68 (${device})`,
    vendor: "Western Digital",
    size: 10000831348736,
    serialNum: `WD-JEHT000${i}`,
    temperature: 33,
    smartStatus: "OK",
    isSpinning: i < 3,
    interfaceType: "SATA",
  })),
  { id: "disk-nvme0n1", device: "nvme0n1", name: "Samsung 970 EVO 1TB", vendor: "Samsung", size: 1000204886016, serialNum: "S467NX0M400001", temperature: 42, smartStatus: "OK", isSpinning: true, interfaceType: "PCIe" },
  { id: "disk-nvme1n1", device: "nvme1n1", name: "Samsung 970 EVO 1TB", vendor: "Samsung", size: 1000204886016, serialNum: "S467NX0M400002", temperature: 44, smartStatus: "OK", isSpinning: true, interfaceType: "PCIe" },
  { id: "disk-nvme2n1", device: "nvme2n1", name: "WD Black SN770 500GB", vendor: "Western Digital", size: 500107862016, serialNum: "23111J440105", temperature: 39, smartStatus: "OK", isSpinning: true, interfaceType: "PCIe" },
  { id: "disk-sda", device: "sda", name: "SanDisk Cruzer 32GB", vendor: "SanDisk", size: 31029460992, serialNum: "4C530001180322101234", temperature: null, smartStatus: "OK", isSpinning: true, interfaceType: "USB" },
  { id: "disk-sdh", device: "sdh", name: "Seagate IronWolf 8TB (sdh)", vendor: "Seagate", size: 8001563222016, serialNum: "ZA1B2C3D", temperature: 29, smartStatus: "OK", isSpinning: false, interfaceType: "SATA" },
  { id: "disk-sdi", device: "sdi", name: "Kingston A400 240GB (sdi)", vendor: "Kingston", size: 240057409536, serialNum: "50026B7682D8E5F1", temperature: 27, smartStatus: "OK", isSpinning: true, interfaceType: "SATA" },
];

const DEMO_TDARR_STATUS = {
  status: "good",
  isProduction: true,
  os: "linux",
  version: "2.86.01",
  buildDate: "2026_08_05T06_27_22z",
  uptime: 238143,
  serverEngine: "nodejs",
};

const DEMO_TDARR_RES_STATS = {
  process: { uptime: 238141, heapUsedMB: "43.1", heapTotalMB: "49.2" },
  os: { cpuPerc: "18.40", memUsedGB: "6.2", memTotalGB: "15.4" },
};

const DEMO_TDARR_NODES = {
  demoNode1: {
    _id: "demoNode1",
    nodeName: "Media_Worker",
    remoteAddress: "127.0.0.1",
    workerLimits: { healthcheckcpu: 1, healthcheckgpu: 1, transcodecpu: 1, transcodegpu: 2 },
    // Field names confirmed against the Tdarr WebUI's own JS bundle (see
    // TdarrWorker in lib/types.ts) rather than a live populated worker.
    workers: {
      demoWorker1: {
        file: "/data/media/movies/Sample Movie (2025)/Sample Movie (2025) WEBDL-1080p.mkv",
        fps: 62,
        percentage: 47,
        ETA: "4m 12s",
        originalfileSizeInGbytes: 8.42,
        estSize: 3.98,
        container: "mkv",
        workerType: "transcodegpu",
      },
    },
    resStats: DEMO_TDARR_RES_STATS,
    queueLengths: { healthcheckcpu: 0, healthcheckgpu: 3, transcodecpu: 0, transcodegpu: 1 },
    nodePaused: false,
    nodeEngine: "nodejs",
    protocolVersion: "socket.io-node-v1",
  },
};

const DEMO_TDARR_STATISTICS = [
  {
    _id: "statistics",
    totalFileCount: 751,
    totalTranscodeCount: 958,
    totalHealthCheckCount: 12539,
    sizeDiff: 330.37,
    tdarrScore: "100.0",
    healthCheckScore: "100.0",
    // Match what the demo /client/status-tables handler returns per table
    // (2 demo files: 1 Queued, 1 Not required, both health-check Success).
    table0Count: 0,
    table1Count: 1,
    table2Count: 1,
    table3Count: 0,
    table4Count: 0,
    table5Count: 2,
    table6Count: 0,
  },
];

const DEMO_TDARR_GLOBAL_SETTINGS = {
  _id: "globalsettings",
  ignoreSchedules: false,
  queueSortType: "sortSizeSmallest",
  enableBumpedFiles: true,
  alternateLibraries: false,
  prioritiseLibraries: false,
  prioritiseTranscodes: false,
  prioritiseHealthChecks: false,
};

const DEMO_TDARR_LIBRARIES = [
  {
    _id: "demoLib1",
    name: "Movies",
    folder: "/data/media/movies",
    processLibrary: true,
    processTranscodes: true,
    processHealthChecks: true,
  },
  {
    _id: "demoLib2",
    name: "TV",
    folder: "/data/media/tv",
    processLibrary: true,
    processTranscodes: true,
    processHealthChecks: true,
  },
];

const DEMO_TDARR_FILES = [
  {
    _id: "/data/media/movies/Sample Movie (2025)/Sample Movie (2025) WEBDL-1080p.mkv",
    file: "/data/media/movies/Sample Movie (2025)/Sample Movie (2025) WEBDL-1080p.mkv",
    fileNameWithoutExtension: "Sample Movie (2025) WEBDL-1080p",
    DB: "demoLib1",
    container: "mkv",
    file_size: 8420,
    video_resolution: "1080p",
    video_codec_name: "h264",
    audio_codec_name: "eac3",
    bit_rate: 8123456,
    duration: 6543,
    HealthCheck: "Success",
    TranscodeDecisionMaker: "Queued",
    lastHealthCheckDate: Date.now() - 3600_000,
    lastTranscodeDate: 0,
    oldSize: 8.22,
    newSize: 0,
    newVsOldRatio: 0,
    createdAt: Date.now() - 30 * 86400_000,
  },
  {
    _id: "/data/media/tv/Sample Show/Season 01/Sample Show S01E01.mkv",
    file: "/data/media/tv/Sample Show/Season 01/Sample Show S01E01.mkv",
    fileNameWithoutExtension: "Sample Show S01E01",
    DB: "demoLib2",
    container: "mkv",
    file_size: 1980,
    video_resolution: "1080p",
    video_codec_name: "hevc",
    audio_codec_name: "aac",
    bit_rate: 3123456,
    duration: 1320,
    HealthCheck: "Success",
    TranscodeDecisionMaker: "Not required",
    lastHealthCheckDate: Date.now() - 7200_000,
    lastTranscodeDate: Date.now() - 5 * 86400_000,
    oldSize: 2.4,
    newSize: 1.93,
    newVsOldRatio: 80,
    createdAt: Date.now() - 60 * 86400_000,
  },
];

// --- Bindery demo fixtures ---
//
// Deliberately reproduces Bindery's real envelope shapes rather than flattening
// them: the /author and /book routes are offset-paginated objects while /queue
// is its own {items, partial} shape. Demo mode is the only place outside unit
// tests where unwrapBinderyList() sees all of them.

function makeBinderyAuthor(
  id: number,
  authorName: string,
  foreignAuthorId: string,
  bookCount: number,
  monitored = true,
) {
  return {
    id,
    foreignAuthorId,
    authorName,
    sortName: authorName.split(" ").slice(-1)[0] + ", " + authorName.split(" ")[0],
    description: `${authorName} is a demo author used to preview the Books tab.`,
    // Matches the real shape: a relative image-proxy path, not a URL.
    imageUrl: `/api/v1/images?url=${encodeURIComponent(`https://covers.example/${id}.jpg`)}`,
    monitored,
    monitorMode: "all",
    metadataProvider: "openlibrary",
    averageRating: 4.2,
    ratingsCount: 1840,
    createdAt: "2026-02-11T09:00:00Z",
    // Only bookCount is ever populated upstream; the other two are always 0.
    statistics: { bookCount, availableBookCount: 0, wantedBookCount: 0 },
  };
}

function makeBinderyBook(
  id: number,
  title: string,
  authorId: number,
  year: number,
  status: string,
  mediaType = "ebook",
) {
  return {
    id,
    foreignBookId: `OL${id}W`,
    authorId,
    title,
    description: `${title} is a demo book used to preview the Books tab.`,
    imageUrl: `/api/v1/images?url=${encodeURIComponent(`https://covers.example/b${id}.jpg`)}`,
    releaseDate: `${year}-06-01T00:00:00Z`,
    genres: ["Science Fiction"],
    averageRating: 4.4,
    ratingsCount: 920,
    monitored: true,
    status,
    mediaType,
    language: "eng",
    createdAt: "2026-02-11T09:00:00Z",
  };
}

const DEMO_BINDERY_AUTHORS = [
  makeBinderyAuthor(1, "Andy Weir", "/authors/OL7115219A", 4),
  makeBinderyAuthor(2, "Becky Chambers", "/authors/OL7360590A", 6),
  makeBinderyAuthor(3, "Ursula K. Le Guin", "/authors/OL22242A", 22, false),
];

const DEMO_BINDERY_BOOKS = [
  makeBinderyBook(101, "Project Hail Mary", 1, 2021, "imported"),
  makeBinderyBook(102, "The Martian", 1, 2011, "imported", "both"),
  makeBinderyBook(103, "Artemis", 1, 2017, "wanted"),
  makeBinderyBook(201, "A Psalm for the Wild-Built", 2, 2021, "imported", "audiobook"),
  makeBinderyBook(202, "The Long Way to a Small, Angry Planet", 2, 2014, "downloading"),
  makeBinderyBook(301, "The Left Hand of Darkness", 3, 1969, "wanted"),
];

// The offset envelope /author, /book and /history all use.
function binderyPage<T>(items: T[]) {
  return { items, total: items.length, limit: 500, offset: 0 };
}

const DEMO_BINDERY_QUEUE = {
  items: [
    {
      id: 901,
      guid: "demo-guid-901",
      title: "Becky.Chambers.The.Long.Way.To.A.Small.Angry.Planet.epub",
      status: "downloading",
      size: 4_194_304,
      protocol: "usenet",
      addedAt: "2026-02-18T18:20:00Z",
      bookId: 202,
      percentage: "64.5",
      timeLeft: "00:02:11",
      speed: "3.1 MB/s",
      book: {
        id: 202,
        title: "The Long Way to a Small, Angry Planet",
        authorId: 2,
        authorName: "Becky Chambers",
      },
    },
    {
      id: 902,
      guid: "demo-guid-902",
      title: "Andy.Weir.Artemis.Audiobook.m4b",
      status: "importFailed",
      size: 512_000_000,
      protocol: "usenet",
      errorMessage: "No files found are eligible for import",
      addedAt: "2026-02-18T15:02:00Z",
      bookId: 103,
      book: {
        id: 103,
        title: "Artemis",
        authorId: 1,
        authorName: "Andy Weir",
      },
    },
  ],
};

const DEMO_BINDERY_STATUS = {
  version: "1.32.2",
  commit: "demo",
  buildDate: "2026-08-25T00:00:00Z",
};

// --- Autobrr demo fixtures ---

const DEMO_AUTOBRR_STATS = {
  total_count: 18432,
  filtered_count: 1843,
  filter_rejected_count: 16589,
  push_approved_count: 312,
  push_rejected_count: 84,
  push_error_count: 3,
};

// Compact factory — a full Release literal is ~20 lines and the feed needs
// eight of them. `minsAgo` keeps the timestamps fresh on every launch.
function autobrrDemoRelease(
  id: number,
  name: string,
  indexer: string,
  filter: string,
  status: "PUSH_APPROVED" | "PUSH_REJECTED" | "PUSH_ERROR" | null,
  size: number,
  minsAgo: number,
) {
  const timestamp = new Date(Date.now() - minsAgo * 60000).toISOString();
  return {
    id,
    filter_status: "FILTER_APPROVED",
    rejections: [] as string[],
    indexer: { id: 1, name: indexer, identifier: indexer.toLowerCase() },
    filter,
    protocol: "torrent",
    name,
    title: name.split(".")[0]!.replace(/\./g, " "),
    size,
    info_url: "",
    timestamp,
    action_status:
      status === null
        ? []
        : [
            {
              id: id * 10,
              status,
              action: "qBittorrent",
              action_id: 1,
              type: "QBITTORRENT",
              client: "qBittorrent",
              filter,
              rejections:
                status === "PUSH_REJECTED" ? ["max active downloads reached"] : [],
              timestamp,
            },
          ],
  };
}

const DEMO_AUTOBRR_RELEASES = [
  autobrrDemoRelease(101, "The.Quiet.Signal.2026.1080p.BluRay.x264-DEMO", "AlphaBits", "Movies 1080p", "PUSH_APPROVED", 9_663_676_416, 4),
  autobrrDemoRelease(100, "Orbital.Decay.S02E05.2160p.WEB-DL.DDP5.1-DEMO", "BetaHD", "TV 4K", "PUSH_APPROVED", 5_368_709_120, 21),
  autobrrDemoRelease(99, "Midnight.Harbor.S01.Complete.1080p.WEB.h264-DEMO", "AlphaBits", "TV Packs", "PUSH_REJECTED", 32_212_254_720, 47),
  autobrrDemoRelease(98, "Static.Bloom.2025.REMUX.2160p.HDR-DEMO", "GammaCove", "Movies Remux", "PUSH_ERROR", 58_982_400_000, 93),
  autobrrDemoRelease(97, "Glass.Meridian.S03E01.1080p.WEB.h264-DEMO", "BetaHD", "TV 1080p", "PUSH_APPROVED", 3_221_225_472, 128),
  autobrrDemoRelease(96, "Paper.Lanterns.2026.720p.WEB.h264-DEMO", "AlphaBits", "Movies 1080p", null, 2_147_483_648, 166),
  autobrrDemoRelease(95, "Iron.Estuary.S01E08.2160p.WEB-DL-DEMO", "GammaCove", "TV 4K", "PUSH_APPROVED", 6_442_450_944, 204),
  autobrrDemoRelease(94, "Salt.and.Circuitry.2024.1080p.BluRay-DEMO", "BetaHD", "Movies 1080p", "PUSH_REJECTED", 10_737_418_240, 251),
];

const DEMO_AUTOBRR_FILTERS = [
  { id: 1, name: "Movies 1080p", enabled: true },
  { id: 2, name: "Movies Remux", enabled: true },
  { id: 3, name: "TV 1080p", enabled: true },
  { id: 4, name: "TV 4K", enabled: true },
  { id: 5, name: "Music FLAC", enabled: false },
];

const DEMO_AUTOBRR_IRC = [
  {
    id: 1,
    name: "AlphaBits IRC",
    enabled: true,
    server: "irc.alphabits.demo",
    port: 6697,
    nick: "dashboarr",
    connected: true,
    connected_since: new Date(Date.now() - 86_400_000 * 3).toISOString(),
    channels: [
      { id: 1, enabled: true, name: "#announces", monitoring: true, state: "Monitoring" },
    ],
    connection_errors: [] as string[],
    healthy: true,
  },
  {
    id: 2,
    name: "BetaHD IRC",
    enabled: true,
    server: "irc.betahd.demo",
    port: 6697,
    nick: "dashboarr",
    connected: false,
    connected_since: "",
    channels: [
      { id: 2, enabled: true, name: "#beta-announce", monitoring: false, state: "Error" },
    ],
    connection_errors: ["dial tcp: connection refused"],
    healthy: false,
  },
];

// --- Cleanuparr demo fixtures ---

// Static 7-day numbers — the `hours` param is ignored in demo (same stance as
// Tautulli's time_range). Breakdown keys are PascalCase enum names and only
// active ones are present, mirroring the real API.
const DEMO_CLEANUPARR_STATS = {
  events: {
    total: 58,
    byType: {
      StalledStrike: 14,
      SlowSpeedStrike: 6,
      FailedImportStrike: 4,
      QueueItemDeleted: 9,
      DownloadCleaned: 11,
      SearchTriggered: 8,
      StrikeReset: 6,
    },
    bySeverity: { Information: 34, Warning: 16, Important: 6, Error: 2 },
  },
  strikes: {
    total: 24,
    byType: { Stalled: 14, SlowSpeed: 6, FailedImport: 4 },
    recovered: 6,
  },
  removals: {
    total: 9,
    byReason: { Stalled: 5, SlowSpeed: 2, AllFilesBlocked: 2 },
  },
  cleaned: {
    total: 11,
    byReason: { MaxRatioReached: 8, MaxSeedTimeReached: 3 },
  },
  searches: {
    total: 8,
    completed: 7,
    failed: 1,
    grabbed: 5,
    byReason: { Missing: 5, Replacement: 2, QualityCutoffNotMet: 1 },
  },
  jobs: {
    total: 168,
    completed: 166,
    failed: 2,
    byType: {
      QueueCleaner: {
        total: 84,
        completed: 83,
        failed: 1,
        lastRunAt: new Date(Date.now() - 9 * 60000).toISOString(),
        nextRunAt: new Date(Date.now() + 21 * 60000).toISOString(),
      },
      MalwareBlocker: {
        total: 48,
        completed: 48,
        failed: 0,
        lastRunAt: new Date(Date.now() - 14 * 60000).toISOString(),
        nextRunAt: new Date(Date.now() + 16 * 60000).toISOString(),
      },
      DownloadCleaner: {
        total: 24,
        completed: 23,
        failed: 1,
        lastRunAt: new Date(Date.now() - 32 * 60000).toISOString(),
        nextRunAt: new Date(Date.now() + 28 * 60000).toISOString(),
      },
      Seeker: {
        total: 12,
        completed: 12,
        failed: 0,
        lastRunAt: new Date(Date.now() - 55 * 60000).toISOString(),
        nextRunAt: new Date(Date.now() + 65 * 60000).toISOString(),
      },
    },
  },
  health: {
    downloadClients: [
      {
        id: "dc-1",
        name: "qBittorrent",
        type: "qBittorrent",
        isHealthy: true,
        lastChecked: new Date(Date.now() - 3 * 60000).toISOString(),
        responseTimeMs: 38.4,
        errorMessage: null,
      },
      {
        id: "dc-2",
        name: "SABnzbd",
        type: "Sabnzbd",
        isHealthy: false,
        lastChecked: new Date(Date.now() - 3 * 60000).toISOString(),
        responseTimeMs: undefined,
        errorMessage: "Connection refused",
      },
    ],
    arrInstances: [
      {
        id: "arr-1",
        name: "Radarr",
        type: "Radarr",
        isHealthy: true,
        lastChecked: new Date(Date.now() - 3 * 60000).toISOString(),
        errorMessage: null,
      },
      {
        id: "arr-2",
        name: "Sonarr",
        type: "Sonarr",
        isHealthy: true,
        lastChecked: new Date(Date.now() - 3 * 60000).toISOString(),
        errorMessage: null,
      },
    ],
  },
  timeframeHours: 168,
  generatedAt: new Date().toISOString(),
};

const DEMO_CLEANUPARR_JOBS = [
  { name: "Queue Cleaner", status: "Normal", schedule: "Every 30 minutes", nextRunTime: new Date(Date.now() + 21 * 60000).toISOString(), previousRunTime: new Date(Date.now() - 9 * 60000).toISOString(), jobType: "QueueCleaner" },
  { name: "Malware Blocker", status: "Normal", schedule: "Every 30 minutes", nextRunTime: new Date(Date.now() + 16 * 60000).toISOString(), previousRunTime: new Date(Date.now() - 14 * 60000).toISOString(), jobType: "MalwareBlocker" },
  { name: "Download Cleaner", status: "Normal", schedule: "Every hour", nextRunTime: new Date(Date.now() + 28 * 60000).toISOString(), previousRunTime: new Date(Date.now() - 32 * 60000).toISOString(), jobType: "DownloadCleaner" },
  { name: "Seeker", status: "Normal", schedule: "Every 2 hours", nextRunTime: new Date(Date.now() + 65 * 60000).toISOString(), previousRunTime: new Date(Date.now() - 55 * 60000).toISOString(), jobType: "Seeker" },
];

// 32 rows across severities/types so the events feed pages twice in demo
// (pageSize 25). Deterministic pattern — no RNG, identical every launch.
const DEMO_CLEANUPARR_EVENTS = (() => {
  const templates = [
    { eventType: "StalledStrike", severity: "Warning", message: "Strike 2/3: download stalled", itemTitle: "Orbital.Decay.S02E05.2160p.WEB-DL", strikeCount: 2 },
    { eventType: "QueueItemDeleted", severity: "Important", message: "Removed stalled download after 3 strikes", itemTitle: "Midnight.Harbor.S01E03.1080p.WEB", strikeCount: 3 },
    { eventType: "DownloadCleaned", severity: "Information", message: "Cleaned after reaching max ratio", itemTitle: "The.Quiet.Signal.2026.1080p.BluRay", strikeCount: null },
    { eventType: "SearchTriggered", severity: "Information", message: "Search started for missing item", itemTitle: "Glass Meridian S03E02", strikeCount: null },
    { eventType: "SlowSpeedStrike", severity: "Warning", message: "Strike 1/3: below minimum speed", itemTitle: "Static.Bloom.2025.REMUX.2160p", strikeCount: 1 },
    { eventType: "StrikeReset", severity: "Information", message: "Download recovered, strikes reset", itemTitle: "Iron.Estuary.S01E08.2160p.WEB-DL", strikeCount: null },
    { eventType: "QueueItemDeleted", severity: "Error", message: "Removed: every file matched the malware blocklist", itemTitle: "Paper.Lanterns.2026.720p.WEB", strikeCount: null },
    { eventType: "FailedImportStrike", severity: "Warning", message: "Strike 1/3: failed to import", itemTitle: "Salt.and.Circuitry.2024.1080p.BluRay", strikeCount: 1 },
  ];
  return Array.from({ length: 32 }, (_, i) => {
    const t = templates[i % templates.length]!;
    return {
      id: `demo-event-${i + 1}`,
      timestamp: new Date(Date.now() - (i + 1) * 47 * 60000).toISOString(),
      isDryRun: i % 11 === 0,
      ...t,
    };
  });
})();

// --- Beszel ---
// Wire shapes use Beszel's real terse `info`/`stats` keys (see the "---
// Beszel Types ---" section of lib/types.ts) so lib/beszel-normalize.ts is
// exercised in demo mode too, not just against a live hub.

const DEMO_BESZEL_SYSTEM_A = {
  id: "demo-beszel-sys-a",
  name: "media-server",
  status: "up",
  host: "192.168.1.20",
  port: "45876",
  info: {
    t: 8,
    u: 452_113,
    cpu: 32.4,
    mp: 61.2,
    dp: 54.8,
    v: "0.19.0",
    p: false,
    g: 18.6,
    dt: 62,
    os: 0,
    bb: 8_234_112,
    la: [2.1, 1.8, 1.5],
    ct: 1,
    efs: { data: 71.3 },
  },
  created: "2026-01-04T10:00:00.000Z",
  updated: new Date().toISOString(),
};

const DEMO_BESZEL_SYSTEM_B = {
  id: "demo-beszel-sys-b",
  name: "backup-nas",
  status: "paused",
  host: "192.168.1.30",
  port: "45876",
  info: {
    t: 4,
    u: 1_893_004,
    cpu: 8.1,
    mp: 34.9,
    dp: 88.2,
    v: "0.19.0",
    p: true,
    os: 0,
    bb: 512_044,
    la: [0.4, 0.3, 0.2],
    ct: 2,
  },
  created: "2026-02-10T10:00:00.000Z",
  updated: new Date().toISOString(),
};

const DEMO_BESZEL_SYSTEMS = [DEMO_BESZEL_SYSTEM_A, DEMO_BESZEL_SYSTEM_B];

const DEMO_BESZEL_CONTAINERS = [
  {
    id: "demo-beszel-c1",
    system: DEMO_BESZEL_SYSTEM_A.id,
    name: "radarr",
    status: "Up 2 days",
    health: 2,
    cpu: 1.4,
    memory: 210.5,
    net: 50213,
    image: "ghcr.io/hotio/radarr:latest",
    ports: "7878",
    updated: Date.now(),
  },
  {
    id: "demo-beszel-c2",
    system: DEMO_BESZEL_SYSTEM_A.id,
    name: "sonarr",
    status: "Up 2 days",
    health: 2,
    cpu: 2.1,
    memory: 245.9,
    net: 68321,
    image: "ghcr.io/hotio/sonarr:latest",
    ports: "8989",
    updated: Date.now(),
  },
  {
    id: "demo-beszel-c3",
    system: DEMO_BESZEL_SYSTEM_A.id,
    name: "jellyfin",
    status: "Up 2 days",
    health: 2,
    cpu: 12.8,
    memory: 892.1,
    net: 1_245_332,
    image: "ghcr.io/hotio/jellyfin:latest",
    ports: "8096",
    updated: Date.now(),
  },
  {
    id: "demo-beszel-c4",
    system: DEMO_BESZEL_SYSTEM_B.id,
    name: "duplicati",
    status: "Up 5 hours",
    health: 0,
    cpu: 0.3,
    memory: 88.4,
    net: 1023,
    image: "duplicati/duplicati:latest",
    ports: "8200",
    updated: Date.now(),
  },
];

// Synthetic rollups, generated at request time so they always read as
// "recent" instead of drifting stale like a frozen fixture would. Spaced by
// the requested rollup type so every chart range (1h..30d) has a full window,
// and keyed by system id so each system's charts show their own numbers. Uses
// the newer byte-array fields (mem/dio/b/swap) so demo mode exercises the
// same path as a current agent.
const DEMO_BESZEL_POINTS = 60;
const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

function demoBeszelTimes(rollup: string) {
  const stepMs = (parseInt(rollup, 10) || 1) * 60_000;
  const now = Date.now();
  return Array.from({ length: DEMO_BESZEL_POINTS }, (_, i) => ({
    t: i / (DEMO_BESZEL_POINTS - 1),
    wave: Math.sin((i / 12) * Math.PI * 2),
    created: new Date(now - (DEMO_BESZEL_POINTS - 1 - i) * stepMs).toISOString(),
  }));
}

function demoBeszelStats(systemId: string, rollup: string) {
  const isBackupNas = systemId === DEMO_BESZEL_SYSTEM_B.id;
  return demoBeszelTimes(rollup)
    .map(({ t, wave, created }, i) => {
      const memTotal = (isBackupNas ? 32 : 16) * GIB;
      const memUsed = memTotal * (isBackupNas ? 0.28 + t * 0.08 : 0.4 + t * 0.15 + wave * 0.03);
      const busy = isBackupNas ? 0 : Math.max(0, wave);
      return {
        id: `demo-beszel-stat-${systemId}-${i}`,
        system: systemId,
        type: rollup,
        created,
        stats: {
          cpu: isBackupNas ? 8 + wave * 3 : 30 + wave * 15,
          mp: (memUsed / memTotal) * 100,
          mem: [memTotal, memUsed, memTotal * 0.2, 0],
          d: isBackupNas ? 3725.8 : 467.35,
          du: isBackupNas ? 3280 + t * 15 : 260 + t * 5,
          dp: isBackupNas ? 88 + t * 0.5 : 55 + t,
          dio: [(4 + busy * 40) * MIB, (1 + busy * 12) * MIB],
          b: [(0.5 + busy * 6) * MIB, (2 + busy * 25) * MIB],
          la: isBackupNas ? [0.3 + t * 0.2, 0.25, 0.2] : [1.5 + wave, 1.2 + wave * 0.5, 1.0],
          t: isBackupNas
            ? { cpu_thermal: 41 + wave * 2, nvme0: 38 + wave }
            : { coretemp: 52 + wave * 8, nvme0: 44 + wave * 3 },
          ...(isBackupNas ? {} : { g: { "0": { n: "Intel Arc A380", u: 20 + busy * 40 } } }),
          swap: [4 * GIB, (isBackupNas ? 0.1 : 0.6 + t * 0.2) * GIB],
        },
      };
    })
    .reverse(); // newest first, matching the real sort=-created
}

function demoBeszelContainerStats(systemId: string, rollup: string) {
  const containers = DEMO_BESZEL_CONTAINERS.filter((c) => c.system === systemId);
  return demoBeszelTimes(rollup)
    .map(({ wave, created }, i) => ({
      id: `demo-beszel-cstat-${systemId}-${i}`,
      system: systemId,
      type: rollup,
      created,
      stats: containers.map((c, ci) => {
        const swing = 1 + Math.sin((i + ci * 5) / 4) * 0.4 + wave * 0.1;
        return {
          n: c.name,
          c: c.cpu * swing,
          m: c.memory * (0.9 + swing * 0.1),
          b: [Math.round(c.cpu * swing * 40_000), Math.round(c.cpu * swing * 120_000)],
        };
      }),
    }))
    .reverse();
}

/**
 * One synthetic rt_metrics message ({stats, container}) for demo mode's Live
 * view. The rollup generators index their waves by position, so the newest
 * point is jittered by wall-clock time to keep a 1-second stream moving.
 */
export function demoBeszelRealtimeMessage(systemId: string, now = Date.now()) {
  const wobble = Math.sin(now / 4000);
  const stats = { ...demoBeszelStats(systemId, "1m")[0].stats };
  stats.cpu = Math.max(0, stats.cpu + wobble * 8);
  stats.b = [Math.round(stats.b[0] * (1 + wobble * 0.5)), Math.round(stats.b[1] * (1 + wobble * 0.5))];
  const container = demoBeszelContainerStats(systemId, "1m")[0].stats.map((c) => ({
    ...c,
    c: Math.max(0, c.c * (1 + wobble * 0.3)),
  }));
  return { stats, info: {}, container };
}

// --- Navidrome ---
// Wire shapes are upstream-exact: the Subsonic `subsonic-response` envelope
// (so lib/navidrome-normalize.ts's unwrap runs for real), an ISO lastScan, and
// totalSize in bytes on the native /api/library row.

function navidromeEnvelope(key: string, payload: unknown) {
  return {
    "subsonic-response": {
      status: "ok",
      version: "1.16.1",
      type: "navidrome",
      serverVersion: "0.63.2",
      openSubsonic: true,
      ...(key ? { [key]: payload } : {}),
    },
  };
}

const DEMO_NAVIDROME_SCAN_STATUS = {
  scanning: false,
  count: 18432,
  folderCount: 1247,
  lastScan: "2026-08-27T04:12:00Z",
  scanType: "quick",
  elapsedTime: 41_000_000_000,
};

const DEMO_NAVIDROME_LIBRARIES = [
  {
    id: 1,
    name: "Music Library",
    path: "/music",
    lastScanAt: "2026-08-27T04:12:00Z",
    lastScanStartedAt: "2026-08-27T04:11:19Z",
    fullScanInProgress: false,
    totalSongs: 18432,
    totalAlbums: 1583,
    totalArtists: 742,
    totalFolders: 1247,
    totalFiles: 19104,
    totalMissingFiles: 12,
    totalSize: 412_884_996_608,
    totalDuration: 4_912_800,
  },
];

const DEMO_NAVIDROME_ALBUMS = [
  { id: "al-1", name: "Selected Ambient Works 85-92", artist: "Aphex Twin", artistId: "ar-1", coverArt: "al-1", songCount: 13, duration: 4574, year: 1992, genre: "Ambient Techno", created: "2026-08-21T18:02:00Z" },
  { id: "al-2", name: "Music Has the Right to Children", artist: "Boards of Canada", artistId: "ar-2", coverArt: "al-2", songCount: 18, duration: 4059, year: 1998, genre: "IDM", created: "2026-08-19T09:41:00Z" },
  { id: "al-3", name: "Homogenic", artist: "Bjork", artistId: "ar-3", coverArt: "al-3", songCount: 10, duration: 2531, year: 1997, genre: "Art Pop", created: "2026-08-14T22:15:00Z" },
  { id: "al-4", name: "In Rainbows", artist: "Radiohead", artistId: "ar-4", coverArt: "al-4", songCount: 10, duration: 2570, year: 2007, genre: "Alternative", created: "2026-08-11T12:30:00Z" },
  { id: "al-5", name: "Untrue", artist: "Burial", artistId: "ar-5", coverArt: "al-5", songCount: 13, duration: 3060, year: 2007, genre: "Dubstep", created: "2026-08-04T07:55:00Z" },
  { id: "al-6", name: "Blue Lines", artist: "Massive Attack", artistId: "ar-6", coverArt: "al-6", songCount: 9, duration: 2517, year: 1991, genre: "Trip Hop", created: "2026-07-30T16:20:00Z" },
];

const DEMO_NAVIDROME_ARTISTS_INDEX = {
  ignoredArticles: "The El La Los Las Le Les Os As O A",
  lastModified: 1787_000_000_000,
  index: [
    { name: "A", artist: [{ id: "ar-1", name: "Aphex Twin", albumCount: 14, coverArt: "ar-1" }] },
    { name: "B", artist: [
      { id: "ar-2", name: "Boards of Canada", albumCount: 8, coverArt: "ar-2" },
      { id: "ar-3", name: "Bjork", albumCount: 11, coverArt: "ar-3" },
      { id: "ar-5", name: "Burial", albumCount: 6, coverArt: "ar-5" },
    ] },
    { name: "M", artist: [{ id: "ar-6", name: "Massive Attack", albumCount: 7, coverArt: "ar-6" }] },
    { name: "R", artist: [{ id: "ar-4", name: "Radiohead", albumCount: 9, coverArt: "ar-4" }] },
  ],
};

// getArtists is the Overview's album-artist count (#473), so the demo answers it
// with a plausible library-sized index. The six named artists above stay the
// search3 corpus; the filler only exists to be counted, and stays under the
// role-inflated totalArtists on DEMO_NAVIDROME_LIBRARIES.
const DEMO_NAVIDROME_ALBUM_ARTIST_COUNT = 318;
const DEMO_NAVIDROME_GET_ARTISTS = {
  ...DEMO_NAVIDROME_ARTISTS_INDEX,
  index: [
    ...DEMO_NAVIDROME_ARTISTS_INDEX.index,
    {
      name: "#",
      artist: Array.from(
        {
          length:
            DEMO_NAVIDROME_ALBUM_ARTIST_COUNT -
            DEMO_NAVIDROME_ARTISTS_INDEX.index.flatMap((i) => i.artist).length,
        },
        (_, i) => ({ id: `ar-f${i}`, name: `Artist ${i + 1}`, albumCount: 1 + (i % 7), coverArt: "" }),
      ),
    },
  ],
};

const DEMO_NAVIDROME_NOW_PLAYING = {
  entry: [
    {
      id: "sg-1", parent: "al-2", title: "Roygbiv", album: "Music Has the Right to Children",
      artist: "Boards of Canada", albumId: "al-2", artistId: "ar-2", coverArt: "al-2",
      duration: 151, track: 12, year: 1998, genre: "IDM", suffix: "flac", bitRate: 1006,
      username: "renzo", minutesAgo: 0, playerId: 3, playerName: "Feishin",
      state: "playing", positionMs: 47_000, playbackRate: 1,
    },
    {
      id: "sg-2", parent: "al-5", title: "Archangel", album: "Untrue",
      artist: "Burial", albumId: "al-5", artistId: "ar-5", coverArt: "al-5",
      duration: 236, track: 2, year: 2007, genre: "Dubstep", suffix: "mp3", bitRate: 320,
      username: "sam", minutesAgo: 1, playerId: 8, playerName: "play:Sub",
      state: "paused", positionMs: 118_000, playbackRate: 1,
    },
  ],
};

const DEMO_NAVIDROME_PLAYLISTS = [
  { id: "pl-1", name: "Late Night", comment: "Slow, dark, mostly instrumental.", songCount: 42, duration: 11_280, public: false, owner: "renzo", created: "2026-03-02T21:10:00Z", changed: "2026-08-25T23:41:00Z", coverArt: "pl-1" },
  { id: "pl-2", name: "Focus", comment: "", songCount: 88, duration: 24_600, public: true, owner: "renzo", created: "2025-11-14T08:00:00Z", changed: "2026-08-20T10:05:00Z", coverArt: "pl-2" },
  { id: "pl-3", name: "Recently Added", comment: "Smart playlist", songCount: 25, duration: 6_400, public: false, owner: "renzo", created: "2026-01-05T12:00:00Z", changed: "2026-08-27T04:12:00Z", coverArt: "pl-3" },
];

const DEMO_NAVIDROME_PLAYLIST_TRACKS = [
  { id: "sg-1", title: "Roygbiv", artist: "Boards of Canada", album: "Music Has the Right to Children", albumId: "al-2", coverArt: "al-2", duration: 151, track: 12 },
  { id: "sg-3", title: "Xtal", artist: "Aphex Twin", album: "Selected Ambient Works 85-92", albumId: "al-1", coverArt: "al-1", duration: 293, track: 1 },
  { id: "sg-2", title: "Archangel", artist: "Burial", album: "Untrue", albumId: "al-5", coverArt: "al-5", duration: 236, track: 2 },
  { id: "sg-4", title: "Unfinished Sympathy", artist: "Massive Attack", album: "Blue Lines", albumId: "al-6", coverArt: "al-6", duration: 308, track: 3 },
];

const DEMO_NAVIDROME_USER = {
  username: "renzo",
  adminRole: true,
  scrobblingEnabled: true,
  settingsRole: true,
  downloadRole: true,
  playlistRole: true,
  streamRole: true,
  shareRole: true,
  jukeboxRole: false,
};

const DEMO_NAVIDROME_LOGIN = {
  id: "u-1",
  name: "Renzo",
  username: "renzo",
  isAdmin: true,
  token: "demo-jwt",
};

// --- Pi-hole ---------------------------------------------------------------
// Domains are deliberately recognisable-but-generic tracker names: this screen
// is the one people screenshot, and it must not look like a real household's
// browsing history.

const DEMO_PIHOLE_SUMMARY = {
  queries: {
    total: 48213,
    blocked: 9764,
    percent_blocked: 20.3,
    unique_domains: 1842,
    forwarded: 24310,
    cached: 14139,
    frequency: 0.56,
    types: { A: 26104, AAAA: 14882, HTTPS: 4210, PTR: 1834, SRV: 612, TXT: 571 },
  },
  clients: { active: 23, total: 41 },
  gravity: {
    domains_being_blocked: 219727,
    // Fixed timestamp so the fixture is deterministic; the UI renders it as a
    // relative age, which reads as "a while ago" rather than a wrong date.
    last_update: 1756300000,
  },
};

const DEMO_PIHOLE_BLOCKING = { blocking: "enabled" as const, timer: null };

/**
 * 24h of 10-minute buckets (144 points), shaped like a real day: quiet
 * overnight, a morning ramp, an evening peak. Generated rather than written out
 * so the chart has something honest to downsample, and fully deterministic —
 * no Math.random, so demo screenshots are reproducible.
 */
const DEMO_PIHOLE_HISTORY = (() => {
  const BUCKETS = 144;
  const STEP_S = 600;
  // Anchored to a fixed instant for determinism; the chart labels off each
  // bucket's own timestamp, so the absolute date never shows.
  const startS = 1756300000 - BUCKETS * STEP_S;
  const history = [];
  for (let i = 0; i < BUCKETS; i++) {
    const hour = ((i * 10) / 60) % 24;
    // Two humps: ~09:00 and ~21:00, on a low overnight floor.
    const shape =
      0.18 +
      0.55 * Math.exp(-(((hour - 9) / 3.2) ** 2)) +
      0.85 * Math.exp(-(((hour - 21) / 2.6) ** 2));
    // Small deterministic wobble so the bars are not a smooth curve.
    const wobble = 1 + 0.12 * Math.sin(i * 1.7);
    const total = Math.round(420 * shape * wobble);
    const blocked = Math.round(total * (0.17 + 0.06 * Math.sin(i / 9)));
    const cached = Math.round((total - blocked) * 0.37);
    history.push({
      timestamp: startS + i * STEP_S,
      total,
      cached,
      blocked,
      forwarded: total - blocked - cached,
    });
  }
  return { history };
})();

const DEMO_PIHOLE_TOP_BLOCKED = {
  domains: [
    { domain: "ads.example-network.com", count: 1842 },
    { domain: "telemetry.example-app.net", count: 1317 },
    { domain: "metrics.example-cdn.io", count: 964 },
    { domain: "track.example-analytics.com", count: 758 },
    { domain: "beacon.example-media.net", count: 611 },
    { domain: "pixel.example-social.com", count: 508 },
    { domain: "collect.example-sdk.io", count: 402 },
    { domain: "events.example-mobile.net", count: 351 },
    { domain: "logs.example-device.com", count: 288 },
    { domain: "reporting.example-tv.net", count: 214 },
  ],
  total_queries: 48213,
  blocked_queries: 9764,
};

const DEMO_PIHOLE_TOP_PERMITTED = {
  domains: [
    { domain: "example-video.com", count: 3921 },
    { domain: "cdn.example-static.net", count: 2874 },
    { domain: "api.example-service.io", count: 2103 },
    { domain: "updates.example-os.com", count: 1655 },
    { domain: "mail.example-host.net", count: 1288 },
    { domain: "sync.example-cloud.io", count: 977 },
    { domain: "images.example-shop.com", count: 812 },
    { domain: "time.example-ntp.org", count: 640 },
    { domain: "chat.example-messenger.net", count: 519 },
    { domain: "maps.example-nav.com", count: 431 },
  ],
  total_queries: 48213,
  blocked_queries: 9764,
};

const DEMO_PIHOLE_TOP_CLIENTS = {
  clients: [
    { ip: "192.168.1.24", name: "living-room-tv.lan", count: 11204 },
    { ip: "192.168.1.11", name: "desktop.lan", count: 9873 },
    { ip: "192.168.1.42", name: "phone.lan", count: 7311 },
    { ip: "192.168.1.7", name: "nas.lan", count: 5622 },
    { ip: "192.168.1.63", name: null, count: 4180 },
    { ip: "192.168.1.90", name: "tablet.lan", count: 3044 },
    { ip: "127.0.0.1", name: "localhost", count: 1877 },
  ],
  total_queries: 48213,
  blocked_queries: 9764,
};

const DEMO_PIHOLE_UPSTREAMS = {
  upstreams: [
    { ip: "127.0.0.1", name: "localhost", port: -1, count: 14139, statistics: { response: 0.0002, variance: 0.0001 } },
    { ip: "1.1.1.1", name: "one.one.one.one", port: 53, count: 18422, statistics: { response: 0.0241, variance: 0.0106 } },
    { ip: "9.9.9.9", name: "dns.quad9.net", port: 53, count: 5888, statistics: { response: 0.0318, variance: 0.0154 } },
  ],
  forwarded_queries: 24310,
  total_queries: 48213,
};

/**
 * The live query log. Deterministic, and every status string below is a real
 * FTL status — lib/demo-data.pihole.test.ts asserts that against the classifier
 * so a typo cannot make the demo render everything as "other".
 */
const DEMO_PIHOLE_QUERIES = (() => {
  const rows: {
    domain: string;
    status: string;
    type: string;
    client: { ip: string; name: string | null };
    reply: { type: string | null; time: number };
    upstream: string | null;
    cname: string | null;
    dnssec: string | null;
  }[] = [
    { domain: "ads.example-network.com", status: "GRAVITY", type: "A", client: { ip: "192.168.1.42", name: "phone.lan" }, reply: { type: "NULL", time: 0.1 }, upstream: null, cname: null, dnssec: "UNKNOWN" },
    { domain: "api.example-service.io", status: "FORWARDED", type: "A", client: { ip: "192.168.1.11", name: "desktop.lan" }, reply: { type: "IP", time: 21.4 }, upstream: "1.1.1.1#53", cname: null, dnssec: "SECURE" },
    { domain: "cdn.example-static.net", status: "CACHE", type: "AAAA", client: { ip: "192.168.1.24", name: "living-room-tv.lan" }, reply: { type: "IP", time: 0.3 }, upstream: null, cname: null, dnssec: "UNKNOWN" },
    { domain: "telemetry.example-app.net", status: "REGEX", type: "A", client: { ip: "192.168.1.63", name: null }, reply: { type: "NXDOMAIN", time: 0.2 }, upstream: null, cname: null, dnssec: "UNKNOWN" },
    { domain: "example-video.com", status: "FORWARDED", type: "HTTPS", client: { ip: "192.168.1.24", name: "living-room-tv.lan" }, reply: { type: "RRNAME", time: 33.8 }, upstream: "1.1.1.1#53", cname: null, dnssec: "SECURE" },
    { domain: "metrics.example-cdn.io", status: "GRAVITY_CNAME", type: "A", client: { ip: "192.168.1.90", name: "tablet.lan" }, reply: { type: "NULL", time: 0.4 }, upstream: null, cname: "collect.example-sdk.io", dnssec: "UNKNOWN" },
    { domain: "nas.lan", status: "CACHE", type: "A", client: { ip: "192.168.1.11", name: "desktop.lan" }, reply: { type: "IP", time: 0.1 }, upstream: null, cname: null, dnssec: "UNKNOWN" },
    { domain: "updates.example-os.com", status: "FORWARDED", type: "A", client: { ip: "192.168.1.11", name: "desktop.lan" }, reply: { type: "IP", time: 48.2 }, upstream: "9.9.9.9#53", cname: null, dnssec: "INSECURE" },
    { domain: "track.example-analytics.com", status: "DENYLIST", type: "A", client: { ip: "192.168.1.42", name: "phone.lan" }, reply: { type: "NULL", time: 0.2 }, upstream: null, cname: null, dnssec: "UNKNOWN" },
    { domain: "time.example-ntp.org", status: "CACHE_STALE", type: "A", client: { ip: "192.168.1.7", name: "nas.lan" }, reply: { type: "IP", time: 0.5 }, upstream: null, cname: null, dnssec: "UNKNOWN" },
    { domain: "sync.example-cloud.io", status: "FORWARDED", type: "AAAA", client: { ip: "192.168.1.7", name: "nas.lan" }, reply: { type: "IP", time: 27.1 }, upstream: "1.1.1.1#53", cname: null, dnssec: "SECURE" },
    { domain: "beacon.example-media.net", status: "GRAVITY", type: "A", client: { ip: "192.168.1.24", name: "living-room-tv.lan" }, reply: { type: "NULL", time: 0.1 }, upstream: null, cname: null, dnssec: "UNKNOWN" },
  ];
  // 120 rows: enough that the log paginates (page size 100) and the second page
  // is short, which is what exercises getNextPageParam's stop conditions.
  const TOTAL = 120;
  const newestId = 175881;
  const newestTimeS = 1756300000;
  return Array.from({ length: TOTAL }, (_, i) => {
    const row = rows[i % rows.length]!;
    return {
      id: newestId - i,
      time: newestTimeS - i * 7,
      type: row.type,
      domain: row.domain,
      cname: row.cname,
      status: row.status,
      client: row.client,
      dnssec: row.dnssec,
      reply: row.reply,
      list_id: null,
      upstream: row.upstream,
      ede: { code: 0, text: null },
    };
  });
})();

const DEMO_PIHOLE_CNAME_RECORDS = {
  config: {
    dns: {
      cnameRecords: [
        "nas.lan,server.lan",
        "*.dev.lan,workstation.lan",
        "hourly.example-internal.com,example-internal.com,3600",
      ],
    },
  },
};

const DEMO_PIHOLE_GRAVITY_LOG = [
  "  [i] Neutrino emissions detected...",
  "  [✓] Pulling blocklist source list into range",
  "  [i] Target: https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts",
  "  [✓] Status: Retrieval successful",
  "  [i] Imported 172502 domains",
  "  [i] Target: https://v.firebog.net/hosts/AdguardDNS.txt",
  "  [✓] Status: No changes detected",
  "  [i] Imported 47225 domains",
  "  [✓] Creating new gravity databases",
  "  [✓] Swapping databases",
  "  [i] Number of gravity domains: 219,727 (215,440 unique domains)",
  "  [✓] Cleaning up stray matter",
  "  [✓] Pi-hole blocking is enabled",
].join("\n");

const DEMO_PIHOLE_PADD = {
  blocking: "enabled",
  gravity_size: 219727,
  active_clients: 23,
  recent_blocked: "ads.example-network.com",
  top_domain: "example-video.com",
  top_blocked: "ads.example-network.com",
  top_client: "living-room-tv.lan",
  queries: { total: 48213, blocked: 9764, percent_blocked: 20.3, frequency: 0.56 },
  node_name: "pihole",
};

const DEMO_PIHOLE_VERSION = {
  version: {
    core: { local: { branch: "master", version: "v6.1.4", hash: "955e36a9" } },
    web: { local: { branch: "master", version: "v6.2.1", hash: "1b2c3d4e" } },
    ftl: { local: { branch: "master", version: "v6.1.3", hash: "aa11bb22" } },
  },
};

const DEMO_MAINTAINERR_HEALTH = {
  status: "ok",
  uptimeSeconds: 486_000,
  database: "ok",
  timestamp: "2026-09-02T12:00:00.000Z",
};

const DEMO_MAINTAINERR_VERSION = {
  status: 1,
  version: "2.19.0",
  commitTag: "a1b2c3d",
  updateAvailable: false,
};

const DEMO_MAINTAINERR_COLLECTIONS = [
  {
    id: 1,
    title: "Watched movies (90 days)",
    description: "",
    libraryId: "1",
    type: "movie",
    isActive: true,
    deleteAfterDays: 90,
    arrAction: 0,
    addDate: "2026-06-01T00:00:00.000Z",
    handledMediaAmount: 34,
    mediaCount: 12,
    media: [],
  },
  {
    id: 2,
    title: "Watched TV seasons",
    description: "",
    libraryId: "2",
    type: "season",
    isActive: true,
    deleteAfterDays: 30,
    arrAction: 0,
    addDate: "2026-06-15T00:00:00.000Z",
    handledMediaAmount: 8,
    mediaCount: 5,
    media: [],
  },
  {
    id: 3,
    title: "Curated 4K keepers",
    description: "",
    libraryId: "1",
    type: "movie",
    isActive: false,
    deleteAfterDays: null,
    arrAction: 0,
    addDate: "2026-05-01T00:00:00.000Z",
    handledMediaAmount: 0,
    mediaCount: 3,
    media: [],
  },
];

// Members shown on a collection's page. Titles are public-domain works so the
// screen can be screenshotted; every movie collection shows the same handful,
// and the season collection its own seasons (rows prefixed with the show).
const DEMO_MAINTAINERR_MEDIA = [
  { title: "Night of the Living Dead", year: 1968, sizeBytes: 4_831_838_208 },
  { title: "His Girl Friday", year: 1940, sizeBytes: 3_221_225_472 },
  { title: "Charade", year: 1963, sizeBytes: 6_442_450_944 },
].map((m, i) => ({
  id: 900 + i,
  collectionId: 1,
  mediaServerId: String(5000 + i),
  addDate: `2026-0${7 + i}-10T00:00:00.000Z`,
  image_path: undefined,
  sizeBytes: m.sizeBytes,
  isManual: false,
  mediaData: { title: m.title, year: m.year, type: "movie" },
}));

const DEMO_MAINTAINERR_SEASONS = [
  { show: "One Step Beyond", season: 1, year: 1959, sizeBytes: 9_663_676_416, added: "2026-10-15" },
  { show: "One Step Beyond", season: 2, year: 1959, sizeBytes: 10_200_547_328, added: "2026-10-22" },
  { show: "The Beverly Hillbillies", season: 1, year: 1962, sizeBytes: 12_884_901_888, added: "2026-11-01" },
].map((m, i) => ({
  id: 950 + i,
  collectionId: 2,
  mediaServerId: String(6000 + i),
  addDate: `${m.added}T00:00:00.000Z`,
  image_path: undefined,
  sizeBytes: m.sizeBytes,
  isManual: false,
  mediaData: {
    title: `Season ${m.season}`,
    year: m.year,
    type: "season",
    parentTitle: m.show,
    index: m.season,
  },
}));

// --- AdGuard Home ------------------------------------------------------------
// Domains are the same recognisable-but-generic tracker names Pi-hole's demo
// data uses, for the same reason: this screen is one people screenshot.

const DEMO_ADGUARD_STATUS = {
  dns_addresses: ["192.168.1.5"],
  dns_port: 53,
  http_port: 3000,
  protection_enabled: true,
  protection_disabled_duration: 0,
  dhcp_available: false,
  running: true,
  version: "v0.107.55",
  language: "en",
  start_time: 1756300000000,
};

/**
 * 24 hourly buckets, shaped like a real day: quiet overnight, a morning ramp,
 * an evening peak. Generated rather than written out so the chart has
 * something honest to draw, and fully deterministic — no Math.random, so demo
 * screenshots are reproducible. Mirrors lib/demo-data.ts's DEMO_PIHOLE_HISTORY
 * generator, just on AGH's flat parallel-arrays shape instead of Pi-hole's
 * bucket objects.
 */
const DEMO_ADGUARD_HOURLY = (() => {
  const HOURS = 24;
  const dns: number[] = [];
  const blocked: number[] = [];
  const safebrowsing: number[] = [];
  const parental: number[] = [];
  for (let hour = 0; hour < HOURS; hour++) {
    const shape =
      0.18 +
      0.55 * Math.exp(-(((hour - 9) / 3.2) ** 2)) +
      0.85 * Math.exp(-(((hour - 21) / 2.6) ** 2));
    const wobble = 1 + 0.12 * Math.sin(hour * 1.7);
    const total = Math.round(2500 * shape * wobble);
    dns.push(total);
    blocked.push(Math.round(total * (0.17 + 0.06 * Math.sin(hour / 9))));
    safebrowsing.push(Math.round(total * 0.003));
    parental.push(Math.round(total * 0.01));
  }
  return { dns, blocked, safebrowsing, parental };
})();

const DEMO_ADGUARD_STATS = {
  time_units: "hours" as const,
  num_dns_queries: DEMO_ADGUARD_HOURLY.dns.reduce((a, b) => a + b, 0),
  num_blocked_filtering: DEMO_ADGUARD_HOURLY.blocked.reduce((a, b) => a + b, 0),
  num_replaced_safebrowsing: DEMO_ADGUARD_HOURLY.safebrowsing.reduce((a, b) => a + b, 0),
  num_replaced_safesearch: 412,
  num_replaced_parental: DEMO_ADGUARD_HOURLY.parental.reduce((a, b) => a + b, 0),
  avg_processing_time: 0.0184,
  top_queried_domains: [
    { "example-video.com": 3921 },
    { "cdn.example-static.net": 2874 },
    { "api.example-service.io": 2103 },
    { "updates.example-os.com": 1655 },
    { "mail.example-host.net": 1288 },
  ],
  top_clients: [
    { "192.168.1.24": 11204 },
    { "192.168.1.11": 9873 },
    { "192.168.1.42": 7311 },
    { "192.168.1.7": 5622 },
    { "192.168.1.90": 3044 },
  ],
  top_blocked_domains: [
    { "ads.example-network.com": 1842 },
    { "telemetry.example-app.net": 1317 },
    { "metrics.example-cdn.io": 964 },
    { "track.example-analytics.com": 758 },
    { "beacon.example-media.net": 611 },
  ],
  top_upstreams_responses: [
    { "1.1.1.1:53": 18422 },
    { "9.9.9.9:53": 5888 },
  ],
  top_upstreams_avg_time: [
    { "1.1.1.1:53": 0.0241 },
    { "9.9.9.9:53": 0.0318 },
  ],
  dns_queries: DEMO_ADGUARD_HOURLY.dns,
  blocked_filtering: DEMO_ADGUARD_HOURLY.blocked,
  replaced_safebrowsing: DEMO_ADGUARD_HOURLY.safebrowsing,
  replaced_parental: DEMO_ADGUARD_HOURLY.parental,
};

/** Every `reason` below is a real AGH FilteringReason value, verified against
 * internal/filtering/reason.go — lib/demo-data.adguard.test.ts asserts that
 * against the classifier so a typo cannot make the demo render everything as
 * "other". */
const DEMO_ADGUARD_QUERY_ROWS: {
  domain: string;
  reason: string;
  type: string;
  client: string;
  cached: boolean;
  upstream: string | null;
}[] = [
  { domain: "ads.example-network.com", reason: "FilteredBlackList", type: "A", client: "192.168.1.42", cached: false, upstream: "1.1.1.1:53" },
  { domain: "api.example-service.io", reason: "NotFilteredNotFound", type: "A", client: "192.168.1.11", cached: false, upstream: "1.1.1.1:53" },
  { domain: "cdn.example-static.net", reason: "NotFilteredNotFound", type: "AAAA", client: "192.168.1.24", cached: true, upstream: null },
  { domain: "telemetry.example-app.net", reason: "FilteredBlackList", type: "A", client: "192.168.1.63", cached: false, upstream: "9.9.9.9:53" },
  { domain: "nas.lan", reason: "RewriteEtcHosts", type: "A", client: "192.168.1.11", cached: false, upstream: null },
  { domain: "example-video.com", reason: "NotFilteredNotFound", type: "HTTPS", client: "192.168.1.24", cached: false, upstream: "1.1.1.1:53" },
  { domain: "metrics.example-cdn.io", reason: "FilteredBlockedService", type: "A", client: "192.168.1.90", cached: false, upstream: null },
  { domain: "malware.example-bad.net", reason: "FilteredSafeBrowsing", type: "A", client: "192.168.1.7", cached: false, upstream: null },
  { domain: "track.example-analytics.com", reason: "FilteredBlackList", type: "A", client: "192.168.1.42", cached: false, upstream: null },
  { domain: "sync.example-cloud.io", reason: "NotFilteredNotFound", type: "AAAA", client: "192.168.1.7", cached: false, upstream: "1.1.1.1:53" },
  { domain: "internal.dev.lan", reason: "RewriteRule", type: "A", client: "192.168.1.24", cached: false, upstream: null },
  { domain: "beacon.example-media.net", reason: "FilteredBlackList", type: "A", client: "192.168.1.24", cached: false, upstream: null },
];

/**
 * 120 rows (page size 100), newest first, so the log paginates and the second
 * page is short — the same shape lib/demo-data.pihole.test.ts's Pi-hole
 * fixture exercises for getNextPageParam's stop conditions.
 */
const DEMO_ADGUARD_QUERYLOG = (() => {
  const TOTAL = 120;
  const newestMs = 1756300000000;
  return Array.from({ length: TOTAL }, (_, i) => {
    const row = DEMO_ADGUARD_QUERY_ROWS[i % DEMO_ADGUARD_QUERY_ROWS.length]!;
    const timeMs = newestMs - i * 7000;
    return {
      answer: row.cached || row.reason.startsWith("Filtered") ? [] : [{ ttl: 300, type: row.type, value: "203.0.113.10" }],
      cached: row.cached,
      upstream: row.upstream,
      answer_dnssec: false,
      client: row.client,
      client_id: row.client,
      client_info: { name: "", disallowed: false, disallowed_rule: "" },
      client_proto: "" as const,
      elapsedMs: (0.1 + (i % 7) * 4.3).toFixed(2),
      question: { name: row.domain, type: row.type, class: "IN" },
      reason: row.reason,
      status: "NOERROR",
      time: new Date(timeMs).toISOString(),
    };
  });
})();

const DEMO_ADGUARD_FILTER_STATUS = {
  enabled: true,
  interval: 24,
  filters: [
    {
      enabled: true,
      id: 1,
      name: "AdGuard DNS filter",
      url: "https://adguardteam.github.io/AdGuardSDNSFilter/Filters/filter.txt",
      rules_count: 172502,
      last_updated: "2026-08-27T04:00:00+00:00",
    },
    {
      enabled: true,
      id: 2,
      name: "AdAway Default Blocklist",
      url: "https://adaway.org/hosts.txt",
      rules_count: 47225,
      last_updated: "2026-08-27T04:00:00+00:00",
    },
  ],
  whitelist_filters: [],
  user_rules: ["@@||example-video.com^"],
};

const DEMO_ADGUARD_REWRITES = [
  { domain: "nas.lan", answer: "192.168.1.7", enabled: true },
  { domain: "*.dev.lan", answer: "192.168.1.11", enabled: true },
  { domain: "internal.dev.lan", answer: "workstation.dev.lan", enabled: true },
];

export function getDemoResponse(
  serviceId: ServiceId,
  path: string,
  params?: Record<string, string | number | boolean>,
  body?: string,
  method?: string,
): unknown {
  const basePath = path.split("?")[0]!;
  const normalized = basePath.replace(/\/\d+(\.\d+)*$/, "/:id");

  // Demo fixtures are static, so every mutation is a no-op — but a DELETE must
  // not fall through to the read route for the same path. `DELETE /queue/103`
  // would match `startsWith("/queue")` and hand the caller the whole queue back
  // as its "void" result. Return nothing instead, so a demo delete resolves the
  // way the real one does. POST/PUT are deliberately excluded: NZBGet,
  // Transmission, Deluge and rtorrent dispatch their reads off a POST body.
  if (method === "DELETE") return undefined;

  // Creating an *arr tag (#485) answers with the one new tag, not the list the
  // read route below returns.
  if (
    method === "POST" &&
    normalized === "/tag" &&
    (serviceId === "radarr" || serviceId === "sonarr" || serviceId === "lidarr")
  ) {
    return demoCreatedTag(body);
  }

  switch (serviceId) {
    case "radarr": {
      // Health "Test all" (#268): the real endpoint answers with a per-provider
      // result list; empty = tests ran, nothing to report.
      if (normalized === "/indexer/testall" || normalized === "/downloadclient/testall") return [];
      if (normalized === "/movie") return DEMO_RADARR_MOVIES;
      if (normalized === "/movie/:id") return DEMO_RADARR_MOVIES[0];
      if (normalized.startsWith("/queue")) return DEMO_RADARR_QUEUE;
      if (normalized.startsWith("/manualimport")) return DEMO_RADARR_MANUAL_IMPORT;
      if (normalized.startsWith("/wanted/missing")) return DEMO_RADARR_WANTED;
      // Per-movie history is a plain array, not a page.
      if (normalized === "/history/movie") {
        const movieId = Number(params?.movieId);
        return DEMO_RADARR_HISTORY.records.filter((r) => r.movieId === movieId);
      }
      if (normalized === "/history") return DEMO_RADARR_HISTORY;
      if (normalized.startsWith("/calendar")) return DEMO_RADARR_CALENDAR;
      if (normalized.startsWith("/qualitydefinition")) return DEMO_ARR_QUALITY_DEFINITIONS;
      if (normalized.startsWith("/qualityprofile")) return [{ id: 1, name: "HD-1080p" }, { id: 2, name: "Ultra-HD" }];
      if (normalized.startsWith("/rootfolder")) return [{ id: 1, path: "/movies", freeSpace: 2199023255552 }];
      if (normalized.startsWith("/filesystem")) return demoArrFilesystem(params?.path, "/movies");
      if (normalized.startsWith("/diskspace")) return DEMO_ARR_DISKSPACE;
      if (normalized.startsWith("/tag")) return DEMO_RADARR_TAGS;
      if (normalized.startsWith("/customfilter")) return [];
      if (normalized.startsWith("/system/status")) return DEMO_SYSTEM_STATUS;
      if (normalized.startsWith("/health")) return DEMO_RADARR_HEALTH;
      if (normalized.startsWith("/movie/lookup")) return [];
      return undefined;
    }
    case "sonarr": {
      // Health "Test all" (#268), as in the radarr case above.
      if (normalized === "/indexer/testall" || normalized === "/downloadclient/testall") return [];
      if (normalized === "/series") return DEMO_SONARR_SERIES;
      if (normalized === "/series/:id") {
        const seriesId = Number(basePath.split("/").pop());
        return demoSeries(seriesId) ?? DEMO_SONARR_SERIES[0];
      }
      if (normalized.startsWith("/calendar")) return DEMO_SONARR_CALENDAR;
      if (normalized.startsWith("/queue")) return DEMO_SONARR_QUEUE;
      // Per-episode history filters the same paged endpoint by episodeId.
      if (normalized === "/history") {
        if (params?.episodeId === undefined) return DEMO_SONARR_HISTORY;
        const episodeId = Number(params.episodeId);
        return arrHistoryPage(DEMO_SONARR_HISTORY.records.filter((r) => r.episodeId === episodeId));
      }
      if (normalized.startsWith("/manualimport")) return DEMO_SONARR_MANUAL_IMPORT;
      if (normalized.startsWith("/qualitydefinition")) return DEMO_ARR_QUALITY_DEFINITIONS;
      if (normalized.startsWith("/qualityprofile")) return [{ id: 1, name: "Any" }, { id: 2, name: "HD-1080p" }];
      if (normalized.startsWith("/rootfolder")) return [{ id: 1, path: "/tv", freeSpace: 2199023255552 }];
      if (normalized.startsWith("/filesystem")) return demoArrFilesystem(params?.path, "/tv");
      if (normalized.startsWith("/diskspace")) return DEMO_ARR_DISKSPACE;
      if (normalized.startsWith("/tag")) return DEMO_SONARR_TAGS;
      if (normalized.startsWith("/customfilter")) return [];
      if (normalized.startsWith("/system/status")) return DEMO_SYSTEM_STATUS;
      if (normalized.startsWith("/health")) return DEMO_SONARR_HEALTH;
      if (normalized.startsWith("/series/lookup")) return [];
      if (normalized === "/episode") {
        const seriesId = Number(params?.seriesId);
        return DEMO_SONARR_EPISODES.filter((e) => e.seriesId === seriesId);
      }
      if (normalized === "/episode/:id") {
        const episodeId = Number(basePath.split("/").pop());
        return (
          DEMO_SONARR_EPISODES.find((e) => e.id === episodeId) ??
          DEMO_SONARR_CALENDAR.find((e) => e.id === episodeId)
        );
      }
      if (normalized === "/episodefile") {
        return DEMO_SONARR_EPISODES.filter((episode) =>
          episode.seriesId === Number(params?.seriesId) && episode.hasFile,
        ).map((episode) => ({
          id: episode.episodeFileId,
          seriesId: episode.seriesId,
          seasonNumber: episode.seasonNumber,
          relativePath: `${episode.title}.mkv`,
          size: 2.3 * 1024 ** 3,
          quality: { quality: { name: "WEBDL-1080p" } },
        }));
      }
      if (normalized.startsWith("/episode")) return [];
      return undefined;
    }
    case "lidarr": {
      // Health "Test all" (#268), as in the radarr case above.
      if (normalized === "/indexer/testall" || normalized === "/downloadclient/testall") return [];
      if (normalized === "/artist") return DEMO_LIDARR_ARTISTS;
      if (normalized === "/artist/lookup") return [];
      if (normalized === "/artist/:id") {
        const artistId = Number(basePath.split("/").pop());
        return DEMO_LIDARR_ARTISTS.find((a) => a.id === artistId) ?? DEMO_LIDARR_ARTISTS[0];
      }
      if (normalized === "/album/:id") {
        const albumId = Number(basePath.split("/").pop());
        return DEMO_LIDARR_ALBUMS.find((a) => a.id === albumId) ?? DEMO_LIDARR_ALBUMS[0];
      }
      if (normalized === "/album") {
        const artistId = params?.artistId != null ? Number(params.artistId) : null;
        return artistId == null
          ? DEMO_LIDARR_ALBUMS
          : DEMO_LIDARR_ALBUMS.filter((a) => a.artistId === artistId);
      }
      if (normalized.startsWith("/track")) {
        const albumId = params?.albumId != null ? Number(params.albumId) : null;
        return albumId == null
          ? DEMO_LIDARR_TRACKS
          : DEMO_LIDARR_TRACKS.filter((t) => t.albumId === albumId);
      }
      if (normalized.startsWith("/queue")) return DEMO_LIDARR_QUEUE;
      if (normalized.startsWith("/wanted/missing")) return DEMO_LIDARR_WANTED;
      if (normalized.startsWith("/qualityprofile")) return [{ id: 1, name: "Lossless" }, { id: 2, name: "Standard" }];
      if (normalized.startsWith("/metadataprofile")) return [{ id: 1, name: "Standard" }];
      if (normalized.startsWith("/rootfolder")) return [{ id: 1, path: "/music", freeSpace: 2199023255552 }];
      if (normalized.startsWith("/diskspace")) return DEMO_ARR_DISKSPACE;
      if (normalized.startsWith("/tag")) return DEMO_LIDARR_TAGS;
      if (normalized.startsWith("/system/status")) return DEMO_SYSTEM_STATUS;
      // Lidarr intentionally healthy — exercises the no-badge path.
      if (normalized.startsWith("/health")) return [];
      return undefined;
    }
    case "bindery": {
      if (normalized === "/system/status") return DEMO_BINDERY_STATUS;
      if (normalized === "/health") return { status: "ok", version: "1.32.2" };
      if (normalized === "/author") return binderyPage(DEMO_BINDERY_AUTHORS);
      if (normalized === "/author/:id") {
        const authorId = Number(basePath.split("/").pop());
        const author =
          DEMO_BINDERY_AUTHORS.find((a) => a.id === authorId) ?? DEMO_BINDERY_AUTHORS[0]!;
        // Detail responses embed books[] and, unlike the list, omit statistics
        // entirely — the app derives its counts from the books.
        const { statistics: _statistics, ...rest } = author;
        return {
          ...rest,
          books: DEMO_BINDERY_BOOKS.filter((b) => b.authorId === author.id),
        };
      }
      if (normalized === "/book/:id") {
        const bookId = Number(basePath.split("/").pop());
        const book = DEMO_BINDERY_BOOKS.find((b) => b.id === bookId) ?? DEMO_BINDERY_BOOKS[0]!;
        const author = DEMO_BINDERY_AUTHORS.find((a) => a.id === book.authorId);
        return {
          ...book,
          author,
          // bookFiles and identifiers are attached to single-book reads only.
          bookFiles:
            book.status === "imported"
              ? [
                  {
                    id: book.id * 10,
                    bookId: book.id,
                    format: book.mediaType === "audiobook" ? "audiobook" : "ebook",
                    path: `/books/${book.title}.epub`,
                    sizeBytes: 3_145_728,
                  },
                ]
              : [],
          identifiers: [{ provider: "openlibrary", identifier: book.foreignBookId }],
        };
      }
      if (normalized === "/book") {
        const authorId = params?.authorId != null ? Number(params.authorId) : null;
        const status = params?.status != null ? String(params.status) : null;
        let books = DEMO_BINDERY_BOOKS;
        if (authorId != null) books = books.filter((b) => b.authorId === authorId);
        if (status != null) books = books.filter((b) => b.status === status);
        return binderyPage(books);
      }
      if (normalized.startsWith("/queue")) return DEMO_BINDERY_QUEUE;
      // Bare arrays, matching the real routes.
      if (normalized.startsWith("/wanted/missing")) {
        return DEMO_BINDERY_BOOKS.filter((b) => b.status === "wanted");
      }
      if (normalized.startsWith("/rootfolder")) {
        return [{ id: 1, path: "/books", freeSpace: 2199023255552 }];
      }
      if (normalized.startsWith("/metadataprofile")) return [{ id: 1, name: "Standard" }];
      if (normalized.startsWith("/search/author")) return [];
      return undefined;
    }
    case "overseerr": {
      if (normalized.startsWith("/auth/me")) return DEMO_SEERR_ME;
      if (normalized.startsWith("/auth/logout")) return { status: "ok" };
      // Every login route answers with the user (Seerr returns user.filter()).
      if (normalized.startsWith("/auth/")) return DEMO_SEERR_ME;
      if (normalized.startsWith("/settings/public")) return DEMO_SEERR_PUBLIC_SETTINGS;
      if (normalized.startsWith("/request/count")) return DEMO_OVERSEERR_REQUEST_COUNT;
      if (normalized.startsWith("/request")) return DEMO_OVERSEERR_REQUESTS;
      if (normalized.startsWith("/search")) return DEMO_OVERSEERR_SEARCH;
      if (normalized.startsWith("/discover")) return DEMO_OVERSEERR_SEARCH;
      {
        // basePath, not `normalized`: the router rewrites a trailing numeric
        // segment to "/:id", which is exactly the id these two need.
        const movieId = seerrTmdbIdFromPath(basePath, "/movie/");
        if (movieId !== null) {
          const movie = DEMO_RADARR_MOVIES.find((m) => m.tmdbId === movieId);
          return {
            id: movieId || 779782,
            title: movie?.title ?? "Deadpool & Wolverine",
            posterPath: "",
            releaseDate: `${movie?.year ?? 2024}-07-26`,
            ...demoSeerrFilmDetails(movieId),
            ...demoSeerrMediaInfo("movie", movieId),
          };
        }
        const tvId = seerrTmdbIdFromPath(basePath, "/tv/");
        if (tvId !== null) {
          const series = DEMO_SONARR_SERIES.find((x) => x.tmdbId === tvId);
          return {
            id: tvId || 106379,
            name: series?.title ?? "Fallout",
            posterPath: "",
            firstAirDate: `${series?.year ?? 2024}-04-11`,
            ...demoSeerrSeriesDetails(tvId),
            ...demoSeerrMediaInfo("tv", tvId),
          };
        }
      }
      if (normalized.startsWith("/status")) return { version: "2.2.0", commitTag: "HEAD" };
      if (normalized.startsWith("/user")) return DEMO_OVERSEERR_USERS;
      return undefined;
    }
    case "prowlarr": {
      // Health "Test all" (#268), as in the radarr case above; Prowlarr also
      // tests its synced applications. Its demo health flags a failing indexer,
      // so that run answers with a real per-provider report.
      if (normalized === "/indexer/testall") return DEMO_PROWLARR_TESTALL;
      if (
        normalized === "/downloadclient/testall" ||
        normalized === "/applications/testall"
      )
        return [];
      if (normalized === "/indexer") return DEMO_PROWLARR_INDEXERS;
      if (normalized.startsWith("/indexerstatus")) return DEMO_PROWLARR_INDEXER_STATUSES;
      if (normalized.startsWith("/indexerstats")) return DEMO_PROWLARR_STATS;
      if (normalized.startsWith("/search")) return DEMO_PROWLARR_SEARCH_RESULTS;
      if (normalized.startsWith("/system/status")) return DEMO_SYSTEM_STATUS;
      if (normalized.startsWith("/health")) return DEMO_PROWLARR_HEALTH;
      return undefined;
    }
    case "jackett": {
      // The Torznab meta endpoint answers with XML; the JSON results endpoint
      // handles live search, the per-indexer search and the per-indexer test.
      if (normalized.startsWith("/indexers/all/results/torznab"))
        return DEMO_JACKETT_INDEXERS_XML;
      const match = normalized.match(/^\/indexers\/([^/]+)\/results$/);
      if (!match) return undefined;
      const indexerId = decodeURIComponent(match[1]!);
      if (indexerId === "all") return DEMO_JACKETT_RESULTS;
      // Tracker-scoped: same payload narrowed to that tracker, so a demo test
      // of an unknown id lands on the real "no results" failure path.
      return {
        Results: DEMO_JACKETT_RESULTS.Results.filter(
          (r) => r.TrackerId === indexerId,
        ),
        Indexers: DEMO_JACKETT_RESULTS.Indexers.filter((i) => i.ID === indexerId),
      };
    }
    case "nzbhydra2": {
      // apiBasePath is empty, so these paths carry their own /api prefix. The
      // caps and search calls share the /api path and are told apart by `t`.
      if (normalized === "/api") {
        return params?.t === "caps" ? DEMO_NZBHYDRA2_CAPS : DEMO_NZBHYDRA2_SEARCH;
      }
      if (normalized === "/api/stats/indexers") return DEMO_NZBHYDRA2_INDEXERS;
      if (normalized === "/api/stats") return DEMO_NZBHYDRA2_STATS;
      if (normalized === "/api/history/searches") return DEMO_NZBHYDRA2_SEARCH_HISTORY;
      if (normalized === "/api/history/downloads") return DEMO_NZBHYDRA2_DOWNLOAD_HISTORY;
      return undefined;
    }
    case "bazarr": {
      // Every Bazarr write (search, upload, tools, profile, blacklist) answers
      // 204 with no body; GETs are the only reads.
      if (method && method !== "GET") return undefined;
      if (normalized === "/movies") {
        if (params?.["radarrid[]"] === undefined) {
          const all = DEMO_RADARR_MOVIES.map((m) => demoBazarrMovie(m.id)).filter(Boolean);
          return { data: all, total: all.length };
        }
        const movie = demoBazarrMovie(Number(params?.["radarrid[]"]));
        return { data: movie ? [movie] : [], total: movie ? 1 : 0 };
      }
      if (normalized === "/episodes") {
        return { data: demoBazarrEpisodes(Number(params?.["seriesid[]"])) };
      }
      if (normalized === "/series") {
        if (params?.["seriesid[]"] === undefined) {
          const all = DEMO_SONARR_SERIES.map((x) => demoBazarrSeriesItem(x.id)).filter(Boolean);
          return { data: all, total: all.length };
        }
        const item = demoBazarrSeriesItem(Number(params?.["seriesid[]"]));
        return { data: item ? [item] : [], total: item ? 1 : 0 };
      }
      if (normalized === "/providers/movies" || normalized === "/providers/episodes") {
        return { data: DEMO_BAZARR_MANUAL_RESULTS };
      }
      if (normalized === "/system/jobs") return { data: [] };
      if (normalized === "/system/languages/profiles") return DEMO_BAZARR_PROFILES;
      if (normalized === "/system/languages") {
        return ["en", "de", "fr"].map((c) => ({ ...demoLang(c), enabled: true }));
      }
      if (normalized === "/system/status") return { data: { bazarr_version: "1.6.2" } };
      if (normalized.startsWith("/movies/wanted")) return demoBazarrWantedMovies();
      if (normalized.startsWith("/episodes/wanted")) return demoBazarrWantedEpisodes();
      if (normalized.startsWith("/movies/history")) return DEMO_BAZARR_MOVIE_HISTORY;
      if (normalized.startsWith("/episodes/history")) return DEMO_BAZARR_EPISODE_HISTORY;
      if (normalized === "/system/settings") return DEMO_BAZARR_SETTINGS;
      return undefined;
    }
    case "glances": {
      if (normalized === "/cpu") return DEMO_GLANCES_CPU;
      if (normalized === "/mem") return DEMO_GLANCES_MEM;
      if (normalized === "/fs") return DEMO_GLANCES_FS;
      if (normalized === "/percpu") return DEMO_GLANCES_PERCPU;
      if (normalized === "/load") return DEMO_GLANCES_LOAD;
      if (normalized === "/diskio") return DEMO_GLANCES_DISKIO;
      if (normalized === "/network") return DEMO_GLANCES_NET;
      if (normalized === "/gpu") return DEMO_GLANCES_GPU;
      if (normalized === "/sensors") return DEMO_GLANCES_SENSORS;
      if (normalized === "/containers") return DEMO_GLANCES_CONTAINERS;
      return undefined;
    }
    case "tdarr": {
      if (normalized === "/status") return DEMO_TDARR_STATUS;
      if (normalized === "/get-nodes") return DEMO_TDARR_NODES;
      if (normalized === "/get-res-stats") return DEMO_TDARR_RES_STATS;
      if (normalized === "/search-db") return DEMO_TDARR_FILES;
      if (normalized === "/client/status-tables") {
        const opts = (() => {
          try {
            return body ? (JSON.parse(body) as { data?: { opts?: { table?: string; setAll?: boolean } } }).data?.opts ?? {} : {};
          } catch {
            return {};
          }
        })() as { table?: string; setAll?: boolean };
        // "<Action> all" — demo data is static, so just acknowledge it.
        if (opts.setAll) return {};
        const table = opts.table ?? "";
        // table1 = transcode queue, table2 = success/not required (see lib/tdarr-tables.ts)
        const rows = DEMO_TDARR_FILES.filter((f) =>
          table === "table1" ? f.TranscodeDecisionMaker === "Queued"
          : table === "table2" ? f.TranscodeDecisionMaker === "Not required"
          : table === "table5" ? f.HealthCheck === "Success"
          : false,
        );
        return { array: rows, totalCount: rows.length };
      }
      if (normalized === "/cruddb") {
        // Dispatch off the collection named in the POSTed body — cruddb is one
        // endpoint for several JSON "tables" (see services/tdarr-api.ts).
        const { collection, mode } = (() => {
          try {
            const d = body
              ? (JSON.parse(body) as { data?: { collection?: string; mode?: string } }).data
              : undefined;
            return { collection: d?.collection ?? "", mode: d?.mode ?? "" };
          } catch {
            return { collection: "", mode: "" };
          }
        })();
        if (collection === "SettingsGlobalJSONDB") {
          return mode === "update" ? {} : DEMO_TDARR_GLOBAL_SETTINGS;
        }
        if (collection === "StatisticsJSONDB") return DEMO_TDARR_STATISTICS;
        if (collection === "LibrarySettingsJSONDB") return DEMO_TDARR_LIBRARIES;
        return undefined;
      }
      // update-node/cancel-worker-item/kill-worker: fire-and-forget mutations
      // with no documented response body — accept silently in demo mode.
      if (
        normalized === "/update-node" ||
        normalized === "/cancel-worker-item" ||
        normalized === "/kill-worker" ||
        normalized === "/bulk-update-files"
      ) {
        return {};
      }
      return undefined;
    }
    case "qbittorrent": {
      if (normalized === "/transfer/info") return DEMO_QB_TRANSFER_INFO;
      if (normalized.startsWith("/sync/maindata")) return DEMO_QB_MAINDATA;
      if (normalized.startsWith("/torrents/categories")) return DEMO_QB_CATEGORIES;
      if (normalized.startsWith("/torrents/info")) {
        // Honor the `category` query param so the demo category filter works:
        // omitted → all, "" → uncategorized, name → that category.
        const cat = new URLSearchParams(path.split("?")[1] ?? "").get("category");
        return cat === null
          ? DEMO_QB_TORRENTS
          : DEMO_QB_TORRENTS.filter((t) => t.category === cat);
      }
      if (normalized.startsWith("/torrents/files")) return [];
      if (normalized.startsWith("/torrents/trackers")) return [];
      if (normalized.startsWith("/torrents/reannounce")) return {};
      if (normalized.startsWith("/app/version")) return "5.0.0";
      return undefined;
    }
    case "sabnzbd": {
      // SAB hits a single endpoint at /api with mode= as a query param, so
      // the routing key lives in params, not the path.
      const mode = String(params?.mode ?? "queue");
      if (mode === "queue" && params?.name === undefined) return demoSabQueue(params);
      if (mode === "queue") return { status: true };
      if (mode === "history") return DEMO_SAB_HISTORY;
      if (mode === "version") return DEMO_SAB_VERSION;
      // Static fixture: report the move without reordering anything. value2
      // is a job's nzo_id or an index, as SAB takes it.
      if (mode === "switch") {
        const slots = DEMO_SAB_QUEUE.queue.slots;
        const byId = slots.findIndex((s) => s.nzo_id === String(params?.value2));
        const position = byId >= 0 ? byId : Number(params?.value2);
        const valid = Number.isInteger(position) && position >= 0 && position < slots.length;
        return { result: { position: valid ? position : -1, priority: 0 } };
      }
      // pause/resume/addurl all return { status: true }
      return { status: true };
    }
    case "nzbget": {
      // NZBGet dispatches off the JSON-RPC method name carried in the request
      // body, not the path. Wrap the result in the JSON-RPC envelope shape so
      // the api layer's `result` unwrap sees what it expects.
      let method = "version";
      if (body) {
        try {
          const parsed = JSON.parse(body) as { method?: string };
          if (typeof parsed.method === "string") method = parsed.method;
        } catch {
          // fall through to version
        }
      }
      const result =
        method === "listgroups"
          ? DEMO_NZBGET_GROUPS
          : method === "history"
            ? DEMO_NZBGET_HISTORY
            : method === "status"
              ? DEMO_NZBGET_STATUS
              : method === "version"
                ? "21.1"
                : true; // pausedownload, resumedownload, editqueue, append all return bool
      return { version: "1.1", result };
    }
    case "tracearr": {
      if (basePath === "/streams") return DEMO_TRACEARR_STREAMS;
      if (basePath === "/history") return DEMO_TRACEARR_HISTORY;
      return undefined;
    }
    case "rtorrent": {
      // rtorrent dispatches off the XML-RPC methodName in the request body and
      // returns canned XML (the api parses it). system.multicall is used for
      // both the global-stats fan-out and the action acks, distinguished by
      // whether the body references the throttle getters.
      const method = body?.match(/<methodName>([^<]+)<\/methodName>/)?.[1] ?? "";
      if (method === "d.multicall2") return DEMO_RTORRENT_MULTICALL_XML;
      if (method === "system.multicall") {
        return body?.includes("throttle.global_down.rate")
          ? DEMO_RTORRENT_STATS_XML
          : DEMO_RTORRENT_OK_XML;
      }
      // load.start / load.raw_start / scalar setters → trivial OK.
      return DEMO_RTORRENT_SCALAR_OK_XML;
    }
    case "transmission": {
      // Transmission dispatches off the JSON-RPC method name in the request
      // body; the api returns getDemoResponse() verbatim as the `arguments`
      // payload (plain objects, not strings — unlike rtorrent's XML).
      let method = "";
      let ids: unknown;
      try {
        const parsed = body ? (JSON.parse(body) as { method?: string; arguments?: { ids?: unknown } }) : undefined;
        method = parsed?.method ?? "";
        ids = parsed?.arguments?.ids;
      } catch {
        return undefined;
      }
      if (method === "torrent-get") {
        // A detail fetch passes ids:[hash]; narrow so the detail screen gets the
        // matching torrent. No ids → the whole library.
        if (Array.isArray(ids) && ids.length > 0) {
          const wanted = new Set(ids.map((h) => String(h).toLowerCase()));
          return {
            torrents: DEMO_TRANSMISSION_TORRENTS.filter((t) =>
              wanted.has(t.hashString.toLowerCase()),
            ),
          };
        }
        return { torrents: DEMO_TRANSMISSION_TORRENTS };
      }
      if (method === "session-stats") return DEMO_TRANSMISSION_STATS;
      if (method === "session-get") return DEMO_TRANSMISSION_SESSION;
      // session-set / torrent-start / torrent-stop / torrent-remove /
      // torrent-add / torrent-set / torrent-reannounce → empty success ack.
      return {};
    }
    case "deluge": {
      // Deluge dispatches off the JSON-RPC method name in the request body and
      // the api returns getDemoResponse() verbatim as the `result`. Note
      // core.get_torrents_status answers with a hash-keyed DICT, while the
      // singular core.get_torrent_status answers with a bare status object.
      let method = "";
      let params: unknown[] = [];
      try {
        const parsed = body
          ? (JSON.parse(body) as { method?: string; params?: unknown[] })
          : undefined;
        method = parsed?.method ?? "";
        params = Array.isArray(parsed?.params) ? parsed.params : [];
      } catch {
        return undefined;
      }
      // The session + daemon handshake always succeeds in demo mode.
      if (method === "auth.login" || method === "web.connected") return true;
      if (method === "web.get_hosts") return [["demo-host", "127.0.0.1", 58846, "localuser"]];
      if (method === "web.connect") return ["core.get_torrents_status"];
      if (method === "core.get_torrents_status") return DEMO_DELUGE_TORRENTS;
      if (method === "core.get_torrent_status") {
        const id = String(params[0] ?? "").toLowerCase();
        return DEMO_DELUGE_TORRENTS[id] ?? null;
      }
      if (method === "core.get_session_status") return DEMO_DELUGE_SESSION_STATUS;
      if (method === "core.get_config_values") return DEMO_DELUGE_CONFIG_VALUES;
      // core.remove_torrents answers with a list of per-id failures — an empty
      // list is the success shape, so a demo delete must not return null here.
      if (method === "core.remove_torrents") return [];
      if (method === "core.add_torrent_magnet" || method === "core.add_torrent_url") {
        return "00000000000000000000000000000000000d0d04";
      }
      // core.pause_torrents / resume_torrents / set_config / force_reannounce /
      // set_torrent_options / label.* all answer null.
      return null;
    }
    case "unraid": {
      // unRAID is GraphQL — dispatch off the operation name in the POSTed
      // body ({query, variables}); unraid-api.ts unwraps the {data} envelope.
      const query = (() => {
        try {
          return body ? (JSON.parse(body) as { query?: string }).query ?? "" : "";
        } catch {
          return "";
        }
      })();
      if (query.includes("UnraidContainers")) {
        return { data: { docker: { containers: DEMO_UNRAID_CONTAINERS } } };
      }
      if (query.includes("UnraidStorage")) {
        return { data: { array: DEMO_UNRAID_ARRAY, disks: DEMO_UNRAID_DISKS } };
      }
      for (const [op, field] of [
        ["StartContainer", "start"],
        ["StopContainer", "stop"],
        ["RestartContainer", "restart"],
      ] as const) {
        if (query.includes(op)) {
          const state = field === "stop" ? "EXITED" : "RUNNING";
          const status = field === "stop" ? "Exited (0) 1 second ago" : "Up 1 second";
          return { data: { docker: { [field]: { id: "c1", state, status } } } };
        }
      }
      return undefined;
    }
    case "autobrr": {
      // Mutations first, so they can't fall through to a read route: the
      // retry POST, the filter-enabled PUT, and the (GET!) IRC restart all
      // resolve as no-ops like the real endpoints do.
      if (normalized.endsWith("/retry")) return undefined;
      if (normalized.endsWith("/enabled")) return undefined;
      if (normalized.startsWith("/irc/network/")) return undefined;
      // /release/stats before the /release list (exact-match discipline).
      if (normalized === "/release/stats") return DEMO_AUTOBRR_STATS;
      if (normalized === "/release") {
        // Respect the server-side filters so the chips and search work in demo.
        const status = params?.push_status;
        const q = typeof params?.q === "string" ? params.q.toLowerCase() : "";
        const data = DEMO_AUTOBRR_RELEASES.filter((r) => {
          if (status && r.action_status[0]?.status !== status) return false;
          if (q && !r.name.toLowerCase().includes(q)) return false;
          return true;
        });
        return { data, next_cursor: 0, count: data.length };
      }
      if (normalized === "/filters") return DEMO_AUTOBRR_FILTERS;
      if (normalized === "/irc") return DEMO_AUTOBRR_IRC;
      return undefined;
    }
    case "cleanuparr": {
      // The trigger POST must not fall through to the jobs list read.
      if (normalized.endsWith("/trigger")) return undefined;
      if (normalized === "/api/jobs") return DEMO_CLEANUPARR_JOBS;
      if (normalized === "/api/v2/stats") return DEMO_CLEANUPARR_STATS;
      if (normalized === "/api/events") {
        // Respect severity + paging so the chips and Load More work in demo.
        const severity = params?.severity;
        const page = params?.page != null ? Number(params.page) : 1;
        const pageSize = params?.pageSize != null ? Number(params.pageSize) : 25;
        const filtered = severity
          ? DEMO_CLEANUPARR_EVENTS.filter((e) => e.severity === severity)
          : DEMO_CLEANUPARR_EVENTS;
        const start = (page - 1) * pageSize;
        return {
          items: filtered.slice(start, start + pageSize),
          page,
          pageSize,
          totalCount: filtered.length,
          totalPages: Math.max(1, Math.ceil(filtered.length / pageSize)),
        };
      }
      return undefined;
    }
    case "maintainerr": {
      if (normalized === "/api/health") return DEMO_MAINTAINERR_HEALTH;
      if (normalized === "/api/app/status") return DEMO_MAINTAINERR_VERSION;
      if (normalized === "/api/collections") return DEMO_MAINTAINERR_COLLECTIONS;
      if (normalized === "/api/collections/media/count") {
        return DEMO_MAINTAINERR_COLLECTIONS.reduce((sum, c) => sum + c.mediaCount, 0);
      }
      // The page number is the trailing segment `normalized` folds to :id, so
      // match the raw path; only page 1 has members.
      const contentPage = /^\/api\/collections\/media\/(\d+)\/content\/(\d+)$/.exec(basePath);
      if (contentPage) {
        const collectionId = Number(contentPage[1]);
        const members = collectionId === 2 ? DEMO_MAINTAINERR_SEASONS : DEMO_MAINTAINERR_MEDIA;
        const items = contentPage[2] === "1"
          ? members.map((m) => ({ ...m, collectionId }))
          : [];
        return { totalSize: members.length, items };
      }
      // Demo exclusions succeed without changing the fixtures.
      if (normalized === "/api/rules/exclusions/bulk" && method === "POST" && body) {
        try {
          const { mediaIds } = JSON.parse(body) as { mediaIds?: string[] };
          return { results: (mediaIds ?? []).map((mediaId) => ({ mediaId, code: 1 })) };
        } catch {
          return { results: [] };
        }
      }
      return undefined;
    }
    case "pihole": {
      // The CNAME add/delete paths carry the record in the URL, so they must be
      // matched BEFORE the bare element read — otherwise a PUT falls through
      // and hands the caller the whole record list back as its void result.
      // (DELETE is already short-circuited above; PUT is not.)
      if (normalized.startsWith("/config/dns/cnameRecords/")) return undefined;
      if (normalized === "/config/dns/cnameRecords") return DEMO_PIHOLE_CNAME_RECORDS;

      if (normalized === "/dns/blocking") {
        // Echo the requested state so the demo toggle visibly flips, exactly as
        // the real endpoint does. Reads fall through to the resting state.
        if (method === "POST" && body) {
          try {
            const parsed = JSON.parse(body) as {
              blocking?: boolean;
              timer?: number | null;
            };
            return {
              blocking: parsed.blocking === false ? "disabled" : "enabled",
              timer: parsed.timer ?? null,
            };
          } catch {
            // fall through to the resting state
          }
        }
        return DEMO_PIHOLE_BLOCKING;
      }

      if (normalized === "/action/gravity") return DEMO_PIHOLE_GRAVITY_LOG;
      if (normalized === "/stats/summary") return DEMO_PIHOLE_SUMMARY;
      if (normalized === "/stats/upstreams") return DEMO_PIHOLE_UPSTREAMS;
      if (normalized === "/history") return DEMO_PIHOLE_HISTORY;
      if (normalized === "/padd") return DEMO_PIHOLE_PADD;
      if (normalized === "/info/version") return DEMO_PIHOLE_VERSION;
      if (normalized === "/info/login") return { https_port: 443, dns: true };
      if (normalized === "/auth") return { session: { valid: true, sid: null, totp: false } };

      if (normalized === "/stats/top_domains") {
        return params?.blocked === true || params?.blocked === "true"
          ? DEMO_PIHOLE_TOP_BLOCKED
          : DEMO_PIHOLE_TOP_PERMITTED;
      }
      if (normalized === "/stats/top_clients") return DEMO_PIHOLE_TOP_CLIENTS;
      if (normalized === "/stats/recent_blocked") {
        const count = params?.count != null ? Number(params.count) : 1;
        return { blocked: DEMO_PIHOLE_TOP_BLOCKED.domains.slice(0, count).map((d) => d.domain) };
      }

      if (normalized === "/queries/suggestions") {
        return {
          suggestions: {
            domain: DEMO_PIHOLE_TOP_BLOCKED.domains.slice(0, 5).map((d) => d.domain),
            client_ip: DEMO_PIHOLE_TOP_CLIENTS.clients.map((c) => c.ip),
            client_name: DEMO_PIHOLE_TOP_CLIENTS.clients
              .map((c) => c.name)
              .filter((n): n is string => !!n),
            upstream: ["1.1.1.1#53", "9.9.9.9#53"],
            type: ["A", "AAAA", "HTTPS", "PTR"],
            status: ["GRAVITY", "FORWARDED", "CACHE", "REGEX", "DENYLIST"],
            reply: ["IP", "NULL", "NXDOMAIN", "RRNAME"],
            dnssec: ["SECURE", "INSECURE", "UNKNOWN"],
          },
        };
      }

      if (normalized === "/queries") {
        // Real cursor pagination, so the infinite list's stop conditions get
        // exercised in demo mode rather than only against a live Pi-hole.
        const length = params?.length != null ? Number(params.length) : 100;
        const cursor = params?.cursor != null ? Number(params.cursor) : undefined;
        const domain = typeof params?.domain === "string" ? params.domain : undefined;

        let rows = DEMO_PIHOLE_QUERIES;
        if (domain) {
          const needle = domain.replace(/\*/g, "").toLowerCase();
          rows = rows.filter((q) => q.domain.toLowerCase().includes(needle));
        }
        const start = cursor != null ? rows.findIndex((q) => q.id === cursor) : 0;
        const from = start < 0 ? rows.length : start;
        const page = rows.slice(from, from + length);
        const next = rows[from + length];
        return {
          queries: page,
          // null on the last page, which is one of the three stop conditions.
          cursor: next ? next.id : null,
          recordsTotal: DEMO_PIHOLE_QUERIES.length,
          recordsFiltered: rows.length,
          earliest_timestamp: DEMO_PIHOLE_QUERIES.at(-1)?.time,
        };
      }
      return undefined;
    }
    case "adguard": {
      // The rewrite delete path carries the record in the body, not the URL
      // (unlike Pi-hole's CNAME delete), so no path special-case is needed
      // beyond the generic DELETE short-circuit above.
      if (normalized === "/status") return DEMO_ADGUARD_STATUS;
      if (normalized === "/stats") return DEMO_ADGUARD_STATS;
      if (normalized === "/filtering/status") return DEMO_ADGUARD_FILTER_STATUS;
      if (normalized === "/rewrite/list") return DEMO_ADGUARD_REWRITES;
      if (normalized === "/filtering/refresh") return { updated: DEMO_ADGUARD_FILTER_STATUS.filters.length };

      if (normalized === "/querylog") {
        // Real "older_than" pagination, so the infinite list's stop conditions
        // get exercised in demo mode rather than only against a live AGH.
        const query = new URLSearchParams(path.split("?")[1] ?? "");
        const limit = query.has("limit") ? Number(query.get("limit")) : 100;
        const olderThan = query.get("older_than");
        const search = query.get("search")?.toLowerCase();

        let rows = DEMO_ADGUARD_QUERYLOG;
        if (search) {
          rows = rows.filter((q) => q.question.name.toLowerCase().includes(search));
        }
        const start = olderThan
          ? rows.findIndex((q) => q.time === olderThan)
          : 0;
        const from = start < 0 ? rows.length : start;
        const page = rows.slice(from, from + limit);
        const next = rows[from + limit];
        return {
          data: page,
          // undefined on the last page, one of getNextPageParam's three stop
          // conditions.
          oldest: next?.time,
        };
      }
      return undefined;
    }
    case "beszel": {
      if (normalized === "/collections/systems/records") return DEMO_BESZEL_SYSTEMS;
      if (normalized === "/collections/system_stats/records") {
        const filter = typeof params?.filter === "string" ? params.filter : "";
        const systemId = filter.match(/system='([^']+)'/)?.[1] ?? DEMO_BESZEL_SYSTEM_A.id;
        const rollup = filter.match(/type='([^']+)'/)?.[1] ?? "1m";
        return demoBeszelStats(systemId, rollup);
      }
      if (normalized === "/collections/container_stats/records") {
        const filter = typeof params?.filter === "string" ? params.filter : "";
        const systemId = filter.match(/system='([^']+)'/)?.[1] ?? DEMO_BESZEL_SYSTEM_A.id;
        const rollup = filter.match(/type='([^']+)'/)?.[1] ?? "1m";
        return demoBeszelContainerStats(systemId, rollup);
      }
      if (normalized === "/collections/containers/records") {
        const filter = typeof params?.filter === "string" ? params.filter : "";
        const systemId = filter.match(/system='([^']+)'/)?.[1];
        return DEMO_BESZEL_CONTAINERS.filter((c) => !systemId || c.system === systemId);
      }
      return undefined;
    }
    case "navidrome": {
      // Three roots on one host, so route on the prefix. The native API is
      // plain JSON; everything under /rest is wrapped in the Subsonic envelope
      // so the demo path exercises the real unwrap + error handling.
      if (normalized === "/auth/login") return DEMO_NAVIDROME_LOGIN;
      if (normalized === "/api/library") return DEMO_NAVIDROME_LIBRARIES;
      if (normalized === "/api/missing") return { ids: [] };
      switch (normalized) {
        case "/rest/ping":
          return navidromeEnvelope("", null);
        case "/rest/getScanStatus":
        case "/rest/startScan":
          return navidromeEnvelope("scanStatus", DEMO_NAVIDROME_SCAN_STATUS);
        case "/rest/getUser":
          return navidromeEnvelope("user", DEMO_NAVIDROME_USER);
        case "/rest/getNowPlaying":
          return navidromeEnvelope("nowPlaying", DEMO_NAVIDROME_NOW_PLAYING);
        case "/rest/getArtists":
          return navidromeEnvelope("artists", DEMO_NAVIDROME_GET_ARTISTS);
        case "/rest/getAlbumList2":
          return navidromeEnvelope("albumList2", { album: DEMO_NAVIDROME_ALBUMS });
        case "/rest/getPlaylists":
          return navidromeEnvelope("playlists", { playlist: DEMO_NAVIDROME_PLAYLISTS });
        case "/rest/getPlaylist":
          return navidromeEnvelope("playlist", {
            ...(DEMO_NAVIDROME_PLAYLISTS.find((p) => p.id === params?.id) ??
              DEMO_NAVIDROME_PLAYLISTS[0]),
            entry: DEMO_NAVIDROME_PLAYLIST_TRACKS,
          });
        case "/rest/search3": {
          // Substring, case-insensitive — close enough to Navidrome's prefix
          // autocomplete for the demo, and it makes the empty state reachable.
          const q = String(params?.query ?? "").toLowerCase();
          const artists = DEMO_NAVIDROME_ARTISTS_INDEX.index
            .flatMap((i) => i.artist)
            .filter((a) => a.name.toLowerCase().includes(q));
          const albums = DEMO_NAVIDROME_ALBUMS.filter(
            (a) => a.name.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q),
          );
          const songs = DEMO_NAVIDROME_PLAYLIST_TRACKS.filter(
            (t) => t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q),
          );
          return navidromeEnvelope("searchResult3", {
            ...(artists.length ? { artist: artists } : {}),
            ...(albums.length ? { album: albums } : {}),
            ...(songs.length ? { song: songs } : {}),
          });
        }
        default:
          return undefined;
      }
    }
    // Emby shares Jellyfin's API surface, so it reuses the same demo payloads.
    case "emby":
    case "jellyfin": {
      if (basePath === "/System/Info/Public")
        return { Version: "10.8.13", ServerName: serviceId === "emby" ? "Demo Emby" : "Demo Jellyfin" };
      if (basePath === "/Users/Me") return DEMO_JELLYFIN_ME;
      if (basePath === "/Users") return DEMO_JELLYFIN_USERS;
      if (basePath === "/Sessions") return DEMO_JELLYFIN_SESSIONS;
      if (basePath.endsWith("/Views")) return DEMO_JELLYFIN_VIEWS;
      if (basePath.endsWith("/Items/Latest")) return DEMO_JELLYFIN_LATEST;
      if (basePath.endsWith("/Items/Resume")) return DEMO_JELLYFIN_RESUME;
      return undefined;
    }
    default:
      return undefined;
  }
}

// 30-day play history with a deterministic weekend-heavy pattern (no RNG so the
// demo charts look identical every launch). time_range is ignored in demo.
const DEMO_TAUTULLI_PLAYS_BY_DATE = (() => {
  const categories: string[] = [];
  const tv: number[] = [];
  const movies: number[] = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    categories.push(d.toISOString().slice(0, 10));
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    tv.push((weekend ? 6 : 2) + (i % 3));
    movies.push((weekend ? 4 : 1) + (i % 2));
  }
  return { categories, series: [{ name: "TV", data: tv }, { name: "Movies", data: movies }] };
})();

const DEMO_TAUTULLI_PLAYS_BY_DOW = {
  categories: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
  series: [
    { name: "TV", data: [9, 7, 8, 10, 13, 22, 19] },
    { name: "Movies", data: [3, 2, 3, 4, 6, 14, 12] },
  ],
};

const DEMO_TAUTULLI_PLAYS_BY_HOD = {
  categories: Array.from({ length: 24 }, (_, h) => String(h)),
  series: [
    {
      name: "TV",
      data: [1, 0, 0, 0, 0, 0, 1, 3, 4, 3, 2, 3, 5, 4, 3, 4, 6, 9, 14, 18, 22, 17, 9, 4],
    },
    {
      name: "Movies",
      data: [0, 0, 0, 0, 0, 0, 0, 1, 2, 1, 1, 2, 3, 2, 2, 3, 4, 6, 10, 13, 16, 12, 6, 2],
    },
  ],
};

const DEMO_TAUTULLI_HOME_STATS = [
  {
    stat_id: "top_users",
    stat_title: "Most Active Users",
    rows: [
      { friendly_name: "john_smith", user: "john_smith", total_plays: 142, total_duration: 512000 },
      { friendly_name: "sarah_c", user: "sarah_c", total_plays: 98, total_duration: 333000 },
      { friendly_name: "mike_d", user: "mike_d", total_plays: 51, total_duration: 180400 },
      { friendly_name: "emma_w", user: "emma_w", total_plays: 23, total_duration: 88000 },
    ],
  },
];

export function getDemoTautulliResponse(cmd: string): unknown {
  switch (cmd) {
    case "get_activity": return DEMO_TAUTULLI_ACTIVITY;
    case "get_history": return DEMO_TAUTULLI_HISTORY;
    case "get_libraries_table": return DEMO_TAUTULLI_LIBRARIES;
    case "get_server_identity": return DEMO_TAUTULLI_SERVER_IDENTITY;
    case "get_plays_by_date": return DEMO_TAUTULLI_PLAYS_BY_DATE;
    case "get_plays_by_dayofweek": return DEMO_TAUTULLI_PLAYS_BY_DOW;
    case "get_plays_by_hourofday": return DEMO_TAUTULLI_PLAYS_BY_HOD;
    case "get_home_stats": return DEMO_TAUTULLI_HOME_STATS;
    default: return undefined;
  }
}

// --- JellyStat demo data ---
// JellyStat-shaped equivalents of the Tautulli demo set, so demo mode shows the
// Activity history + JellyStat stats screen populated. Deterministic (no RNG)
// so screenshots look identical every launch. `count` is sent as a string to
// mirror node-postgres bigint serialization (callers coerce with Number()).
const DEMO_JELLYSTAT_LIBRARIES = [
  { Id: "lib-movies", Name: "Movies" },
  { Id: "lib-shows", Name: "Shows" },
];

const DEMO_JELLYSTAT_VIEWS_OVER_TIME = (() => {
  const stats = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const weekend = d.getDay() === 0 || d.getDay() === 6;
    const key = d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "2-digit" });
    stats.push({
      Key: key,
      Movies: { count: String((weekend ? 4 : 1) + (i % 2)), duration: (weekend ? 4 : 1) * 95 },
      Shows: { count: String((weekend ? 6 : 2) + (i % 3)), duration: (weekend ? 6 : 2) * 42 },
    });
  }
  return { libraries: DEMO_JELLYSTAT_LIBRARIES, stats };
})();

const DEMO_JELLYSTAT_VIEWS_BY_DAYS = {
  libraries: DEMO_JELLYSTAT_LIBRARIES,
  stats: [
    { Key: "Sunday", Movies: { count: "12" }, Shows: { count: "19" } },
    { Key: "Monday", Movies: { count: "3" }, Shows: { count: "9" } },
    { Key: "Tuesday", Movies: { count: "2" }, Shows: { count: "7" } },
    { Key: "Wednesday", Movies: { count: "3" }, Shows: { count: "8" } },
    { Key: "Thursday", Movies: { count: "4" }, Shows: { count: "10" } },
    { Key: "Friday", Movies: { count: "6" }, Shows: { count: "13" } },
    { Key: "Saturday", Movies: { count: "14" }, Shows: { count: "22" } },
  ],
};

const DEMO_JELLYSTAT_VIEWS_BY_HOUR = (() => {
  const tv = [1, 0, 0, 0, 0, 0, 1, 3, 4, 3, 2, 3, 5, 4, 3, 4, 6, 9, 14, 18, 22, 17, 9, 4];
  const mv = [0, 0, 0, 0, 0, 0, 0, 1, 2, 1, 1, 2, 3, 2, 2, 3, 4, 6, 10, 13, 16, 12, 6, 2];
  return {
    libraries: DEMO_JELLYSTAT_LIBRARIES,
    stats: Array.from({ length: 24 }, (_, h) => ({
      Key: h,
      Movies: { count: String(mv[h]) },
      Shows: { count: String(tv[h]) },
    })),
  };
})();

const DEMO_JELLYSTAT_ACTIVE_USERS = [
  { Plays: "142", UserId: "u1", Name: "john_smith" },
  { Plays: "98", UserId: "u2", Name: "sarah_c" },
  { Plays: "51", UserId: "u3", Name: "mike_d" },
  { Plays: "23", UserId: "u4", Name: "emma_w" },
];

const DEMO_JELLYSTAT_PLAYBACK_ACTIVITY = {
  current_page: 1,
  pages: 1,
  size: 30,
  sort: "ActivityDateInserted",
  desc: true,
  results: [
    {
      Id: "js-1",
      UserName: "john_smith",
      NowPlayingItemName: "The Pilot",
      SeriesName: "Stranger Things",
      EpisodeId: "ep-1",
      Client: "Jellyfin Android",
      DeviceName: "Pixel 8",
      PlayMethod: "DirectPlay",
      PlaybackDuration: "2820",
      ActivityDateInserted: new Date(Date.now() - 3 * 3600000).toISOString(),
    },
    {
      Id: "js-2",
      UserName: "sarah_c",
      NowPlayingItemName: "Dune: Part Two",
      Client: "Jellyfin Web",
      DeviceName: "Chrome",
      PlayMethod: "Transcode",
      PlaybackDuration: "9600",
      ActivityDateInserted: new Date(Date.now() - 26 * 3600000).toISOString(),
    },
    {
      Id: "js-3",
      UserName: "mike_d",
      NowPlayingItemName: "Chapter Two",
      SeriesName: "The Bear",
      EpisodeId: "ep-2",
      Client: "Jellyfin tvOS",
      DeviceName: "Living Room Apple TV",
      PlayMethod: "DirectPlay",
      PlaybackDuration: "1860",
      ActivityDateInserted: new Date(Date.now() - 50 * 3600000).toISOString(),
    },
  ],
};

export function getDemoJellystatResponse(path: string): unknown {
  const basePath = path.split("?")[0]!;
  switch (basePath) {
    case "/proxy/getSessions": return [];
    case "/stats/getPlaybackActivity": return DEMO_JELLYSTAT_PLAYBACK_ACTIVITY;
    case "/stats/getViewsOverTime": return DEMO_JELLYSTAT_VIEWS_OVER_TIME;
    case "/stats/getViewsByDays": return DEMO_JELLYSTAT_VIEWS_BY_DAYS;
    case "/stats/getViewsByHour": return DEMO_JELLYSTAT_VIEWS_BY_HOUR;
    case "/stats/getMostActiveUsers": return DEMO_JELLYSTAT_ACTIVE_USERS;
    case "/stats/getLibraryOverview": return DEMO_JELLYSTAT_LIBRARIES;
    default: return undefined;
  }
}

export function getDemoPlexResponse(path: string): unknown {
  const basePath = path.split("?")[0]!;
  if (basePath === "/library/sections") return DEMO_PLEX_LIBRARIES;
  if (basePath === "/status/sessions") return DEMO_PLEX_SESSIONS;
  if (basePath === "/library/recentlyAdded") return DEMO_PLEX_MEDIA_CONTAINER;
  if (basePath === "/library/onDeck") return DEMO_PLEX_MEDIA_CONTAINER;
  if (basePath.includes("/recentlyAdded")) return DEMO_PLEX_MEDIA_CONTAINER;
  const section = /^\/library\/sections\/([^/]+)\/all$/.exec(basePath);
  if (section) {
    // One page holds the whole demo library, so later pages come back empty.
    const start = Number(/X-Plex-Container-Start=(\d+)/.exec(path)?.[1] ?? 0);
    const items = start > 0 ? [] : (DEMO_PLEX_SECTION_CONTENTS[section[1]!] ?? []);
    return { MediaContainer: { size: items.length, totalSize: DEMO_PLEX_SECTION_CONTENTS[section[1]!]?.length ?? 0, Metadata: items } };
  }
  const children = /^\/library\/metadata\/([^/]+)\/children$/.exec(basePath);
  if (children) return demoPlexContainer(DEMO_PLEX_CHILDREN[children[1]!] ?? []);
  const metadata = /^\/library\/metadata\/([^/]+)$/.exec(basePath);
  if (metadata) {
    const item = DEMO_PLEX_METADATA[metadata[1]!];
    return demoPlexContainer(item ? [item] : []);
  }
  if (basePath === "/identity") return { MediaContainer: { machineIdentifier: "demo-plex-server", version: "1.40.0" } };
  return undefined;
}
