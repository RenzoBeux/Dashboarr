import type {
  IssueBannerKind,
  IssueBannerMode,
  IssueBannerSettings,
} from "@/lib/config-types";

// Where the health and queue issues of an *arr screen show, and what hiding one
// means. Pure: the persisted rules live in store/issue-hide-store.ts and the
// screen wiring in hooks/use-issue-banners.ts.
//
// One hide menu everywhere: a whole banner, a single health check and a single
// stuck grab offer the same three choices, and hiding takes the item out of the
// banners only. It stays listed, and counted, under the header's issues icon.

export type IssueSeverity = "warning" | "error";

// "change": until an issue appears that wasn't there when it was hidden.
// "day": for 24 hours. "always": until shown again in settings.
export type HideChoice = "change" | "day" | "always";

export type HideRule =
  | { until: "change"; keys: string[] }
  | { until: "always" }
  // Epoch ms when the rule lapses.
  | { until: number };

export const DAY_MS = 24 * 60 * 60 * 1000;

// What identifies an issue for "until something changes". A message or a
// severity that changes counts as a new issue, so an amber warning that turns
// red brings its banner back.
export function healthIssueKey(issue: {
  source: string;
  type: string;
  message: string;
}): string {
  return `${issue.source}|${issue.type}|${issue.message}`;
}

export function queueIssueKey(item: {
  id: number;
  severity: IssueSeverity | null;
  statusLabel: string;
}): string {
  return `${item.id}|${item.severity ?? ""}|${item.statusLabel}`;
}

// Rule ids. A banner rule covers one kind on one instance; a check rule one
// health check source on one instance; a queue item rule one download.
export function bannerRuleId(instanceId: string, kind: IssueBannerKind): string {
  return `${instanceId}:${kind}`;
}

export function checkRuleId(instanceId: string, source: string): string {
  return `${instanceId}:health:${source}`;
}

export function queueItemRuleId(instanceId: string, queueId: number): string {
  return `${instanceId}:queue:${queueId}`;
}

export function isQueueItemRuleId(id: string): boolean {
  return /^[^:]+:queue:/.test(id);
}

export function makeHideRule(
  choice: HideChoice,
  keys: readonly string[],
  now: number,
): HideRule {
  if (choice === "always") return { until: "always" };
  if (choice === "day") return { until: now + DAY_MS };
  return { until: "change", keys: [...new Set(keys)] };
}

/**
 * Whether a rule still hides the issues currently reported under `keys`.
 * A "change" rule holds while every current key was already known when it was
 * set; an issue that clears doesn't lift it, a new one does.
 */
export function isHideActive(
  rule: HideRule | undefined,
  keys: readonly string[],
  now: number,
): boolean {
  if (!rule) return false;
  if (rule.until === "always") return true;
  if (typeof rule.until === "number") return now < rule.until;
  const known = new Set(rule.keys);
  return keys.every((k) => known.has(k));
}

/** A rule that can never apply again: a lapsed 24-hour hide. */
export function isHideExpired(rule: HideRule, now: number): boolean {
  return typeof rule.until === "number" && now >= rule.until;
}

export interface ResolvedIssueSettings {
  health: IssueBannerMode;
  queue: IssueBannerMode;
  warningsAsIcon: boolean;
}

/** The global settings with one instance's overrides applied. */
export function resolveIssueSettings(
  settings: IssueBannerSettings,
  instanceId: string | null | undefined,
): ResolvedIssueSettings {
  const o = instanceId ? settings.perInstance?.[instanceId] : undefined;
  return {
    health: o?.health ?? settings.health,
    queue: o?.queue ?? settings.queue,
    warningsAsIcon: o?.warningsAsIcon ?? settings.warningsAsIcon,
  };
}

export type IssuePlacement = "banner" | "icon" | "off";

/**
 * Where one kind's issues go. "off" drops them from the screen entirely,
 * header icon included. Hidden, set to Icon, or a warning while "warnings as an
 * icon only" is on: the header icon.
 */
export function issuePlacement(args: {
  mode: IssueBannerMode;
  warningsAsIcon: boolean;
  severity: IssueSeverity;
  hidden: boolean;
}): IssuePlacement {
  if (args.mode === "off") return "off";
  if (args.mode === "icon" || args.hidden) return "icon";
  if (args.warningsAsIcon && args.severity === "warning") return "icon";
  return "banner";
}

export interface HeaderIconEntry {
  count: number;
  severity: IssueSeverity;
  // Issues hidden one by one. Everything else under the icon is still
  // open: a closed banner, a kind set to Icon, banners scrolled out of view.
  acknowledged: boolean;
}

export interface HeaderIconState {
  count: number;
  // "muted" (grey) once everything in it was hidden one by one.
  tone: IssueSeverity | "muted";
}

export function headerIconState(
  entries: readonly HeaderIconEntry[],
): HeaderIconState | null {
  let count = 0;
  let tone: HeaderIconState["tone"] = "muted";
  for (const e of entries) {
    if (e.count <= 0) continue;
    count += e.count;
    if (e.acknowledged) continue;
    if (e.severity === "error") tone = "error";
    else if (tone === "muted") tone = "warning";
  }
  return count > 0 ? { count, tone } : null;
}

// --- One screen's issues -----------------------------------------------------

interface HealthLike {
  source: string;
  type: string;
  message: string;
}

interface QueueLike {
  id: number;
  severity: IssueSeverity | null;
  statusLabel: string;
}

export function healthSeverity(issue: { type: string }): IssueSeverity {
  return issue.type === "error" ? "error" : "warning";
}

function worst(severities: readonly IssueSeverity[]): IssueSeverity {
  return severities.includes("error") ? "error" : "warning";
}

export interface IssueGroupView<T> {
  kind: IssueBannerKind;
  // Everything reported, for the sheet.
  all: T[];
  // Not hidden one by one.
  shown: T[];
  // Hidden one by one.
  hiddenOne: T[];
  // Where `shown` goes. null when nothing is shown.
  placement: IssuePlacement | null;
  severity: IssueSeverity | null;
  hiddenSeverities: IssueSeverity[];
  // The banner itself was hidden (not set to Icon in settings).
  bannerHidden: boolean;
  // Keys of `shown`, for a "until something changes" hide.
  keys: string[];
}

export interface IssueView<H extends HealthLike, Q extends QueueLike> {
  health: IssueGroupView<H> | null;
  queue: IssueGroupView<Q> | null;
  // In display order: health, then queue.
  banners: { kind: IssueBannerKind; count: number; severity: IssueSeverity }[];
  // Everything already under the header icon. Banners scrolled out of view are
  // added by the screen, which knows the scroll position.
  iconEntries: HeaderIconEntry[];
}

/**
 * Sorts one screen's health and queue issues into banners and the header
 * icon, from the settings and the hide rules. `health`/`queue` are null where
 * the screen has no such list (Bindery has no health checks, Prowlarr no
 * queue).
 */
export function buildIssueView<H extends HealthLike, Q extends QueueLike>(args: {
  instanceId: string | null;
  settings: ResolvedIssueSettings;
  rules: Record<string, HideRule>;
  now: number;
  health: H[] | null;
  queue: Q[] | null;
}): IssueView<H, Q> {
  const { instanceId, settings, rules, now } = args;

  const group = <T,>(
    kind: IssueBannerKind,
    all: T[],
    keyOf: (t: T) => string,
    severityOf: (t: T) => IssueSeverity,
    hiddenOne: (t: T, all: T[]) => boolean,
  ): IssueGroupView<T> => {
    const hidden = all.filter((t) => hiddenOne(t, all));
    const shown = all.filter((t) => !hidden.includes(t));
    const keys = shown.map(keyOf);
    const bannerHidden =
      instanceId != null && shown.length > 0
        ? isHideActive(rules[bannerRuleId(instanceId, kind)], keys, now)
        : false;
    const severity = shown.length > 0 ? worst(shown.map(severityOf)) : null;
    return {
      kind,
      all,
      shown,
      hiddenOne: hidden,
      placement: severity
        ? issuePlacement({
            mode: settings[kind],
            warningsAsIcon: settings.warningsAsIcon,
            severity,
            hidden: bannerHidden,
          })
        : null,
      severity,
      hiddenSeverities: hidden.map(severityOf),
      bannerHidden,
      keys,
    };
  };

  const health = args.health
    ? group(
        "health",
        args.health.filter((i) => i.type !== "ok"),
        healthIssueKey,
        healthSeverity,
        (issue, all) => {
          if (instanceId == null) return false;
          const sameSource = all.filter((i) => i.source === issue.source).map(healthIssueKey);
          return isHideActive(rules[checkRuleId(instanceId, issue.source)], sameSource, now);
        },
      )
    : null;
  const queue = args.queue
    ? group(
        "queue",
        args.queue.filter((i) => i.severity !== null),
        queueIssueKey,
        (i) => i.severity ?? "warning",
        (item) =>
          instanceId != null &&
          isHideActive(rules[queueItemRuleId(instanceId, item.id)], [queueIssueKey(item)], now),
      )
    : null;

  const banners: IssueView<H, Q>["banners"] = [];
  const iconEntries: HeaderIconEntry[] = [];
  for (const g of [health, queue] as (IssueGroupView<HealthLike | QueueLike> | null)[]) {
    if (!g) continue;
    // "Off" takes the kind off the screen, issues hidden one by one too.
    if (settings[g.kind] === "off") continue;
    if (g.placement === "banner" && g.severity) {
      banners.push({ kind: g.kind, count: g.shown.length, severity: g.severity });
    } else if (g.placement === "icon" && g.severity) {
      // Closing the banner (or setting the kind to Icon) only moves the issues
      // here; they are still open, so they keep the icon red or amber.
      iconEntries.push({ count: g.shown.length, severity: g.severity, acknowledged: false });
    }
    if (g.hiddenOne.length > 0) {
      iconEntries.push({
        count: g.hiddenOne.length,
        severity: worst(g.hiddenSeverities),
        acknowledged: true,
      });
    }
  }

  return { health, queue, banners, iconEntries };
}
