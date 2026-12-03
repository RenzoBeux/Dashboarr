import { listActiveDevices } from "../db/repos/devices.js";
import { loadNotificationSettings } from "../db/repos/config.js";
import {
  claimEventKeys,
  claimEventOccurrence,
  deleteState,
  getState,
  getStateEntry,
  setState,
} from "../db/repos/seen-state.js";
import { sendExpoPush } from "./expo.js";
import { sendApprise } from "./apprise.js";
import type { ExpoPushMessage } from "./expo.js";
import type { AppriseConfig, NotificationSettings, PushEvent } from "../types.js";

/**
 * Sends still waiting on Expo, by claimed `event:` key. Settled (and removed)
 * once that send has delivered or given its claim back.
 */
const pendingSends = new Map<string, Promise<void>>();

/**
 * Apprise sends of events whose phone push failed, by `event:` key. The
 * sighting that retries the phone push posts the event to Apprise again only
 * if this send failed, so Apprise doesn't get it twice. In memory, since that
 * retry comes within a poll interval; entries older than an hour don't count.
 */
interface AppriseSend {
  /** True once Apprise accepted the message, false when the send failed. */
  delivered: Promise<boolean>;
  sentAt: number;
  /** The grab occurrence it announced, for an event that can recur. */
  occurrenceAt?: number;
}
const appriseSends = new Map<string, AppriseSend>();
const APPRISE_SEND_TTL_MS = 60 * 60 * 1000;

/**
 * How long a key an older backend claimed still counts. Those claims only
 * guard against a sighting right after the upgrade, and some of their keys
 * (one per movie or episode) also matched later imports.
 */
const LEGACY_KEY_WINDOW_MS = 60 * 60 * 1000;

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
  // loop awaits it per item — so blocking here would stall those paths. A
  // sighting retrying a failed phone push only posts once the earlier Apprise
  // send turned out to have failed.
  const apprise = settings.apprise;
  let appriseDelivered: Promise<boolean> | undefined;
  if (apprise?.enabled && apprise.url) {
    const earlier = earlierAppriseSend(event, keys);
    appriseDelivered = earlier
      ? earlier.delivered.then((ok) => ok || postApprise(apprise, event))
      : postApprise(apprise, event);
  }

  if (phoneMissed) {
    release();
    if (appriseDelivered) rememberAppriseSend(event, keys, appriseDelivered);
  } else {
    for (const key of keys) appriseSends.delete(key);
  }
}

/** Never rejects: false (and a warning) when Apprise didn't take the message. */
function postApprise(apprise: AppriseConfig, event: PushEvent): Promise<boolean> {
  return sendApprise(apprise, { title: event.title, body: event.body }).then(
    () => true,
    (err) => {
      console.warn("[apprise] send failed:", err);
      return false;
    },
  );
}

/** This event's Apprise send from a sighting whose phone push failed, if any. */
function earlierAppriseSend(event: PushEvent, keys: readonly string[]): AppriseSend | undefined {
  const now = Date.now();
  const occurrence = event.dedupeOccurrence;
  return keys
    .map((key) => appriseSends.get(key))
    .find(
      (send) =>
        send !== undefined &&
        now - send.sentAt <= APPRISE_SEND_TTL_MS &&
        // A re-grab outside the repeat window is a new grab, not a retry.
        (!occurrence ||
          (send.occurrenceAt !== undefined &&
            Math.abs(occurrence.at - send.occurrenceAt) <= occurrence.windowMs)),
    );
}

function rememberAppriseSend(
  event: PushEvent,
  keys: readonly string[],
  delivered: Promise<boolean>,
): void {
  const now = Date.now();
  for (const [key, send] of appriseSends) {
    if (now - send.sentAt > APPRISE_SEND_TTL_MS) appriseSends.delete(key);
  }
  const send = { delivered, sentAt: now, occurrenceAt: event.dedupeOccurrence?.at };
  for (const key of keys) appriseSends.set(key, send);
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

  // Keys an older backend claimed the same event under: only read, and only a
  // recent claim counts.
  const now = Date.now();
  const legacy = event.dedupeLegacyKeys?.some((k) => {
    const entry = getStateEntry(`event:${k}`);
    return entry !== null && now - entry.updatedAt <= LEGACY_KEY_WINDOW_MS;
  });
  if (legacy) return null;
  if (!claimEventKeys(keys)) return null;
  return () => keys.forEach(deleteState);
}
