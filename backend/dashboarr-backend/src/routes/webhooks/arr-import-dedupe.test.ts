import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The Download webhook and the history poller both announce an import (#464).
// One device is paired and Expo is stubbed, so `delivered` holds every push
// that actually reached a phone.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "dashboarr-arr-import-"));
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "fatal";

const { default: Fastify } = await import("fastify");
const { radarrWebhook } = await import("./radarr.js");
const { sonarrWebhook } = await import("./sonarr.js");
const { getWebhookSecret } = await import("../../db/repos/settings.js");
const { saveNotificationSettings } = await import("../../db/repos/config.js");
const { upsertServiceInstance } = await import("../../db/repos/service-instance.js");
const { createDevice } = await import("../../db/repos/devices.js");
const { diffRadarrHistory, diffSonarrHistory, diffRadarrGrabs } = await import("../../workers/transitions.js");
const { DEFAULT_NOTIFICATION_SETTINGS } = await import("../../types.js");

type RadarrRecord = Parameters<typeof diffRadarrHistory>[3][number];
type SonarrRecord = Parameters<typeof diffSonarrHistory>[3][number];

saveNotificationSettings({ ...DEFAULT_NOTIFICATION_SETTINGS, radarrGrabbed: true });
createDevice({ expoPushToken: "ExponentPushToken[test]", platform: "android" });
// One instance of each kind, so the webhook resolves it without ?instance=.
for (const [id, kind] of [["rad-1", "radarr"], ["son-1", "sonarr"]] as const) {
  upsertServiceInstance({
    id,
    kind,
    enabled: true,
    name: kind,
    localUrl: "http://127.0.0.1:1",
    remoteUrl: "",
    useRemote: false,
    apiKey: "key",
  });
}

let delivered: { title: string; body: string }[] = [];
let expoDown = false;
globalThis.fetch = (async (url: string, init: RequestInit) => {
  assert.match(String(url), /exp\.host/);
  if (expoDown) return new Response("unavailable", { status: 503 });
  const messages = JSON.parse(String(init.body)) as { title: string; body: string }[];
  delivered.push(...messages.map(({ title, body }) => ({ title, body })));
  return Response.json({ data: messages.map(() => ({ status: "ok", id: "ticket" })) });
}) as typeof fetch;

beforeEach(() => {
  delivered = [];
  expoDown = false;
});

const app = Fastify({ logger: false });
await radarrWebhook(app);
await sonarrWebhook(app);
await app.ready();

async function post(kind: "radarr" | "sonarr", payload: unknown) {
  const res = await app.inject({
    method: "POST",
    url: `/webhooks/${kind}`,
    headers: { "x-dashboarr-secret": getWebhookSecret() },
    payload: payload as Record<string, unknown>,
  });
  assert.equal(res.statusCode, 200);
}

// Each test seeds the poller with the records it has seen so far, so only the
// records passed to the next call are new.
let sonarrSeen: SonarrRecord[] = [];
let radarrSeen: RadarrRecord[] = [];
async function pollSonarr(...fresh: SonarrRecord[]) {
  sonarrSeen = [...fresh, ...sonarrSeen];
  await diffSonarrHistory("son-1", "Sonarr", false, sonarrSeen);
}
async function pollRadarr(...fresh: RadarrRecord[]) {
  radarrSeen = [...fresh, ...radarrSeen];
  await diffRadarrHistory("rad-1", "Radarr", false, radarrSeen);
}
await pollSonarr();
await pollRadarr();

const series = { id: 3, title: "Severance" };
let nextRecord = 1;
const episodeImport = (downloadId: string | undefined, n: number) => ({
  eventType: "Download",
  series,
  episodes: [{ id: 100 + n, seasonNumber: 2, episodeNumber: n, title: `Episode ${n}` }],
  episodeFile: { id: 500 + n },
  downloadClient: "qBittorrent",
  ...(downloadId ? { downloadId } : {}),
});
const episodeRecord = (downloadId: string | undefined, n: number): SonarrRecord => ({
  id: nextRecord++,
  eventType: "downloadFolderImported",
  seriesId: 3,
  series,
  episode: { seasonNumber: 2, episodeNumber: n, title: `Episode ${n}` },
  downloadId,
  data: { fileId: String(500 + n) },
});
const movie = { id: 7, title: "Dune: Part Two", year: 2024 };

test("a Sonarr import seen by the webhook, then the poller, pushes once", async () => {
  await post("sonarr", episodeImport("EP1", 1));
  await pollSonarr(episodeRecord("EP1", 1));
  assert.deepEqual(delivered, [{ title: "Episode downloaded", body: "Severance S02E01 - Episode 1" }]);
});

test("a Sonarr import seen by the poller first pushes once too", async () => {
  await pollSonarr(episodeRecord("EP2", 2));
  await post("sonarr", episodeImport("EP2", 2));
  assert.equal(delivered.length, 1);
});

test("a Sonarr season pack pushes once: a webhook per file, Import Complete, and the poller", async () => {
  for (const n of [3, 4, 5]) await post("sonarr", episodeImport("PACK", n));
  await post("sonarr", {
    eventType: "Download",
    series,
    episodes: [3, 4, 5].map((n) => ({ id: 100 + n, seasonNumber: 2, episodeNumber: n })),
    episodeFiles: [3, 4, 5].map((n) => ({ id: 500 + n })),
    downloadId: "PACK",
  });
  await pollSonarr(episodeRecord("PACK", 5), episodeRecord("PACK", 4), episodeRecord("PACK", 3));
  assert.equal(delivered.length, 1);
});

test("a manual import, whose webhook has no downloadId, pushes once by its file id", async () => {
  // Sonarr's history finds the downloadId from the grab; the webhook has none.
  await post("sonarr", episodeImport(undefined, 6));
  await pollSonarr(episodeRecord("GRABBED6", 6));
  assert.equal(delivered.length, 1);

  await pollSonarr(episodeRecord("GRABBED7", 7));
  await post("sonarr", episodeImport(undefined, 7));
  assert.equal(delivered.length, 2);
});

test("a Radarr import seen by the webhook, then the poller, pushes once", async () => {
  await post("radarr", { eventType: "Download", movie, movieFile: { id: 900 }, downloadId: "MOVIE1" });
  await pollRadarr({
    id: nextRecord++,
    eventType: "downloadFolderImported",
    movieId: 7,
    movie,
    downloadId: "MOVIE1",
    data: { fileId: "900" },
  });
  assert.deepEqual(delivered, [{ title: "Movie downloaded", body: "Dune: Part Two (2024)" }]);
});

test("an import the webhook couldn't deliver (Expo down) still arrives through the poller", async () => {
  expoDown = true;
  await post("sonarr", episodeImport("EP8", 8));
  assert.equal(delivered.length, 0);

  expoDown = false;
  await pollSonarr(episodeRecord("EP8", 8));
  assert.equal(delivered.length, 1);
  // Delivered now, so the claim sticks.
  await post("sonarr", episodeImport("EP8", 8));
  assert.equal(delivered.length, 1);
});

test("a grab the webhook couldn't deliver still arrives through the poller", async () => {
  await diffRadarrGrabs("rad-1", "Radarr", false, []);
  expoDown = true;
  await post("radarr", { eventType: "Grab", movie, release: { quality: "WEBDL-2160p" }, downloadId: "GRAB1" });
  expoDown = false;
  await diffRadarrGrabs("rad-1", "Radarr", false, [
    { id: nextRecord++, eventType: "grabbed", movieId: 7, movie, downloadId: "GRAB1", date: new Date().toISOString() },
  ]);
  assert.deepEqual(delivered.map((d) => d.title), ["Movie grabbed"]);
});

test("a webhook import with no downloadId or file id still pushes, under its own key", async () => {
  await post("radarr", { eventType: "Download", movie: { id: 9, title: "Arrival", year: 2016 } });
  await post("radarr", { eventType: "Download", movie: { id: 9, title: "Arrival", year: 2016 } });
  assert.equal(delivered.length, 1);
});

test.after(async () => {
  await app.close();
});
