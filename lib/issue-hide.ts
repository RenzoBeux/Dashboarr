import type {
  IssueBannerDisplay,
  IssueBannerKind,
  IssueBannerMode,
  IssueBannerSettings,
} from "@/lib/config-types";

// Where the health and queue issues of an *arr screen show, and what hiding one
// means. Pure: the saved rules live in store/issue-hide-store.ts, the screen
// wiring in components/services/arr-issues.tsx. Hiding only takes an issue out
// of the banners: it stays listed, and counted, under the header's issues icon.

export type IssueSeverity = "warning" | "error";

// "change": until an issue appears that wasn't there when it was hidden.
// "day": for 24 hours. "always": until shown again.
export type HideChoice = "change" | "day" | "always";

export type HideRule =
  | { until: "change"; keys: string[] }
  | { until: "always" }
  // Epoch ms when the rule lapses.
  | { until: number };

export const DAY_MS = 24 * 60 * 60 * 1000;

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

// Identifies an issue for a "change" rule. A new message or severity counts as
// a new issue, so a warning that turns into an error brings its banner back.
export function healthIssueKey(issue: HealthLike): string {
  return `${issue.source}|${issue.type}|${issue.message}`;
}

export function queueIssueKey(item: QueueLike): string {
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

/** Whether a rule still hides the issues currently reported under `keys`. */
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

/** The global settings with one instance's overrides applied. */
export function resolveIssueSettings(
  settings: IssueBannerSettings,
  instanceId: string | null | undefined,
): IssueBannerDisplay {
  const o = instanceId ? settings.perInstance?.[instanceId] : undefined;
  return {
    health: o?.health ?? settings.health,
    queue: o?.queue ?? settings.queue,
    warningsAsIcon: o?.warningsAsIcon ?? settings.warningsAsIcon,
  };
}

/**
 * Where one kind's issues go: the header icon when the banner is hidden or set
 * to Icon, or for a warning while "warnings as an icon only" is on.
 */
export function issuePlacement(args: {
  mode: Exclude<IssueBannerMode, "off">;
  warningsAsIcon: boolean;
  severity: IssueSeverity;
  hidden: boolean;
}): "banner" | "icon" {
  if (args.mode === "icon" || args.hidden) return "icon";
  if (args.warningsAsIcon && args.severity === "warning") return "icon";
  return "banner";
}

/** A number of issues under the header icon, and the icon as a whole. */
export interface HeaderIconState {
  count: number;
  // "muted" (grey): hidden one by one. Everything else is still open: a closed
  // banner, a kind set to Icon, banners scrolled out of view.
  tone: IssueSeverity | "muted";
}

/** Adds the entries up, with the worst tone. null when there are none. */
export function headerIconState(
  entries: readonly HeaderIconState[],
): HeaderIconState | null {
  if (entries.length === 0) return null;
  const tones = entries.map((e) => e.tone);
  return {
    count: entries.reduce((n, e) => n + e.count, 0),
    tone: (["error", "warning"] as const).find((t) => tones.includes(t)) ?? "muted",
  };
}

// --- One screen's issues -----------------------------------------------------

export function healthSeverity(issue: { type: string }): IssueSeverity {
  return issue.type === "error" ? "error" : "warning";
}

export interface IssueGroupView<T> {
  shown: T[];
  // Hidden one by one.
  hidden: T[];
  // Keys of `shown`, for a "change" rule.
  keys: string[];
}

export interface IssueView<H extends HealthLike, Q extends QueueLike> {
  health: IssueGroupView<H> | null;
  queue: IssueGroupView<Q> | null;
  // In display order: health, then queue.
  banners: { kind: IssueBannerKind; count: number; severity: IssueSeverity }[];
  // Already under the header icon. The screen adds banners scrolled out of view.
  iconEntries: HeaderIconState[];
}

/**
 * Sorts one screen's health and queue issues into banners and the header
 * icon, from the settings and the hide rules. `health`/`queue` are null where
 * the screen has no such list (Bindery has no health checks, Prowlarr no
 * queue). A kind set to Off comes back as null too.
 */
export function buildIssueView<H extends HealthLike, Q extends QueueLike>(args: {
  instanceId: string | null;
  settings: IssueBannerDisplay;
  rules: Record<string, HideRule>;
  now: number;
  health: H[] | null;
  queue: Q[] | null;
}): IssueView<H, Q> {
  const { instanceId, settings, rules, now } = args;
  const banners: IssueView<H, Q>["banners"] = [];
  const iconEntries: HeaderIconState[] = [];
  const isHidden = (id: (instance: string) => string, keys: string[]) =>
    instanceId != null && isHideActive(rules[id(instanceId)], keys, now);

  const group = <T,>(
    kind: IssueBannerKind,
    all: T[],
    keyOf: (t: T) => string,
    severityOf: (t: T) => IssueSeverity,
    isHiddenOne: (t: T) => boolean,
  ): IssueGroupView<T> | null => {
    const mode = settings[kind];
    if (mode === "off") return null;
    const hidden = all.filter(isHiddenOne);
    const shown = all.filter((t) => !hidden.includes(t));
    const keys = shown.map(keyOf);
    if (shown.length > 0) {
      const severity = shown.some((t) => severityOf(t) === "error") ? "error" : "warning";
      const placement = issuePlacement({
        mode,
        warningsAsIcon: settings.warningsAsIcon,
        severity,
        hidden: isHidden((id) => bannerRuleId(id, kind), keys),
      });
      if (placement === "banner") banners.push({ kind, count: shown.length, severity });
      else iconEntries.push({ count: shown.length, tone: severity });
    }
    if (hidden.length > 0) iconEntries.push({ count: hidden.length, tone: "muted" });
    return { shown, hidden, keys };
  };

  const healthIssues = args.health?.filter((i) => i.type !== "ok");
  const health = healthIssues
    ? group("health", healthIssues, healthIssueKey, healthSeverity, ({ source }) =>
        isHidden(
          (id) => checkRuleId(id, source),
          healthIssues.filter((i) => i.source === source).map(healthIssueKey),
        ),
      )
    : null;
  const queue = args.queue
    ? group(
        "queue",
        args.queue.filter((i) => i.severity !== null),
        queueIssueKey,
        (i) => i.severity ?? "warning",
        (item) => isHidden((id) => queueItemRuleId(id, item.id), [queueIssueKey(item)]),
      )
    : null;

  return { health, queue, banners, iconEntries };
}
