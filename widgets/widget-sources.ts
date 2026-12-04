import { deleteKey, getJSON, getString, setJSON } from "@/store/storage";
import type { InstanceBindingValue } from "@/components/dashboard/widget-settings/instance-picker-row";

type WidgetSource = "sonarr" | "radarr";
export type WidgetSources = Record<WidgetSource, InstanceBindingValue>;

const SOURCES_KEY = "widget.calendar.sources";
const listeners = new Set<() => void>();

export function getWidgetSources(): WidgetSources {
  const stored = getJSON<Partial<WidgetSources>>(SOURCES_KEY);
  return { sonarr: stored?.sonarr ?? "all", radarr: stored?.radarr ?? "all" };
}

export function setWidgetSource(kind: WidgetSource, selection: InstanceBindingValue): WidgetSources {
  const next = { ...getWidgetSources(), [kind]: selection };
  setJSON(SOURCES_KEY, next);
  for (const listener of listeners) listener();
  return next;
}

export function subscribeToWidgetSources(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function discardLegacyWidgetAgenda(): void {
  const key = "widget.calendar.lastAgenda";
  if (getString(key) !== undefined) deleteKey(key);
}

export function reconcileWidgetSources(
  instances: Record<WidgetSource, readonly { id: string }[]>,
): void {
  const previous = getWidgetSources();
  const next = { ...previous };
  for (const kind of ["sonarr", "radarr"] as const) {
    const selection = previous[kind];
    if (selection === "all") continue;
    const knownIds = new Set(instances[kind].map(({ id }) => id));
    const remaining = selection.filter((id) => knownIds.has(id));
    // Keep an empty explicit selection until the user picks new sources.
    if (remaining.length !== selection.length) next[kind] = remaining;
  }
  if (next.sonarr === previous.sonarr && next.radarr === previous.radarr) return;
  setJSON(SOURCES_KEY, next);
  for (const listener of listeners) listener();
}
