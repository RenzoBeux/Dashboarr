import type { StoredServiceConfig } from "../db/repos/config.js";
import { serviceFetch } from "./http.js";

export interface GlancesCpu {
  total: number;
}

export interface GlancesMem {
  percent: number;
}

export interface GlancesFsItem {
  mnt_point: string;
  percent: number;
}

export function getGlancesCpu(config: StoredServiceConfig): Promise<GlancesCpu> {
  return serviceFetch<GlancesCpu>(config, "/cpu");
}

export function getGlancesMem(config: StoredServiceConfig): Promise<GlancesMem> {
  return serviceFetch<GlancesMem>(config, "/mem");
}

export async function getGlancesFs(config: StoredServiceConfig): Promise<GlancesFsItem[]> {
  // Glances 5 wraps the list in `data`, and answers `200 null` until the
  // plugin's first update after startup.
  const payload = await serviceFetch<GlancesFsItem[] | { data?: GlancesFsItem[] } | null>(config, "/fs");
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload?.data) ? payload.data : [];
}
