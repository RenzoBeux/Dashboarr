// Mock native storage before importing — glances-api pulls in http-client →
// config-store → AsyncStorage/SecureStore at module load. The functions under
// test are pure. Same shims as the other unit tests.
jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => {}),
    removeItem: jest.fn(async () => {}),
    getAllKeys: jest.fn(async () => []),
    multiGet: jest.fn(async () => []),
    multiSet: jest.fn(async () => {}),
    multiRemove: jest.fn(async () => {}),
  },
}));
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

jest.mock("@/lib/http-client", () => ({
  ...jest.requireActual("@/lib/http-client"),
  serviceRequest: jest.fn(),
}));

import { HttpError, serviceRequest } from "@/lib/http-client";
import {
  cpuTemperature,
  getContainers,
  getDiskIO,
  getFs,
  getGpu,
  getNet,
  getPerCpu,
  getTemperatures,
  temperatureLevel,
  diskIoRateMap,
  isVirtualInterface,
  normalizeDeviceName,
  rankedInterfaces,
  selectInterfaces,
  NETWORK_INTERFACES_ALL,
} from "@/services/glances-api";
import type { GlancesDiskIOItem, GlancesNetItem } from "@/lib/types";

describe("Glances v5 payloads", () => {
  it("unwraps the collections used by the screen and dashboard", async () => {
    const volumes = [
      { mnt_point: "/", fs_type: "ext4" },
      { mnt_point: "/run", fs_type: "tmpfs" },
    ];
    const cores = [{ cpu_number: 0, total: 12 }];
    const gpu = [{ gpu_id: "intel0", temperature: 46 }];
    const containers = [{ id: "nginx", name: "nginx", status: "running" }];
    const temperatures = [{ label: "CPU", value: 45, type: "temperature_core", unit: "C" }];
    const request = jest.mocked(serviceRequest);
    for (const data of [volumes, cores, gpu, containers, temperatures]) {
      request.mockResolvedValueOnce({ data, time_since_update: 2 });
    }

    await expect(getFs()).resolves.toEqual([volumes[0]]);
    await expect(getPerCpu()).resolves.toEqual(cores);
    await expect(getGpu()).resolves.toEqual(gpu);
    await expect(getContainers()).resolves.toEqual(containers);
    await expect(getTemperatures()).resolves.toEqual(temperatures);
  });

  it("uses v5 throughput without dividing by the sample interval again", async () => {
    const request = jest.mocked(serviceRequest);
    request.mockResolvedValueOnce({
      data: [{ disk_name: "sda", read_bytes: 500, write_bytes: 300, read_count: 2, write_count: 1 }],
      time_since_update: 2,
    });
    request.mockResolvedValueOnce({
      data: [{ interface_name: "eth0", is_up: true, bytes_recv: 400, bytes_sent: 200 }],
      time_since_update: 2,
    });

    const disks = await getDiskIO();
    expect(diskIoRateMap(disks).get("sda")).toEqual({ read: 500, write: 300 });
    expect(disks[0]).toMatchObject({ read_bytes: 1000, write_bytes: 600, time_since_update: 2 });
    expect(rankedInterfaces(await getNet())).toMatchObject([{ rx: 400, tx: 200 }]);
  });

  it("treats a plugin that has not updated since startup as empty", async () => {
    const request = jest.mocked(serviceRequest);
    const collections = [getFs, getPerCpu, getGpu, getContainers, getTemperatures, getDiskIO, getNet];
    collections.forEach(() => request.mockResolvedValueOnce(null));

    for (const get of collections) await expect(get()).resolves.toEqual([]);
  });
});

function iface(
  interface_name: string,
  rx: number,
  tx: number,
  is_up = true,
): GlancesNetItem {
  return {
    interface_name,
    is_up,
    bytes_recv: rx,
    bytes_sent: tx,
    bytes_recv_rate_per_sec: rx,
    bytes_sent_rate_per_sec: tx,
    time_since_update: 1,
  };
}

describe("isVirtualInterface", () => {
  it.each([
    "docker0",
    "docker_gwbridge",
    "br-1a2b3c4d5e6f",
    "veth9a1b2c",
    "virbr0",
    "vnet0",
    "vmnet1",
    "cni0",
    "flannel.1",
    "cali1234567",
    "cilium_host",
    "weave",
    "kube-bridge",
    "nerdctl0",
  ])("treats %s as virtual", (name) => {
    expect(isVirtualInterface(name)).toBe(true);
  });

  it.each([
    "eth0",
    "eno1",
    "enp3s0",
    "ens18",
    "wlan0",
    "wlp2s0",
    "wg0", // WireGuard VPN — a real connection, not virtual
    "tailscale0",
    "tun0",
    "ppp0",
    "br0", // a plain bridge (no Docker hash) is a real interface
    "bond0",
    "team0",
  ])("treats %s as real", (name) => {
    expect(isVirtualInterface(name)).toBe(false);
  });
});

describe("rankedInterfaces", () => {
  it("excludes loopback, puts physical before virtual, sorts by throughput within group", () => {
    const ranked = rankedInterfaces([
      iface("lo", 9_000_000, 9_000_000),
      iface("docker0", 500_000, 500_000),
      iface("veth9a1b", 10, 10),
      iface("eth0", 1_000_000, 100_000),
      iface("wg0", 2_000_000, 2_000_000),
    ]);
    expect(ranked.map((i) => i.interface_name)).toEqual([
      "wg0", // physical, busiest
      "eth0", // physical
      "docker0", // virtual, busiest
      "veth9a1b", // virtual
    ]);
  });

  it("drops interfaces that are explicitly down", () => {
    const ranked = rankedInterfaces([
      iface("eth0", 100, 100, false),
      iface("eth1", 100, 100, true),
    ]);
    expect(ranked.map((i) => i.interface_name)).toEqual(["eth1"]);
  });

  it("computes rx/tx, preferring the server-supplied rate", () => {
    const [eth0] = rankedInterfaces([iface("eth0", 4096, 2048)]);
    expect(eth0.rx).toBe(4096);
    expect(eth0.tx).toBe(2048);
  });

  it("falls back to delta / time_since_update when no rate field is present", () => {
    const [eth0] = rankedInterfaces([
      {
        interface_name: "eth0",
        is_up: true,
        bytes_recv: 8000,
        bytes_sent: 4000,
        time_since_update: 2,
      },
    ]);
    expect(eth0.rx).toBe(4000);
    expect(eth0.tx).toBe(2000);
  });
});

describe("selectInterfaces", () => {
  const net = [
    iface("eth0", 1_000_000, 100_000),
    iface("wg0", 0, 0), // idle physical
    iface("docker0", 500_000, 500_000),
    iface("lo", 9_000_000, 9_000_000),
  ];

  it("returns [] for missing data", () => {
    expect(selectInterfaces(undefined, NETWORK_INTERFACES_ALL)).toEqual([]);
  });

  it("'all' excludes virtual and loopback", () => {
    const names = selectInterfaces(net, NETWORK_INTERFACES_ALL).map(
      (i) => i.interface_name,
    );
    expect(names).toEqual(["eth0", "wg0"]);
    expect(names).not.toContain("docker0");
    expect(names).not.toContain("lo");
  });

  it("'all' with activeOnly also drops idle interfaces", () => {
    const names = selectInterfaces(net, NETWORK_INTERFACES_ALL, {
      activeOnly: true,
    }).map((i) => i.interface_name);
    expect(names).toEqual(["eth0"]); // wg0 is idle
  });

  it("an explicit list returns exactly those, including virtual ones", () => {
    const names = selectInterfaces(net, ["docker0", "eth0"]).map(
      (i) => i.interface_name,
    );
    expect(names.sort()).toEqual(["docker0", "eth0"]);
  });

  it("an explicit list never matches loopback even if named", () => {
    // rankedInterfaces already strips loopback, so it can't be selected.
    expect(selectInterfaces(net, ["lo"])).toEqual([]);
  });
});

function diskio(
  disk_name: string,
  overrides: Partial<GlancesDiskIOItem> = {},
): GlancesDiskIOItem {
  return {
    disk_name,
    read_bytes: 0,
    write_bytes: 0,
    read_count: 0,
    write_count: 0,
    time_since_update: 1,
    ...overrides,
  };
}

describe("normalizeDeviceName", () => {
  it("strips a /dev/ prefix and surrounding whitespace", () => {
    expect(normalizeDeviceName("/dev/sda")).toBe("sda");
    expect(normalizeDeviceName("  sdd  ")).toBe("sdd");
  });

  it("never strips trailing digits — they are part of the identity", () => {
    expect(normalizeDeviceName("nvme0n1")).toBe("nvme0n1");
    expect(normalizeDeviceName("md1")).toBe("md1");
    expect(normalizeDeviceName("dm-0")).toBe("dm-0");
  });
});

describe("diskIoRateMap", () => {
  it("returns an empty map for undefined or empty input", () => {
    expect(diskIoRateMap(undefined).size).toBe(0);
    expect(diskIoRateMap([]).size).toBe(0);
  });

  it("divides the delta by the interval", () => {
    const rates = diskIoRateMap([
      diskio("sdb", { read_bytes: 20971520, write_bytes: 8388608, time_since_update: 2 }),
    ]);
    expect(rates.get("sdb")).toEqual({ read: 10485760, write: 4194304 });
  });

  it("divides exactly on a non-integer interval", () => {
    const rates = diskIoRateMap([
      diskio("sdb", { read_bytes: 502, time_since_update: 5.02 }),
    ]);
    expect(rates.get("sdb")!.read).toBeCloseTo(100, 10);
  });

  it("prefers Glances' pre-computed per-second rate over the delta", () => {
    const rates = diskIoRateMap([
      diskio("sdd", {
        read_bytes: 1000,
        write_bytes: 1000,
        time_since_update: 1,
        read_bytes_rate_per_sec: 42,
        write_bytes_rate_per_sec: 7,
      }),
    ]);
    expect(rates.get("sdd")).toEqual({ read: 42, write: 7 });
  });

  it("falls back to the delta when the pre-computed rate is null or not finite", () => {
    const rates = diskIoRateMap([
      diskio("sdd", {
        read_bytes: 400,
        write_bytes: 200,
        time_since_update: 2,
        read_bytes_rate_per_sec: null,
        write_bytes_rate_per_sec: NaN,
      }),
    ]);
    expect(rates.get("sdd")).toEqual({ read: 200, write: 100 });
  });

  it("yields 0 rather than Infinity or NaN for a zero, negative or missing interval", () => {
    const items = [
      diskio("a", { read_bytes: 100, time_since_update: 0 }),
      diskio("b", { read_bytes: 100, time_since_update: -1 }),
      diskio("c", { read_bytes: 100, time_since_update: undefined as unknown as number }),
    ];
    for (const [name, rate] of diskIoRateMap(items)) {
      expect(rate).toEqual({ read: 0, write: 0 });
      expect(Number.isFinite(rate.read)).toBe(true);
      expect(name).toBeTruthy();
    }
  });

  it("clamps a negative delta to 0 (counter reset across a Glances restart)", () => {
    const rates = diskIoRateMap([
      diskio("sdb", { read_bytes: -4096, write_bytes: -1, time_since_update: 1 }),
    ]);
    expect(rates.get("sdb")).toEqual({ read: 0, write: 0 });
  });

  it("keys by the normalized device name", () => {
    const rates = diskIoRateMap([diskio("/dev/sda", { read_bytes: 512 })]);
    expect(rates.has("sda")).toBe(true);
    expect(rates.has("/dev/sda")).toBe(false);
  });

  it("skips entries with a blank device name", () => {
    expect(diskIoRateMap([diskio(""), diskio("   ")]).size).toBe(0);
  });

  it("keeps partitions under their own name and never folds them into the whole disk", () => {
    // psutil reports both at perdisk=true, and the whole-disk line in
    // /proc/diskstats already aggregates its partitions — so looking up "sdd"
    // must return the whole disk, untouched by sdd1.
    const rates = diskIoRateMap([
      diskio("sdd", { read_bytes: 1000, time_since_update: 1 }),
      diskio("sdd1", { read_bytes: 900, time_since_update: 1 }),
      diskio("nvme0n1", { read_bytes: 300, time_since_update: 1 }),
      diskio("nvme0n1p1", { read_bytes: 250, time_since_update: 1 }),
    ]);
    expect(rates.get("sdd")!.read).toBe(1000);
    expect(rates.get("sdd1")!.read).toBe(900);
    expect(rates.get("nvme0n1")!.read).toBe(300);
  });

  it("creates no parent key for devices whose trailing digits are identity", () => {
    const rates = diskIoRateMap([diskio("md1"), diskio("dm-0"), diskio("zd16")]);
    expect([...rates.keys()].sort()).toEqual(["dm-0", "md1", "zd16"]);
  });
});


describe("Glances temperatures", () => {
  const request = jest.mocked(serviceRequest);

  it("requests sensors from the instance and keeps only usable temperatures", async () => {
    const cpu = { type: "temperature_core", unit: "C", label: "Package id 0", value: 45 };
    const drive = { type: "temperature_hdd", unit: "C", label: "sda", value: 25 };
    request.mockResolvedValueOnce([
      cpu,
      drive,
      { type: "fan_speed", unit: "R", label: "fan1", value: 1200 },
      { ...cpu, value: null },
      { ...cpu, label: "" },
    ]);
    await expect(getTemperatures("server-2")).resolves.toEqual([cpu, drive]);
    expect(request).toHaveBeenLastCalledWith("glances", "/sensors", { instanceId: "server-2" });
  });

  it("treats an unavailable plugin as empty and propagates other errors", async () => {
    request.mockRejectedValueOnce(new HttpError(404, "Not found", "http://glances/sensors"));
    await expect(getTemperatures()).resolves.toEqual([]);
    const error = new HttpError(401, "Unauthorized", "http://glances/sensors");
    request.mockRejectedValueOnce(error);
    await expect(getTemperatures()).rejects.toBe(error);
  });

  it("prefers a package temperature and otherwise chooses the hottest CPU core", () => {
    const core0 = { label: "Core 0", value: 45 };
    const core1 = { label: "Core 1", value: 50 };
    const drive = { label: "Composite", value: 60 };
    const cpu = { label: "Package id 0", value: 44 };
    expect(cpuTemperature([core0, core1, drive, cpu])).toBe(cpu);
    expect(cpuTemperature([core0, core1, drive])).toBe(core1);
    expect(cpuTemperature([drive])).toBeUndefined();
  });

  it("uses hardware thresholds when present", () => {
    expect(temperatureLevel({ label: "CPU", value: 20, warning: 0 })).toBe("normal");
    expect(temperatureLevel({ label: "CPU", value: 85, warning: 80, critical: 100 })).toBe("warning");
    expect(temperatureLevel({ label: "CPU", value: 100, warning: 80, critical: 100 })).toBe("critical");
  });
});
