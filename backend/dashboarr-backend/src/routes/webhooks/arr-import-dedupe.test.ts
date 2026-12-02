import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The Download webhook and the history poller both announce an import (#464).
// No device is paired, so each push only shows up as its claimed dedupe key:
// one claimed key per download means one push, two means the double push.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "dashboarr-arr-import-"));
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "fatal";

const { default: Fastify } = await import("fastify");
const { radarrWebhook } = await import("./radarr.js");
const { sonarrWebhook } = await import("./sonarr.js");
const { getWebhookSecret } = await import("../../db/repos/settings.js");
const { saveNotificationSettings } = await import("../../db/repos/config.js");
const { upsertServiceInstance } = await import("../../db/repos/service-instance.js");
const { getDb } = await import("../../db/client.js");
const { diffRadarrHistory, diffSonarrHistory } = await import("../../workers/transitions.js");
const { DEFAULT_NOTIFICATION_SETTINGS } = await import("../../types.js");

type RadarrRecord = Parameters<typeof diffRadarrHistory>[3][number];
type SonarrRecord = Parameters<typeof diffSonarrHistory>[3][number];

saveNotificationSettings({ ...DEFAULT_NOTIFICATION_SETTINGS });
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

const app = Fastify({ logger: false });
await radarrWebhook(app);
await sonarrWebhook(app);
await app.ready();

function post(kind: "radarr" | "sonarr", payload: unknown) {
  return app.inject({
    method: "POST",
    url: `/webhooks/${kind}`,
    headers: { "x-dashboarr-secret": getWebhookSecret() },
    payload: payload as Record<string, unknown>,
  });
}

function claimedKeys(downloadId: string): string[] {
  return getDb()
    .prepare<[string], { key: string }>("SELECT key FROM seen_state WHERE key LIKE 'event:%' AND key LIKE ?")
    .all(`%${downloadId}%`)
    .map((r) => r.key);
}

const series = { id: 3, title: "Severance" };
const episodeImport = (downloadId: string, n: number) => ({
  eventType: "Download",
  series,
  episodes: [{ id: 100 + n, seasonNumber: 2, episodeNumber: n, title: `Episode ${n}` }],
  downloadClient: "qBittorrent",
  downloadId,
});
const episodeRecord = (id: number, downloadId: string, n: number): SonarrRecord => ({
  id,
  eventType: "downloadFolderImported",
  seriesId: 3,
  series,
  episode: { seasonNumber: 2, episodeNumber: n, title: `Episode ${n}` },
  downloadId,
});

test("a Sonarr import seen by the webhook, then the poller, pushes once", async () => {
  await diffSonarrHistory("son-1", "Sonarr", false, []);
  assert.equal((await post("sonarr", episodeImport("EP1", 1))).statusCode, 200);
  await diffSonarrHistory("son-1", "Sonarr", false, [episodeRecord(1, "EP1", 1)]);
  assert.deepEqual(claimedKeys("EP1"), ["event:sonarr:son-1:downloaded:EP1"]);
});

test("a Sonarr import seen by the poller first pushes once too", async () => {
  await diffSonarrHistory("son-1", "Sonarr", false, [episodeRecord(2, "EP2", 2), episodeRecord(1, "EP1", 1)]);
  assert.equal((await post("sonarr", episodeImport("EP2", 2))).statusCode, 200);
  assert.deepEqual(claimedKeys("EP2"), ["event:sonarr:son-1:downloaded:EP2"]);
});

test("a Sonarr season pack, one webhook per file plus the poller, pushes once", async () => {
  for (const n of [1, 2, 3]) {
    assert.equal((await post("sonarr", episodeImport("PACK", n))).statusCode, 200);
  }
  await diffSonarrHistory("son-1", "Sonarr", false, [
    episodeRecord(12, "PACK", 3),
    episodeRecord(11, "PACK", 2),
    episodeRecord(10, "PACK", 1),
    episodeRecord(2, "EP2", 2),
    episodeRecord(1, "EP1", 1),
  ]);
  assert.deepEqual(claimedKeys("PACK"), ["event:sonarr:son-1:downloaded:PACK"]);
});

test("a Radarr import seen by the webhook, then the poller, pushes once", async () => {
  await diffRadarrHistory("rad-1", "Radarr", false, []);
  const download = {
    eventType: "Download",
    movie: { id: 7, title: "Dune: Part Two", year: 2024 },
    isUpgrade: false,
    downloadId: "MOVIE1",
  };
  assert.equal((await post("radarr", download)).statusCode, 200);
  const record: RadarrRecord = {
    id: 1,
    eventType: "downloadFolderImported",
    movieId: 7,
    movie: { id: 7, title: "Dune: Part Two", year: 2024 },
    downloadId: "MOVIE1",
  };
  await diffRadarrHistory("rad-1", "Radarr", false, [record]);
  assert.deepEqual(claimedKeys("MOVIE1"), ["event:radarr:rad-1:downloaded:MOVIE1"]);
});

test("a webhook import without a downloadId keeps its own fallback key", async () => {
  const download = { eventType: "Download", movie: { id: 9, title: "Arrival", year: 2016 } };
  assert.equal((await post("radarr", download)).statusCode, 200);
  assert.deepEqual(claimedKeys("rad-1:9"), ["event:radarr:webhook:rad-1:9"]);
});

test.after(async () => {
  await app.close();
});
