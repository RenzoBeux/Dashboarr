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
const { dispatchPush } = await import("../../push/dispatcher.js");
const { buildRadarrGrabWebhookEvent } = await import("../../push/grab-format.js");
const { claimEvent } = await import("../../db/repos/seen-state.js");
const { getDb } = await import("../../db/client.js");

type RadarrRecord = Parameters<typeof diffRadarrHistory>[3][number];
type SonarrRecord = Parameters<typeof diffSonarrHistory>[3][number];

const SETTINGS = { ...DEFAULT_NOTIFICATION_SETTINGS, radarrGrabbed: true };
saveNotificationSettings(SETTINGS);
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
// Titles Apprise accepted.
let apprised: string[] = [];
let appriseFailures = 0;
let appriseGate: Promise<void> | null = null;
let expoDown = false;
// Outcomes for the next Expo requests, in order; "ok" once it runs out.
let failures: ("503" | "network")[] = [];
let held: { started: () => void; gate: Promise<void> } | null = null;
const APPRISE_URL = "http://apprise.test/notify/dashboarr";
globalThis.fetch = (async (url: string, init: RequestInit) => {
  if (String(url) === APPRISE_URL) {
    const gate = appriseGate;
    appriseGate = null;
    if (gate) await gate;
    if (appriseFailures > 0) {
      appriseFailures--;
      return new Response("unavailable", { status: 503 });
    }
    apprised.push((JSON.parse(String(init.body)) as { title: string }).title);
    return new Response("ok", { status: 200 });
  }
  assert.match(String(url), /exp\.host/);
  const failure = expoDown ? "503" : failures.shift();
  const hold = held;
  held = null;
  if (hold) {
    hold.started();
    await hold.gate;
  }
  if (failure === "503") return new Response("unavailable", { status: 503 });
  if (failure === "network") throw new TypeError("fetch failed");
  const messages = JSON.parse(String(init.body)) as { title: string; body: string }[];
  delivered.push(...messages.map(({ title, body }) => ({ title, body })));
  return Response.json({ data: messages.map(() => ({ status: "ok", id: "ticket" })) });
}) as typeof fetch;

/** Keeps the next Expo request open until `release()`. */
function holdNextSend() {
  let started = () => {};
  let release = () => {};
  const sent = new Promise<void>((resolve) => (started = resolve));
  const gate = new Promise<void>((resolve) => (release = resolve));
  held = { started, gate };
  return { sent, release };
}

/** Keeps the next Apprise request open until the returned function runs. */
function holdNextApprise(): () => void {
  let open = () => {};
  appriseGate = new Promise<void>((resolve) => (open = resolve));
  return open;
}

/** Lets the Apprise sends the dispatcher doesn't await finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

async function withApprise(run: () => Promise<void>) {
  saveNotificationSettings({ ...SETTINGS, apprise: { enabled: true, url: APPRISE_URL, tags: "" } });
  try {
    await run();
  } finally {
    saveNotificationSettings({ ...SETTINGS, apprise: { enabled: false, url: "", tags: "" } });
  }
}

beforeEach(() => {
  delivered = [];
  apprised = [];
  appriseFailures = 0;
  appriseGate = null;
  expoDown = false;
  failures = [];
  held = null;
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
  episodeId: 100 + n,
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

test("a webhook send still waiting on Expo when the poller runs: the poller delivers if it fails", async () => {
  failures = ["503"];
  const send = holdNextSend();
  const hook = post("sonarr", episodeImport("EP9", 9));
  await send.sent;
  // The poller sees the import while the webhook's request is still open.
  const poll = pollSonarr(episodeRecord("EP9", 9));
  send.release();
  await Promise.all([hook, poll]);
  assert.equal(delivered.length, 1);
});

test("the next file of a season pack waits for the previous file's send", async () => {
  failures = ["network"];
  const send = holdNextSend();
  const first = post("sonarr", episodeImport("PACK2", 10));
  await send.sent;
  const second = post("sonarr", episodeImport("PACK2", 11));
  // Let the second request reach the dispatcher before the first send ends.
  await new Promise((resolve) => setTimeout(resolve, 50));
  send.release();
  await Promise.all([first, second]);
  assert.equal(delivered.length, 1);
  // Delivered by the second file, so the poller stays quiet.
  await pollSonarr(episodeRecord("PACK2", 11), episodeRecord("PACK2", 10));
  assert.equal(delivered.length, 1);
});

test("a failed older grab send doesn't undo a newer grab of the same release", async () => {
  const grab = (at: number) => buildRadarrGrabWebhookEvent({ movie, downloadId: "REGRAB" }, "rad-1", "", at)!;
  const firstGrab = Date.parse("2026-11-01T10:00:00Z");
  const regrab = firstGrab + 24 * 60 * 60 * 1000;
  failures = ["503"];
  const send = holdNextSend();
  const older = dispatchPush(grab(firstGrab));
  await send.sent;
  const newer = dispatchPush(grab(regrab));
  send.release();
  await Promise.all([older, newer]);
  assert.equal(delivered.length, 1);
  // The re-grab seen again (the poller's sighting): already delivered.
  await dispatchPush(grab(regrab));
  assert.equal(delivered.length, 1);
});

test("an import a 1.11.1 backend announced through its webhook doesn't push again after upgrading", async () => {
  claimEvent("event:sonarr:webhook:son-1:OLDHOOK");
  await post("sonarr", episodeImport("OLDHOOK", 12));
  await pollSonarr(episodeRecord("OLDHOOK", 12));
  assert.equal(delivered.length, 0);
});

test("a manual import a 1.11.1 webhook announced doesn't push again from the poller after upgrading", async () => {
  // 1.11.1 keyed a webhook import without a downloadId by movie or episode.
  claimEvent("event:radarr:webhook:rad-1:11");
  await pollRadarr({
    id: nextRecord++,
    eventType: "downloadFolderImported",
    movieId: 11,
    movie: { id: 11, title: "Heat", year: 1995 },
    data: { fileId: "911" },
  });
  // A two-episode file, keyed by its first episode; the poller reads the second first.
  claimEvent("event:sonarr:webhook:son-1:116");
  const secondEpisode = { ...episodeRecord(undefined, 17), data: { fileId: "516" } };
  await pollSonarr(secondEpisode, episodeRecord(undefined, 16));
  assert.equal(delivered.length, 0);
});

test("a movie a 1.11.1 webhook announced long ago still pushes when imported again", async () => {
  claimEvent("event:radarr:webhook:rad-1:12");
  getDb()
    .prepare("UPDATE seen_state SET updated_at = ? WHERE key = ?")
    .run(Date.now() - 24 * 60 * 60 * 1000, "event:radarr:webhook:rad-1:12");
  await pollRadarr({
    id: nextRecord++,
    eventType: "downloadFolderImported",
    movieId: 12,
    movie: { id: 12, title: "Alien", year: 1979 },
    data: { fileId: "912" },
  });
  assert.equal(delivered.length, 1);
});

test("a phone push retried after Expo failed doesn't send Apprise twice", () =>
  withApprise(async () => {
    expoDown = true;
    await post("sonarr", episodeImport("EP13", 13));
    assert.deepEqual(apprised, ["Episode downloaded"]);
    expoDown = false;
    await pollSonarr(episodeRecord("EP13", 13));
    await settle();
    assert.equal(delivered.length, 1);
    assert.deepEqual(apprised, ["Episode downloaded"]);
  }));

test("a retried phone push resends Apprise only if its first send failed", () =>
  withApprise(async () => {
    expoDown = true;
    appriseFailures = 1;
    await post("sonarr", episodeImport("EP14", 14));
    await settle();
    expoDown = false;
    await pollSonarr(episodeRecord("EP14", 14));
    await settle();
    assert.equal(delivered.length, 1);
    assert.deepEqual(apprised, ["Episode downloaded"]);
  }));

test("a retry while the first Apprise send is still open waits for its outcome", () =>
  withApprise(async () => {
    for (const fails of [false, true]) {
      const n = fails ? 19 : 18;
      apprised = [];
      appriseFailures = fails ? 1 : 0;
      const openApprise = holdNextApprise();
      expoDown = true;
      await post("sonarr", episodeImport(`EP${n}`, n));
      expoDown = false;
      await pollSonarr(episodeRecord(`EP${n}`, n));
      openApprise();
      await settle();
      assert.deepEqual(apprised, ["Episode downloaded"], fails ? "first send failed" : "first send went out");
    }
  }));

test("a re-grab of a release whose phone push failed still goes to Apprise", () =>
  withApprise(async () => {
    const grab = (at: number) => buildRadarrGrabWebhookEvent({ movie, downloadId: "REGRAB2" }, "rad-1", "", at)!;
    const firstGrab = Date.now();
    expoDown = true;
    await dispatchPush(grab(firstGrab));
    expoDown = false;
    // Grabbed again after the 10-minute repeat window: a new grab, not a retry.
    await dispatchPush(grab(firstGrab + 20 * 60 * 1000));
    await settle();
    assert.equal(delivered.length, 1);
    assert.deepEqual(apprised, ["Movie grabbed", "Movie grabbed"]);
  }));

test("a webhook import with no downloadId or file id still pushes, under its own key", async () => {
  await post("radarr", { eventType: "Download", movie: { id: 9, title: "Arrival", year: 2016 } });
  await post("radarr", { eventType: "Download", movie: { id: 9, title: "Arrival", year: 2016 } });
  assert.equal(delivered.length, 1);
});

test.after(async () => {
  await app.close();
});
