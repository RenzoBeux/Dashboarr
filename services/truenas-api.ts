import { resolveReachableUrl } from "@/lib/http-client";
import { readTrueNasOverview, type TrueNasOverview } from "@/lib/truenas-rpc";
import { useConfigStore } from "@/store/config-store";

const DEMO_OVERVIEW: TrueNasOverview = {
  system: {
    hostname: "Storage server",
    version: "TrueNAS 25.04",
    uptime: "4 days",
    model: "AMD Ryzen 5 5600G",
    memory: 32 * 1024 ** 3,
  },
  pools: [{
    id: 1,
    name: "tank",
    status: "ONLINE",
    warning: false,
    size: 16 * 1024 ** 4,
    allocated: 9 * 1024 ** 4,
    free: 7 * 1024 ** 4,
  }],
};

export async function getTrueNasOverview(instanceId?: string): Promise<TrueNasOverview> {
  const store = useConfigStore.getState();
  if (store.demoMode) return DEMO_OVERVIEW;

  const id = instanceId ?? store.getActiveInstanceId("truenas");
  if (!id) throw new Error("No TrueNAS server configured.");

  const url = resolveReachableUrl("truenas", id);
  if (!url) throw new Error("No TrueNAS URL configured for this network.");

  const { username = "", apiKey = "" } = store.instanceSecrets[id] ?? {};
  return readTrueNasOverview(url, username, apiKey, store.getMergedHeaders("truenas", id));
}
