import { serviceRequest, HttpError } from "@/lib/http-client";
import type {
  GlancesCpu,
  GlancesMem,
  GlancesFsItem,
  GlancesPerCpuItem,
  GlancesLoad,
  GlancesDiskIOItem,
  GlancesGpuItem,
  GlancesContainerItem,
  GlancesNetItem,
  GlancesTemperature,
} from "@/lib/types";

// Per-instance routing: every function takes an optional `instanceId`.

// Glances 4 returns a bare array. Glances 5 wraps it with the sample interval,
// and answers `200 null` for a plugin that has not updated since startup.
interface GlancesCollection<T> {
  data: T[];
  time_since_update: number;
}

async function getCollection<T>(path: string, instanceId?: string): Promise<T[]> {
  const payload = await serviceRequest<T[] | GlancesCollection<T>>("glances", path, { instanceId });
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload?.data) ? payload.data : [];
}

export function getCpu(instanceId?: string): Promise<GlancesCpu> {
  return serviceRequest<GlancesCpu>("glances", "/cpu", { instanceId });
}

export function getPerCpu(instanceId?: string): Promise<GlancesPerCpuItem[]> {
  return getCollection<GlancesPerCpuItem>("/percpu", instanceId);
}

export function getLoad(instanceId?: string): Promise<GlancesLoad> {
  return serviceRequest<GlancesLoad>("glances", "/load", { instanceId });
}

export function getMem(instanceId?: string): Promise<GlancesMem> {
  return serviceRequest<GlancesMem>("glances", "/mem", { instanceId });
}

const VIRTUAL_FS_TYPES = new Set([
  "tmpfs", "proc", "sysfs", "devtmpfs", "devpts", "cgroup", "cgroup2",
  "pstore", "debugfs", "tracefs", "securityfs", "fusectl", "hugetlbfs",
  "mqueue", "configfs", "overlay", "aufs", "nsfs", "ramfs", "squashfs",
  "fuse.lxcfs", "fuse.gvfsd-fuse",
]);

const SYSTEM_PREFIXES = [
  "/etc/", "/usr/", "/bin/", "/sbin/", "/lib", "/proc/",
  "/sys/", "/dev/", "/run/", "/tmp/",
  "/host/boot",
];

export function isRealDisk(item: GlancesFsItem): boolean {
  if (VIRTUAL_FS_TYPES.has(item.fs_type)) return false;
  const basename = item.mnt_point.split("/").pop() ?? "";
  if (basename.includes(".")) return false;
  if (SYSTEM_PREFIXES.some((p) => item.mnt_point.startsWith(p))) return false;
  return true;
}

export async function getFs(instanceId?: string): Promise<GlancesFsItem[]> {
  const all = await getCollection<GlancesFsItem>("/fs", instanceId);
  return all.filter(isRealDisk);
}

export async function getDiskIO(instanceId?: string): Promise<GlancesDiskIOItem[]> {
  type DiskRate = Omit<GlancesDiskIOItem, "time_since_update">;
  const payload = await serviceRequest<GlancesDiskIOItem[] | GlancesCollection<DiskRate>>(
    "glances", "/diskio", { instanceId },
  );
  if (Array.isArray(payload)) return payload;
  // v5 answers `200 null` until the plugin's first update after startup.
  if (!Array.isArray(payload?.data)) return [];

  // In v5 the byte and operation counters are already per second. Keep the
  // rates and restore the sample deltas used by the disk I/O rows.
  const interval = payload.time_since_update;
  return payload.data.map((disk) => ({
    ...disk,
    time_since_update: interval,
    read_bytes_rate_per_sec: disk.read_bytes,
    write_bytes_rate_per_sec: disk.write_bytes,
    read_bytes: disk.read_bytes * interval,
    write_bytes: disk.write_bytes * interval,
    read_count: disk.read_count * interval,
    write_count: disk.write_count * interval,
  }));
}

export async function getNet(instanceId?: string): Promise<GlancesNetItem[]> {
  type NetworkRate = Omit<GlancesNetItem, "time_since_update"> & {
    bytes_speed_rate_per_sec?: number;
  };
  const payload = await serviceRequest<GlancesNetItem[] | GlancesCollection<NetworkRate>>(
    "glances", "/network", { instanceId },
  );
  if (Array.isArray(payload)) return payload;
  if (!Array.isArray(payload?.data)) return [];

  const interval = payload.time_since_update;
  return payload.data.map((net) => ({
    ...net,
    time_since_update: interval,
    bytes_recv_rate_per_sec: net.bytes_recv,
    bytes_sent_rate_per_sec: net.bytes_sent,
    bytes_recv: net.bytes_recv * interval,
    bytes_sent: net.bytes_sent * interval,
    speed: net.bytes_speed_rate_per_sec === undefined
      ? undefined
      : net.bytes_speed_rate_per_sec * 8,
  }));
}

// Loopback carries local inter-service traffic, not the server's actual
// connection — hide it from network views (the analog of isRealDisk).
export function isLoopbackInterface(name: string): boolean {
  const n = name.toLowerCase();
  return n === "lo" || n === "lo0" || n.startsWith("loopback");
}

// Container/virtualization interfaces that are noise when monitoring the
// server's real connection: Docker bridges + veth pairs, libvirt/VMware/KVM
// taps, Kubernetes CNIs. VPN tunnels (wg*, tailscale*, tun*, ppp*) are
// deliberately NOT virtual — users monitor those as genuine connections. A
// plain `br0`/`bond0` is a real bridge/aggregate, so only `br-<id>` (Docker's
// user-network pattern) is matched, not every `br*`.
const VIRTUAL_IFACE_PATTERNS: readonly RegExp[] = [
  /^docker/i, /^br-/i, /^veth/i, /^virbr/i, /^vnet/i, /^vmnet/i,
  /^cni/i, /^flannel/i, /^cali/i, /^cilium/i, /^weave/i, /^kube/i,
  /^nerdctl/i, /^ifb/i, /^dummy/i,
];

export function isVirtualInterface(name: string): boolean {
  return VIRTUAL_IFACE_PATTERNS.some((re) => re.test(name));
}

export interface GlancesNetRate extends GlancesNetItem {
  rx: number; // bytes/sec received
  tx: number; // bytes/sec sent
}

// Prefer Glances' server-computed per-second rate; fall back to the
// delta-over-interval formula the diskio view uses.
function netRxTx(item: GlancesNetItem): { rx: number; tx: number } {
  const rate = (precomputed: number | null | undefined, delta: number): number => {
    if (typeof precomputed === "number" && Number.isFinite(precomputed)) return precomputed;
    return item.time_since_update > 0 ? delta / item.time_since_update : 0;
  };
  return {
    rx: rate(item.bytes_recv_rate_per_sec, item.bytes_recv),
    tx: rate(item.bytes_sent_rate_per_sec, item.bytes_sent),
  };
}

// Up, non-loopback interfaces with computed rx/tx. Physical NICs first, then
// virtual (Docker/veth/…), each group sorted by total throughput descending —
// so the real connection floats to the top above container noise. Shared by the
// Glances screen (shows all) and the widgets (filter/sum by name).
export function rankedInterfaces(items: GlancesNetItem[]): GlancesNetRate[] {
  return items
    .filter((i) => i.is_up !== false && !isLoopbackInterface(i.interface_name))
    .map((i) => ({ ...i, ...netRxTx(i) }))
    .sort((a, b) => {
      const av = isVirtualInterface(a.interface_name) ? 1 : 0;
      const bv = isVirtualInterface(b.interface_name) ? 1 : 0;
      return av - bv || b.rx + b.tx - (a.rx + a.tx);
    });
}

// Widget-side selection of which interfaces to show. The sentinel "all" tracks
// every active, non-loopback interface; an array restricts to those names.
// Stored as a string (not null) so it survives JSON export and auto-includes
// interfaces that appear later. Owned here (the Glances data contract) so both
// the picker UI and the consuming widgets share one source of truth.
export const NETWORK_INTERFACES_ALL = "all" as const;
export type NetworkInterfacesValue = string[] | typeof NETWORK_INTERFACES_ALL;

// Resolve a selection against a live /network payload. The "all" sentinel means
// every real (non-virtual) interface — Docker/veth/bridge interfaces are
// excluded so the common case isn't drowned in container noise; with
// `activeOnly` it further drops idle NICs. An explicit name list is always shown
// verbatim, including virtual ones (the user picked them on purpose) and even
// when momentarily idle.
export function selectInterfaces(
  net: GlancesNetItem[] | undefined,
  selection: NetworkInterfacesValue,
  opts: { activeOnly?: boolean } = {},
): GlancesNetRate[] {
  if (!net) return [];
  const ranked = rankedInterfaces(net);
  if (selection === NETWORK_INTERFACES_ALL) {
    const real = ranked.filter((i) => !isVirtualInterface(i.interface_name));
    return opts.activeOnly ? real.filter((i) => i.rx + i.tx > 0) : real;
  }
  const allowed = new Set(selection);
  return ranked.filter((i) => allowed.has(i.interface_name));
}

export interface DiskIoRate {
  read: number; // bytes/sec read
  write: number; // bytes/sec written
}

// Glances reports device names exactly as psutil's perdisk keys, and unRAID
// reports the same bare kernel names ("sdd", "nvme0n1"), so the two join on
// equality. Only a "/dev/" prefix is stripped — never trailing digits, which
// are part of the identity ("nvme0n1" is not "nvme", "md1" is not "md").
export function normalizeDeviceName(name: string): string {
  return name.trim().replace(/^\/dev\//, "");
}

// Device-keyed read/write rates from a /diskio payload, for callers that need
// to look up one device (the unRAID disk rows) rather than render the list.
//
// Partitions come through as their own entries ("sdd1" next to "sdd") because
// psutil only filters them out when perdisk=false; the whole-disk line in
// /proc/diskstats already aggregates its partitions, so they are simply left
// in the map under their own names and never match a whole-disk lookup.
export function diskIoRateMap(
  items: GlancesDiskIOItem[] | undefined,
): Map<string, DiskIoRate> {
  const map = new Map<string, DiskIoRate>();
  if (!items) return map;
  for (const item of items) {
    const key = normalizeDeviceName(item.disk_name ?? "");
    if (!key) continue;
    map.set(key, {
      read: diskIoRate(item.read_bytes_rate_per_sec, item.read_bytes, item.time_since_update),
      write: diskIoRate(item.write_bytes_rate_per_sec, item.write_bytes, item.time_since_update),
    });
  }
  return map;
}

// Same prefer-precomputed rule as netRxTx, plus a floor at 0: a Glances restart
// resets the counters, which can surface as a negative delta for one sample.
function diskIoRate(
  precomputed: number | null | undefined,
  delta: number,
  interval: number,
): number {
  const raw =
    typeof precomputed === "number" && Number.isFinite(precomputed)
      ? precomputed
      : interval > 0 && Number.isFinite(delta)
        ? delta / interval
        : 0;
  return Number.isFinite(raw) ? Math.max(0, raw) : 0;
}

export async function getGpu(instanceId?: string): Promise<GlancesGpuItem[]> {
  // Hosts without a GPU return an empty list; if the plugin is disabled the
  // endpoint can 404, so swallow that into [] rather than surfacing as error.
  try {
    return await getCollection<GlancesGpuItem>("/gpu", instanceId);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return [];
    throw e;
  }
}

export async function getContainers(instanceId?: string): Promise<GlancesContainerItem[]> {
  // The containers plugin 404s when no engine (Docker/Podman) is installed or
  // the plugin is disabled — treat that as "no containers" rather than error.
  try {
    return await getCollection<GlancesContainerItem>("/containers", instanceId);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return [];
    throw e;
  }
}

export async function getTemperatures(instanceId?: string): Promise<GlancesTemperature[]> {
  try {
    const sensors = await getCollection<{
      type: string;
      unit: string;
      label: string;
      value: number;
      warning?: number | null;
      critical?: number | null;
    } | null>("/sensors", instanceId);
    return sensors.filter((sensor): sensor is NonNullable<typeof sensor> =>
      sensor != null &&
      (sensor.type === "temperature_core" || sensor.type === "temperature_hdd" ||
        sensor.type === "SensorType.CPU_TEMP" || sensor.type === "SensorType.HDD_TEMP") &&
      sensor.unit === "C" &&
      typeof sensor.label === "string" && sensor.label.trim().length > 0 &&
      Number.isFinite(sensor.value),
    );
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return [];
    throw error;
  }
}

export function cpuTemperature(sensors: GlancesTemperature[]): GlancesTemperature | undefined {
  let hottestPackage: GlancesTemperature | undefined;
  let hottestCore: GlancesTemperature | undefined;
  for (const sensor of sensors) {
    if (/^package id\s+\d+$/i.test(sensor.label)) {
      if (!hottestPackage || sensor.value > hottestPackage.value) hottestPackage = sensor;
    } else if (/^(core\s+\d+|cpu|cpu[_ ]thermal(?:\s+\d+)?|tdie|tctl)$/i.test(sensor.label)) {
      if (!hottestCore || sensor.value > hottestCore.value) hottestCore = sensor;
    }
  }
  return hottestPackage ?? hottestCore;
}

export function temperatureLevel({ value, warning, critical }: GlancesTemperature) {
  // Some hardware reports 0 when a threshold isn't available.
  if (typeof critical === "number" && Number.isFinite(critical) && critical > 0 && value >= critical) return "critical";
  if (typeof warning === "number" && Number.isFinite(warning) && warning > 0 && value >= warning) return "warning";
  return "normal";
}
