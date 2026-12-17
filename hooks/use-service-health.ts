import { useMemo } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { checkInstanceHealth, urlBlock } from "@/lib/http-client";
import { createHealthConfirmer } from "@/lib/health-confirm";
import { qbHealthCheck } from "@/services/qbittorrent-api";
import { adguardHealthCheck } from "@/services/adguard-api";
import { useConfigStore } from "@/store/config-store";
import type { ServiceInstance, ServiceSecrets } from "@/store/config-store";
import { SERVICE_IDS, POLLING_INTERVALS, SERVICE_DEFAULTS } from "@/lib/constants";
import type { ServiceId } from "@/lib/constants";
import type {
  HealthStatusKind,
  ServiceHealthStatus,
  ServiceInstanceHealthStatus,
} from "@/lib/types";

// The exact inputs each per-instance probe depends on. `resolveUrl` is
// store.getActiveUrl, which already folds in useRemote + autoSwitchNetwork +
// networkAwayFromHome, so the network flags are passed only to keep them in the
// signature (and as honest deps).
export interface HealthProbeInputs {
  serviceInstances: Record<ServiceId, ServiceInstance[]>;
  instanceSecrets: Record<string, ServiceSecrets>;
  globalCustomHeaders: Record<string, string>;
  autoSwitchNetwork: boolean;
  networkAwayFromHome: boolean;
  // On a LAN link (WiFi or wired Ethernet) or not (null = unknown). Flips the
  // off-WiFi LAN guard in checkInstanceHealth, so re-key the query when it
  // changes (coming back onto the LAN must re-probe the services that were
  // short-circuited offline).
  isOnLan: boolean | null;
  // VPN up/down also flips that guard (a VPN makes LAN URLs reachable off
  // WiFi, #185) — re-key so toggling the tunnel re-probes immediately.
  isVpnActive: boolean;
  // The opt-in gates BOTH the LAN guard's VPN stand-down for the LOCAL URL
  // (checkInstanceHealth — the Remote URL stands down on a live VPN alone, #356)
  // and what `resolveUrl` returns under a VPN, so toggling it changes verdicts
  // even when isVpnActive/networkAwayFromHome haven't settled yet — re-key on it.
  treatVpnAsHome: boolean;
  resolveUrl: (id: ServiceId, instanceId: string) => string;
}

// Hard backstop so a single probe can never stall the whole batch. The internal
// fetch timeouts (8s connection test, 15s qBittorrent) normally bound each
// probe — but only if AbortController actually cancels a stalled TCP connect,
// which it doesn't reliably do on a dead LAN address on Android. This guarantees
// the batch settles even then; the off-WiFi LAN guard makes it rarely matter.
const PROBE_DEADLINE_MS = 18000;

// While a failure waits to be confirmed, check again sooner than the usual
// interval, so a server that is really down still shows within a minute.
const CONFIRM_INTERVAL_MS = 10000;

const confirmer = createHealthConfirmer();

// Resolve to `fallback` if `p` hasn't settled within `ms`. Never rejects, so it
// is safe inside Promise.all without a sibling probe taking the batch down.
function settleWithin<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (v: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    };
    const timer = setTimeout(() => finish(fallback), ms);
    p.then(finish, () => finish(fallback));
  });
}

/**
 * A stable string fingerprint of everything the health probes actually send:
 * each enabled instance's resolved URL, whether it carries credentials, its
 * cert policy, and its merged custom-header names. Folding this into the
 * `useServiceHealth` query key makes React Query refetch whenever any of it
 * changes — most importantly when NetInfo flips the home/away flag (which
 * flips `resolveUrl` from local to remote and back).
 *
 * Before this, the query used a static key with a 30s interval, so a verdict
 * computed before the network settled — e.g. a remote-URL probe fired at cold
 * start while the persisted away flag was still stale-true — stayed frozen
 * until a reconnect event (toggling a VPN) or an app relaunch forced a
 * refetch. That is the #106 report: services work on the LAN but the dot is
 * stuck red, and only Tailscale on/off changes it. Now `networkAwayFromHome` is
 * ephemeral and re-evaluated on launch/resume, so the key tracks reality.
 *
 * Credential *values* are intentionally reduced to presence so secrets never
 * land in a query key; a same-presence key edit is picked up by the interval.
 */
export function buildHealthProbeSignature(inputs: HealthProbeInputs): string {
  const globalHeaderKeys = Object.keys(inputs.globalCustomHeaders);
  const wifi = inputs.isOnLan === null ? "u" : inputs.isOnLan ? 1 : 0;
  const parts: string[] = [
    `net:${inputs.autoSwitchNetwork ? 1 : 0}:${inputs.networkAwayFromHome ? 1 : 0}:${wifi}:${inputs.isVpnActive ? 1 : 0}:${inputs.treatVpnAsHome ? 1 : 0}`,
  ];
  for (const id of SERVICE_IDS) {
    for (const inst of inputs.serviceInstances[id] ?? []) {
      if (!inst.enabled) continue;
      const url = inputs.resolveUrl(id, inst.id);
      const s = inputs.instanceSecrets[inst.id] ?? {};
      const hasCreds = s.apiKey || s.username || s.password ? 1 : 0;
      // Mirror getMergedHeaders' merge (global + per-instance) by name only.
      const headerKeys = [
        ...globalHeaderKeys,
        ...Object.keys(s.customHeaders ?? {}),
      ]
        .sort()
        .join(",");
      // Seerr's sign-in mode (#332) changes which credential the probe posts
      // and where, so a mode switch without a credential change must re-probe.
      const mode = inst.authMode ?? "";
      // "Remote URL needs a VPN" (#394) flips the probe between a real request
      // and the "Waiting for VPN" short-circuit with no URL change, so toggling
      // it in the editor must re-probe at once. (isVpnActive is already keyed.)
      const vpnOnly = inst.remoteRequiresVpn ? 1 : 0;
      // rTorrent's XML-RPC path (#504) moves the probe with no URL change.
      const rpcPath = inst.rpcPath ?? "";
      parts.push(
        `${id}:${inst.id}:${url}:${hasCreds}:${inst.ignoreCertErrors ? 1 : 0}:${headerKeys}:${mode}:${vpnOnly}:${rpcPath}`,
      );
    }
  }
  return parts.join("|");
}

/**
 * Health check for every configured (kind, instance) pair. The result still
 * has one entry per kind — `find(s => s.id === "radarr")` — so existing
 * consumers keep working. Each entry now carries an `instances` array with
 * per-instance details for the notification watcher and any UI that wants to
 * show "Radarr 4K is offline" instead of just "Radarr is offline".
 */
export function useServiceHealth() {
  // Subscribe to everything that feeds the per-instance probe so the verdict
  // refreshes when any of it changes (see buildHealthProbeSignature for why).
  const serviceInstances = useConfigStore((s) => s.serviceInstances);
  const instanceSecrets = useConfigStore((s) => s.instanceSecrets);
  const networkAwayFromHome = useConfigStore((s) => s.networkAwayFromHome);
  // Not part of the signature itself: the per-instance URLs already encode
  // it. Subscribed so a WiFi change that flips only a non-active workspace's
  // instances (judged against their own home networks, #418) rebuilds the
  // signature and re-probes, even when the active away flag didn't move.
  const currentWifi = useConfigStore((s) => s.currentWifi);
  // Same reason: which dashboards claim an instance, their home-network
  // selections, the networks' SSIDs, and which dashboard is active all feed
  // resolveInstanceNetwork, so an edit to any of them can change a resolved
  // URL with no network flag moving.
  const dashboards = useConfigStore((s) => s.dashboards);
  const activeDashboardId = useConfigStore((s) => s.activeDashboardId);
  const homeNetworks = useConfigStore((s) => s.homeNetworks);
  const autoSwitchNetwork = useConfigStore((s) => s.autoSwitchNetwork);
  const isOnLan = useConfigStore((s) => s.isOnLan);
  const isVpnActive = useConfigStore((s) => s.isVpnActive);
  const treatVpnAsHome = useConfigStore((s) => s.treatVpnAsHome);
  const globalCustomHeaders = useConfigStore((s) => s.globalCustomHeaders);

  const probeSignature = useMemo(
    () =>
      buildHealthProbeSignature({
        serviceInstances,
        instanceSecrets,
        globalCustomHeaders,
        autoSwitchNetwork,
        networkAwayFromHome,
        isOnLan,
        isVpnActive,
        treatVpnAsHome,
        resolveUrl: (id, instanceId) =>
          useConfigStore.getState().getActiveUrl(id, instanceId),
      }),
    [
      serviceInstances,
      instanceSecrets,
      globalCustomHeaders,
      autoSwitchNetwork,
      networkAwayFromHome,
      currentWifi,
      dashboards,
      activeDashboardId,
      homeNetworks,
      isOnLan,
      isVpnActive,
      treatVpnAsHome,
    ],
  );

  return useQuery({
    queryKey: ["serviceHealth", probeSignature],
    // Keep showing the last verdict while a re-key refetch is in flight so the
    // dots don't flash red for a probe cycle when the network or config changes.
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<ServiceHealthStatus[]> => {
      const round = confirmer.begin(probeSignature);
      // Snapshot the instance map for stable iteration. Each kind contributes
      // one ServiceHealthStatus with an `instances` breakdown — kinds with no
      // instances configured (rare; only after a user removes the last one)
      // appear as offline with an empty instances list so the kind keeps a
      // slot in the dashboard health card.
      const settled = await Promise.allSettled(
        SERVICE_IDS.map(async (id): Promise<ServiceHealthStatus> => {
          const list = serviceInstances[id] ?? [];
          if (list.length === 0) {
            return {
              id,
              name: SERVICE_DEFAULTS[id].name,
              online: false,
              status: "offline",
              instances: [],
            };
          }
          const instanceHealths: ServiceInstanceHealthStatus[] = await Promise.all(
            list.map((inst) => {
              // Each probe is bounded by settleWithin and never rejects, so one
              // hung/slow instance can't stall (or take down) the batch.
              const probe = (async (): Promise<ServiceInstanceHealthStatus> => {
                if (!inst.enabled) {
                  return {
                    instanceId: inst.id,
                    instanceName: inst.name,
                    online: false,
                    status: "offline",
                  };
                }
                // Password auth uses the cached session so the poll doesn't
                // POST /auth/login every cycle (#105, #106). API keys share the
                // stateless version check used by Test Connection below.
                if (id === "qbittorrent" && !instanceSecrets[inst.id]?.apiKey?.trim()) {
                  const start = Date.now();
                  const status = await qbHealthCheck(inst.id);
                  return {
                    instanceId: inst.id,
                    instanceName: inst.name,
                    online: status !== "offline",
                    status,
                    responseTime: status === "ok" ? Date.now() - start : undefined,
                  };
                }
                // AdGuard Home has no anonymous reachability endpoint (unlike
                // Pi-hole's /info/login), so the poll must reuse the cached
                // cookie session rather than probe credential-free — same
                // reasoning as qBittorrent above.
                if (id === "adguard") {
                  const start = Date.now();
                  const status = await adguardHealthCheck(inst.id);
                  return {
                    instanceId: inst.id,
                    instanceName: inst.name,
                    online: status !== "offline",
                    status,
                    responseTime: status === "ok" ? Date.now() - start : undefined,
                  };
                }
                const result = await checkInstanceHealth(id, inst.id);
                const status: HealthStatusKind =
                  result.kind === "ok"
                    ? "ok"
                    : result.kind === "auth_failed"
                      ? "auth_failed"
                      : "offline";
                return {
                  instanceId: inst.id,
                  instanceName: inst.name,
                  // Both ok and auth_failed servers respond to requests, so
                  // they count as "online" for the binary back-compat field.
                  // The tri-state dot consumers branch on `status` instead.
                  online: status !== "offline",
                  status,
                  responseTime:
                    result.kind === "ok" ? result.responseTime : undefined,
                  message: result.kind === "ok" ? undefined : result.message,
                };
              })();
              return settleWithin(probe, PROBE_DEADLINE_MS, {
                instanceId: inst.id,
                instanceName: inst.name,
                online: false,
                status: "offline" as HealthStatusKind,
                message: "Health check timed out",
              }).then((result) => {
                const url = useConfigStore.getState().getActiveUrl(id, inst.id);
                const final = !inst.enabled || !url || urlBlock(url, inst) !== null;
                return confirmer.confirm(round, `${id}:${inst.id}`, result, final);
              });
            }),
          );
          // Aggregate per kind: prefer the best status across instances so a
          // user with two Radarrs (one healthy, one auth-failed) sees the kind
          // as "ok" — the dashboard widgets that route to a kind will pick
          // the healthy instance and the user can drill into Settings to fix
          // the broken one. ok > auth_failed > offline.
          const hasOk = instanceHealths.some((i) => i.status === "ok");
          const hasAuthFailed = instanceHealths.some(
            (i) => i.status === "auth_failed",
          );
          const kindStatus: HealthStatusKind = hasOk
            ? "ok"
            : hasAuthFailed
              ? "auth_failed"
              : "offline";
          const responseTimes = instanceHealths
            .filter((i) => i.status === "ok")
            .map((i) => i.responseTime)
            .filter((rt): rt is number => typeof rt === "number");
          // Display name preference: when only one instance is configured, use
          // that instance's name (matches v12 single-instance UX). With
          // multiple instances, fall back to the kind's default name so the
          // card doesn't look inconsistent.
          const name =
            list.length === 1 ? list[0].name : SERVICE_DEFAULTS[id].name;
          return {
            id,
            name,
            online: kindStatus !== "offline",
            status: kindStatus,
            responseTime:
              responseTimes.length > 0 ? Math.min(...responseTimes) : undefined,
            instances: instanceHealths,
          };
        }),
      );
      // allSettled (not all): a kind whose body threw unexpectedly becomes a
      // lone offline entry instead of rejecting the query and freezing the
      // entire grid red. Order matches SERVICE_IDS.
      return settled.map((r, i): ServiceHealthStatus => {
        if (r.status === "fulfilled") return r.value;
        const id = SERVICE_IDS[i];
        const list = serviceInstances[id] ?? [];
        return {
          id,
          name: list.length === 1 ? list[0].name : SERVICE_DEFAULTS[id].name,
          online: false,
          status: "offline",
          instances: [],
        };
      });
    },
    refetchInterval: (query) =>
      query.state.data?.some((kind) => kind.instances.some((i) => i.unconfirmed))
        ? CONFIRM_INTERVAL_MS
        : POLLING_INTERVALS.serviceHealth,
  });
}
