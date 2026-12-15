import { View, Text } from "react-native";
import { ArrowDown, ArrowUp, ServerCrash } from "lucide-react-native";
import { useQueries } from "@tanstack/react-query";
import { Icon } from "@/components/ui/icon";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ThroughputPill,
  ThroughputPillSkeleton,
} from "@/components/dashboard/throughput-pill";
import { getServerState } from "@/services/qbittorrent-api";
import { getRtorrentGlobalStats } from "@/services/rtorrent-api";
import { getTransmissionGlobalStats } from "@/services/transmission-api";
import { getDelugeGlobalStats } from "@/services/deluge-api";
import { getSabQueueSummary } from "@/services/sabnzbd-api";
import { getNzbgetStatus } from "@/services/nzbget-api";
import { getNet, selectInterfaces } from "@/services/glances-api";
import { useEnabledInstances } from "@/hooks/use-instance-target";
import { useWidgetSettings } from "@/hooks/use-widget-settings";
import { POLLING_INTERVALS } from "@/lib/constants";
import { formatSpeed, formatBytes } from "@/lib/utils";
import {
  SPEED_STATS_DEFAULT_SETTINGS,
  resolveSpeedStatsSource,
  type SpeedStatsSettingsValue,
} from "@/components/dashboard/widget-settings/speed-stats-settings";
import { resolveBoundInstances } from "@/components/dashboard/widget-settings/instance-picker-row";
import { scopeInstancesToWorkspace } from "@/hooks/use-workspace-instances";
import { useAttachedInstances } from "@/hooks/use-active-dashboard";
import { aggregateMultiInstanceState } from "@/lib/multi-instance-query";
import type { WidgetComponentProps } from "@/components/dashboard/widget-registry";

export function SpeedStatsCard({ slotId }: WidgetComponentProps) {
  const { settings } = useWidgetSettings<SpeedStatsSettingsValue>(
    slotId,
    SPEED_STATS_DEFAULT_SETTINGS,
  );
  const attached = useAttachedInstances();
  const allQbitInstances = useEnabledInstances("qbittorrent");
  const allSabInstances = useEnabledInstances("sabnzbd");
  const allNzbgetInstances = useEnabledInstances("nzbget");
  const allRtInstances = useEnabledInstances("rtorrent");
  const allTransInstances = useEnabledInstances("transmission");
  const allDelugeInstances = useEnabledInstances("deluge");
  const allGlancesInstances = useEnabledInstances("glances");

  // Scope each kind to the active workspace up front so the source / "is
  // configured here?" decisions below — and the rendered lists — only ever
  // consider instances attached to this dashboard (#148 review Rec #1).
  const wsQbit = scopeInstancesToWorkspace(allQbitInstances, undefined, attached);
  const wsSab = scopeInstancesToWorkspace(allSabInstances, undefined, attached);
  const wsNzbget = scopeInstancesToWorkspace(allNzbgetInstances, undefined, attached);
  const wsRt = scopeInstancesToWorkspace(allRtInstances, undefined, attached);
  const wsTrans = scopeInstancesToWorkspace(allTransInstances, undefined, attached);
  const wsDeluge = scopeInstancesToWorkspace(allDelugeInstances, undefined, attached);
  const wsGlances = scopeInstancesToWorkspace(allGlancesInstances, undefined, attached);

  // A widget shows exactly one source — download clients OR server network —
  // so the pills never double-count traffic a client pushes through the same
  // NIC Glances reports. The selection is forced when only one kind is
  // configured (see resolveSpeedStatsSource).
  const hasClients =
    wsQbit.length +
      wsSab.length +
      wsNzbget.length +
      wsRt.length +
      wsTrans.length +
      wsDeluge.length >
    0;
  const source = resolveSpeedStatsSource(
    settings.source,
    hasClients,
    wsGlances.length > 0,
  );
  const useClients = source === "clients";
  const useNetwork = source === "network";

  // qBittorrent binds per-widget; rtorrent folds in every attached enabled
  // instance (no per-widget binding yet, phase 2). An explicit per-widget pick
  // still wins over the workspace filter (see scopeInstancesToWorkspace).
  const qbitInstances = useClients
    ? scopeInstancesToWorkspace(
        resolveBoundInstances(settings.instanceIds, allQbitInstances),
        settings.instanceIds,
        attached,
      )
    : [];
  // When the user has no qBit attached here, the toggle is moot — fold any
  // attached SAB/NZBGet instances in automatically so a usenet-only workspace
  // sees real numbers instead of a perpetual skeleton. Once they attach qBit,
  // the explicit toggles take over again.
  const effectiveIncludeSab =
    useClients && (settings.includeSab || wsQbit.length === 0);
  const sabInstances = effectiveIncludeSab
    ? scopeInstancesToWorkspace(
        resolveBoundInstances(settings.sabInstanceIds, allSabInstances),
        settings.sabInstanceIds,
        attached,
      )
    : [];
  const effectiveIncludeNzbget =
    useClients && (settings.includeNzbget || wsQbit.length === 0);
  const nzbgetInstances = effectiveIncludeNzbget
    ? scopeInstancesToWorkspace(
        resolveBoundInstances(settings.nzbgetInstanceIds, allNzbgetInstances),
        settings.nzbgetInstanceIds,
        attached,
      )
    : [];
  const rtInstances = useClients ? wsRt : [];
  const transInstances = useClients ? wsTrans : [];
  const delugeInstances = useClients ? wsDeluge : [];
  // Glances interfaces: received bytes → down pill, sent bytes → up pill.
  const glancesInstances = useNetwork
    ? scopeInstancesToWorkspace(
        resolveBoundInstances(settings.glancesInstanceIds, allGlancesInstances),
        settings.glancesInstanceIds,
        attached,
      )
    : [];

  // Fan out across the resolved instances and sum their counters so a single
  // Speed pill represents the whole stack at a glance. Each instance keeps
  // its own cache slot via the [serviceId, instanceId, …] queryKey shape.
  // Lifetime totals persist across a qBit restart (#104) but cost one heavy
  // request, so a card that only shows session totals doesn't ask for them.
  const withLifetime = settings.totalsScope !== "session";
  const qbitQueries = useQueries({
    queries: qbitInstances.map((inst) => ({
      queryKey: ["qbittorrent", inst.id, "serverState", { withLifetime }] as const,
      queryFn: () => getServerState(inst.id, withLifetime),
      refetchInterval: POLLING_INTERVALS.transferSpeed,
    })),
  });

  // SAB only reports an instantaneous download speed (no upload, no lifetime
  // counter) — it gets folded into the down pill only.
  const sabQueries = useQueries({
    queries: sabInstances.map((inst) => ({
      // The one-job summary: the speed is a header field, and the full queue
      // can be over a megabyte (#514).
      queryKey: ["sabnzbd", inst.id, "queue", "summary"] as const,
      queryFn: () => getSabQueueSummary(inst.id),
      refetchInterval: POLLING_INTERVALS.transferSpeed,
    })),
  });

  // NZBGet mirrors SAB: instantaneous download rate only (bytes/sec, already in
  // bytes so no normalization). The status RPC carries DownloadRate.
  const nzbgetQueries = useQueries({
    queries: nzbgetInstances.map((inst) => ({
      queryKey: ["nzbget", inst.id, "status"] as const,
      queryFn: () => getNzbgetStatus(inst.id),
      refetchInterval: POLLING_INTERVALS.transferSpeed,
    })),
  });

  // rtorrent reports current dl/up rate + cumulative totals via the same
  // ["rtorrent", id, "globalStats"] key the adapter uses, so the cache is shared.
  const rtQueries = useQueries({
    queries: rtInstances.map((inst) => ({
      queryKey: ["rtorrent", inst.id, "globalStats"] as const,
      queryFn: () => getRtorrentGlobalStats(inst.id),
      refetchInterval: POLLING_INTERVALS.transferSpeed,
    })),
  });

  // Transmission mirrors rtorrent: current dl/up rate + cumulative lifetime
  // totals via session-stats, keyed ["transmission", id, "globalStats"] so the
  // cache is shared with the adapter and the Downloads widget.
  const transQueries = useQueries({
    queries: transInstances.map((inst) => ({
      queryKey: ["transmission", inst.id, "globalStats"] as const,
      queryFn: () => getTransmissionGlobalStats(inst.id),
      refetchInterval: POLLING_INTERVALS.transferSpeed,
    })),
  });

  // Deluge mirrors Transmission: current dl/up rate plus lifetime totals, keyed
  // ["deluge", id, "globalStats"] so the cache is shared with the adapter and
  // the Downloads tab header.
  const delugeQueries = useQueries({
    queries: delugeInstances.map((inst) => ({
      queryKey: ["deluge", inst.id, "globalStats"] as const,
      queryFn: () => getDelugeGlobalStats(inst.id),
      refetchInterval: POLLING_INTERVALS.transferSpeed,
    })),
  });

  // Shares the ["glances", id, "net"] key with the Server Stats widget and the
  // Glances screen, so the cache is reused across all three.
  const glancesQueries = useQueries({
    queries: glancesInstances.map((inst) => ({
      queryKey: ["glances", inst.id, "net"] as const,
      queryFn: () => getNet(inst.id),
      refetchInterval: POLLING_INTERVALS.transferSpeed,
    })),
  });

  // Show the skeleton only on the very first cold load; once any instance has
  // returned a transfer snapshot, keep rendering the summed pill even if one
  // instance later goes offline. The sum gracefully drops to the live
  // instances' contributions instead of flickering back to skeleton on each
  // retry.
  const { isInitialLoading, isAllErrored } = aggregateMultiInstanceState([
    ...qbitQueries,
    ...sabQueries,
    ...nzbgetQueries,
    ...rtQueries,
    ...transQueries,
    ...delugeQueries,
    ...glancesQueries,
  ]);

  const hasAnySource =
    qbitInstances.length +
      sabInstances.length +
      nzbgetInstances.length +
      rtInstances.length +
      transInstances.length +
      delugeInstances.length +
      glancesInstances.length >
    0;

  const title = settings.title.trim();
  const header = title ? (
    <CardHeader>
      <CardTitle>{title}</CardTitle>
    </CardHeader>
  ) : null;

  if (!hasAnySource) {
    return (
      <Card>
        {header}
        <Text className="text-zinc-500 text-sm">
          No sources selected. Enable download clients or server network in widget settings.
        </Text>
      </Card>
    );
  }

  // Every bound source errored without ever returning data — surface that
  // instead of a misleading "0 B/s" that reads as "idle".
  if (isAllErrored) {
    return (
      <Card>
        {header}
        <View className="flex-row items-center gap-2 py-1">
          <Icon icon={ServerCrash} size={16} color="#71717a" />
          <Text className="text-zinc-500 text-sm">
            Could not reach {useNetwork ? "Glances" : "the download clients"}
          </Text>
        </View>
      </Card>
    );
  }

  if (isInitialLoading) {
    return (
      <Card>
        {header}
        <View className="flex-row gap-3">
          <ThroughputPillSkeleton tone="down" />
          <ThroughputPillSkeleton tone="up" />
        </View>
      </Card>
    );
  }

  let dlSpeed = 0;
  let upSpeed = 0;
  let dlAlltime = 0;
  let upAlltime = 0;
  let dlSession = 0;
  let upSession = 0;
  // A sum missing one client's lifetime total would read as the real one.
  let alltimeKnown = true;
  for (const q of qbitQueries) {
    if (!q.data) continue;
    dlSpeed += q.data.dl_info_speed;
    upSpeed += q.data.up_info_speed;
    // alltime persists across restarts, session resets on each qBit start. The
    // widget's `totalsScope` setting picks which subtitle(s) to render (#104).
    if (q.data.alltime_dl === null || q.data.alltime_ul === null) alltimeKnown = false;
    dlAlltime += q.data.alltime_dl ?? 0;
    upAlltime += q.data.alltime_ul ?? 0;
    dlSession += q.data.dl_info_data;
    upSession += q.data.up_info_data;
  }
  for (const q of sabQueries) {
    if (!q.data) continue;
    // SAB returns kbpersec as a string in KB/s; the rest of the card works in
    // bytes/s so normalize here.
    const kbps = parseFloat(q.data.kbpersec);
    if (Number.isFinite(kbps)) dlSpeed += kbps * 1024;
  }
  for (const q of nzbgetQueries) {
    if (!q.data) continue;
    // DownloadRate is already bytes/sec; download-only like SAB.
    if (Number.isFinite(q.data.DownloadRate)) dlSpeed += q.data.DownloadRate;
  }
  for (const q of rtQueries) {
    if (!q.data) continue;
    dlSpeed += q.data.dlSpeed;
    upSpeed += q.data.upSpeed;
    // rtorrent's global totals are cumulative since the rtorrent process
    // started, so fold them into the "total" bucket alongside qBit's alltime.
    dlAlltime += q.data.dlTotalLifetime;
    upAlltime += q.data.upTotalLifetime;
  }
  for (const q of transQueries) {
    if (!q.data) continue;
    dlSpeed += q.data.dlSpeed;
    upSpeed += q.data.upSpeed;
    // Transmission's cumulative-stats totals persist across restarts, so they
    // belong in the same "total" (alltime) bucket as qBit/rtorrent.
    dlAlltime += q.data.dlTotalLifetime;
    upAlltime += q.data.upTotalLifetime;
  }
  for (const q of delugeQueries) {
    if (!q.data) continue;
    dlSpeed += q.data.dlSpeed;
    upSpeed += q.data.upSpeed;
    // Deluge's session totals reset when deluged restarts, but so do
    // rtorrent's, and both land in the same "total" bucket for consistency.
    dlAlltime += q.data.dlTotalLifetime;
    upAlltime += q.data.upTotalLifetime;
  }
  for (const q of glancesQueries) {
    if (!q.data) continue;
    // Received → down, sent → up. Glances exposes no lifetime counter, so it
    // contributes to live speed only (handled by the totals guard below).
    for (const iface of selectInterfaces(q.data, settings.glancesInterfaces)) {
      dlSpeed += iface.rx;
      upSpeed += iface.tx;
    }
  }

  // Lifetime totals are a client-only concept (qBit/rtorrent counters), so they
  // only apply to a client-source widget. SAB and NZBGet suppress the down total
  // — they add live download speed with no matching lifetime counter.
  const clientTotalsMeaningful = useClients;
  const scope = settings.totalsScope;
  const dlTotalLines =
    clientTotalsMeaningful &&
    sabInstances.length === 0 &&
    nzbgetInstances.length === 0
      ? buildTotalLines(scope, alltimeKnown ? dlAlltime : null, dlSession)
      : [];
  const upTotalLines = clientTotalsMeaningful
    ? buildTotalLines(scope, alltimeKnown ? upAlltime : null, upSession)
    : [];

  return (
    <Card>
      {header}
      <View className="flex-row gap-3">
        <ThroughputPill
          icon={ArrowDown}
          iconColor="#3b82f6"
          bgClass="bg-blue-600/10"
          valueClass="text-download"
          value={formatSpeed(dlSpeed)}
          subtitles={dlTotalLines.map((l) => `${l.value} ${l.label}`)}
        />
        <ThroughputPill
          icon={ArrowUp}
          iconColor="#22c55e"
          bgClass="bg-green-600/10"
          valueClass="text-upload"
          value={formatSpeed(upSpeed)}
          subtitles={upTotalLines.map((l) => `${l.value} ${l.label}`)}
        />
      </View>
    </Card>
  );
}

function buildTotalLines(
  scope: SpeedStatsSettingsValue["totalsScope"],
  // null while a qBittorrent's lifetime total is still loading.
  alltime: number | null,
  session: number,
): { label: string; value: string }[] {
  const alltimeValue = alltime === null ? "–" : formatBytes(alltime);
  // Labels stay short ("total"/"session") so they fit inside the pill at
  // uiScale 1.3 — longer words like "all-time" overflow the 50%-width pill
  // even with min-w-0 + ellipsize. In Both mode the two rows are adjacent,
  // so "total" reads unambiguously as "lifetime" against the "session" row.
  switch (scope) {
    case "session":
      return [{ label: "session", value: formatBytes(session) }];
    case "both":
      return [
        { label: "total", value: alltimeValue },
        { label: "session", value: formatBytes(session) },
      ];
    case "alltime":
    default:
      return [{ label: "total", value: alltimeValue }];
  }
}

