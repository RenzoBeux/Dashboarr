import { listActiveDevices } from "../db/repos/devices.js";
import { loadNotificationSettings } from "../db/repos/config.js";
import {
  claimEventKeys,
  claimEventOccurrence,
  deleteState,
  getState,
  setState,
} from "../db/repos/seen-state.js";
import { sendExpoPush } from "./expo.js";
import { sendApprise } from "./apprise.js";
import type { ExpoPushMessage } from "./expo.js";
import type { NotificationSettings, PushEvent } from "../types.js";

/**
 * Sends still waiting on Expo, by claimed `event:` key. Settled (and removed)
 * once that send has delivered or given its claim back.
 */
const pendingSends = new Map<string, Promise<void>>();

/**
 * Events whose phone push failed after their Apprise message went out, by
 * `event:` key, with when. The sighting that retries the phone push skips
 * Apprise, so Apprise doesn't get the event twice. In memory, since that
 * retry comes within a poll interval; entries older than an hour are dropped.
 */
const appriseSentAt = new Map<string, number>();
const APPRISE_SENT_TTL_MS = 60 * 60 * 1000;

/**
 * Fan a single event out to every paired (non-invalid) device, respecting the
 * user's per-category notification toggles AND any per-instance overrides
 * (v21+). Dedupe via `dedupeKey` when set.
 *
 * Resolution order for an event with `data.instanceId` set:
 *   1. master `enabled` off → skip (unless bypassCategory for "send test push")
 *   2. per-instance override for this (instanceId, category) → use it
 *   3. global category toggle → fall through
 */
export async function dispatchPush(event: PushEvent): Promise<void> {
  const settings = loadNotificationSettings();
  if (!settings.enabled) return;
  if (!event.bypassCategory) {
    const instanceId =
      typeof event.data?.instanceId === "string" ? event.data.instanceId : undefined;
    const override =
      instanceId !== undefined
        ? settings.perInstance?.[instanceId]?.[event.category]
        : undefined;
    if (override !== undefined) {
      if (override === false) return;
    } else if (settings[event.category] === false) {
      return;
    }
  }

  // Another sighting of this event (the other source of a webhook + poller
  // pair, the previous file of a season pack) may still be waiting on Expo.
  // Wait for it instead of trusting its claim: if that send fails it gives the
  // claim back, and this sighting delivers the push.
  const keys = dedupeKeys(event);
  for (let p = pendingSend(keys); p; p = pendingSend(keys)) await p;

  const release = claimDedupe(event);
  if (release === null) return;

  let settle = () => {};
  const pending = new Promise<void>((resolve) => (settle = resolve));
  for (const key of keys) pendingSends.set(key, pending);
  try {
    await deliver(event, settings, keys, release);
  } finally {
    for (const key of keys) {
      if (pendingSends.get(key) === pending) pendingSends.delete(key);
    }
    settle();
  }
}

async function deliver(
  event: PushEvent,
  settings: NotificationSettings,
  keys: readonly string[],
  release: () => void,
): Promise<void> {
  let phoneMissed = false;

  // Expo push sink — fan out to every paired device, if any. Skipped (but the
  // Apprise sink below still runs) when no device is paired.
  const devices = listActiveDevices();
  if (devices.length > 0) {
    const messages: ExpoPushMessage[] = devices.map((device) => ({
      to: device.expoPushToken,
      title: event.title,
      body: event.body,
      data: {
        ...(event.data ?? {}),
        category: event.category,
      },
      sound: "default",
      channelId: "dashboarr-default",
      priority: "high",
    }));
    // Nothing reached a phone (Expo down, a network error, a timeout): the
    // claim is given back below, so the event's next sighting, often the other
    // source of a webhook + poller pair, can still deliver it.
    phoneMissed = !(await sendExpoPush(messages));
  }

  // Apprise sink (issue #220) — independent of Expo. Truly fire-and-forget: we
  // deliberately do NOT await it, so a flaky/black-holed Apprise server (e.g. a
  // wrong LAN IP that drops packets, hanging the full 10s timeout) never delays
  // the dispatcher. That matters because every caller awaits dispatchPush — the
  // webhook handlers return their HTTP reply after it, and the poller transition
  // loop awaits it per item — so blocking here would stall those paths. Errors
  // are swallowed + logged via .catch (never retried; see the dedupe note above).
  const apprise = settings.apprise;
  const appriseOn = !!(apprise?.enabled && apprise.url);
  const appriseDone = keys.some((key) => appriseSentAt.has(key));
  if (apprise && appriseOn && !appriseDone) {
    void sendApprise(apprise, { title: event.title, body: event.body }).catch(
      (err) => console.warn("[apprise] send failed:", err),
    );
  }

  if (phoneMissed) {
    release();
    if (appriseOn) rememberAppriseSent(keys);
  } else {
    for (const key of keys) appriseSentAt.delete(key);
  }
}

function rememberAppriseSent(keys: readonly string[]): void {
  const now = Date.now();
  for (const [key, at] of appriseSentAt) {
    if (now - at > APPRISE_SENT_TTL_MS) appriseSentAt.delete(key);
  }
  for (const key of keys) appriseSentAt.set(key, now);
}

/** The `event:` keys a dispatch claims: dedupeKey plus its aliases. */
function dedupeKeys(event: PushEvent): string[] {
  if (!event.dedupeKey) return [];
  return [event.dedupeKey, ...(event.dedupeAliases ?? [])].map((k) => `event:${k}`);
}

function pendingSend(keys: readonly string[]): Promise<void> | undefined {
  for (const key of keys) {
    const pending = pendingSends.get(key);
    if (pending) return pending;
  }
  return undefined;
}

/**
 * Claims the event's dedupe keys. Null when it was pushed already; otherwise a
 * function that undoes the claim. Everything here is synchronous, so no other
 * dispatch can interleave between reading and claiming.
 */
function claimDedupe(event: PushEvent): (() => void) | null {
  if (!event.dedupeKey) return () => {};
  const keys = dedupeKeys(event);

  const occurrence = event.dedupeOccurrence;
  if (occurrence) {
    const key = keys[0]!;
    const previous = getState<number>(key);
    if (!claimEventOccurrence(key, occurrence.at, occurrence.windowMs)) return null;
    // Only undo our own claim, never a later occurrence's.
    return () => {
      if (getState<number>(key) !== occurrence.at) return;
      if (previous === null) deleteState(key);
      else setState(key, previous);
    };
  }

  // Keys an older backend claimed the same event under: read, never written.
  const legacy = event.dedupeLegacyKeys?.some((k) => getState(`event:${k}`) !== null) ?? false;
  const fresh = claimEventKeys(keys);
  if (!fresh || legacy) return null;
  return () => keys.forEach(deleteState);
}
