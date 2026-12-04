import { getJSON, setJSON } from "@/store/storage";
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
