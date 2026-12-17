import { create } from "zustand";
import { getJSON, setJSON } from "@/store/storage";
import { isHideExpired, isQueueItemRuleId, type HideRule } from "@/lib/issue-hide";

const STORAGE_KEY = "ui.issueHide";

// What the user hid on the *arr screens: whole banners (`<instance>:health`,
// `<instance>:queue`), single health checks (`<instance>:health:<source>`) and
// single stuck grabs (`<instance>:queue:<id>`).
// On this phone only, like the other display preferences: backups don't carry
// it. Hiding a whole banner for good is not stored here; it sets the instance's
// issue banner override to Icon (config-store), so settings stay the one place
// that says "never show this as a banner".
interface IssueHidePrefs {
  rules: Record<string, HideRule>;
}

interface IssueHideStore extends IssueHidePrefs {
  hydrate: () => void;
  hide: (id: string, rule: HideRule) => void;
  show: (id: string) => void;
  // Drops every rule of a removed instance.
  forgetInstance: (instanceId: string) => void;
}

function isRule(v: unknown): v is HideRule {
  if (!v || typeof v !== "object") return false;
  const until = (v as { until?: unknown }).until;
  if (until === "always") return true;
  if (typeof until === "number") return Number.isFinite(until);
  if (until === "change") {
    const keys = (v as { keys?: unknown }).keys;
    return Array.isArray(keys) && keys.every((k) => typeof k === "string");
  }
  return false;
}

// A download that left the queue leaves its rule behind. A queue read can come
// back without it for a moment (the service restarted), so that is no reason to
// drop the rule; only the oldest ones go, once there are this many.
const MAX_QUEUE_ITEM_RULES = 50;

function capQueueItemRules(rules: Record<string, HideRule>): Record<string, HideRule> {
  const ids = Object.keys(rules).filter(isQueueItemRuleId);
  const kept = { ...rules };
  for (const id of ids.slice(0, Math.max(0, ids.length - MAX_QUEUE_ITEM_RULES))) delete kept[id];
  return kept;
}

function persist(rules: Record<string, HideRule>) {
  setJSON(STORAGE_KEY, { rules });
}

export const useIssueHideStore = create<IssueHideStore>((set, get) => ({
  rules: {},

  // Reads from the storage cache, populated by useConfigStore.hydrate(). Must
  // be called after that. Lapsed 24-hour rules are dropped here.
  hydrate: () => {
    const stored = getJSON<Partial<IssueHidePrefs>>(STORAGE_KEY);
    const rules: Record<string, HideRule> = {};
    const now = Date.now();
    let dropped = false;
    if (stored?.rules && typeof stored.rules === "object") {
      for (const [id, rule] of Object.entries(stored.rules)) {
        if (isRule(rule) && !isHideExpired(rule, now)) rules[id] = rule;
        else dropped = true;
      }
    }
    set({ rules });
    if (dropped) persist(rules);
  },

  hide: (id, rule) => {
    const rules = capQueueItemRules({ ...get().rules, [id]: rule });
    set({ rules });
    persist(rules);
  },

  show: (id) => {
    if (!(id in get().rules)) return;
    const { [id]: _drop, ...rules } = get().rules;
    set({ rules });
    persist(rules);
  },

  forgetInstance: (instanceId) => {
    const prefix = `${instanceId}:`;
    const current = get().rules;
    const rules: Record<string, HideRule> = {};
    for (const [id, rule] of Object.entries(current)) {
      if (!id.startsWith(prefix)) rules[id] = rule;
    }
    if (Object.keys(rules).length === Object.keys(current).length) return;
    set({ rules });
    persist(rules);
  },
}));

/** The health checks hidden on one instance, or every instance. */
export function hiddenChecks(
  rules: Record<string, HideRule>,
  instanceId?: string,
): { id: string; instanceId: string; source: string; rule: HideRule }[] {
  const out: { id: string; instanceId: string; source: string; rule: HideRule }[] = [];
  for (const [id, rule] of Object.entries(rules)) {
    const m = /^([^:]+):health:(.+)$/.exec(id);
    if (!m) continue;
    if (instanceId && m[1] !== instanceId) continue;
    out.push({ id, instanceId: m[1]!, source: m[2]!, rule });
  }
  return out;
}

/** "Always", "Until it changes", "Until 21:44" or "Until tomorrow, 21:44". */
export function describeHideRule(rule: HideRule, now: Date = new Date()): string {
  if (rule.until === "always") return "Always";
  if (rule.until === "change") return "Until it changes";
  const until = new Date(rule.until);
  const time = until.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return until.getDate() === now.getDate() && until.getMonth() === now.getMonth()
    ? `Until ${time}`
    : `Until tomorrow, ${time}`;
}
