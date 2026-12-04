import { Text, View } from "react-native";
import { Database, Server } from "lucide-react-native";
import { CachedDataBanner } from "@/components/common/cached-data-banner";
import { ErrorBanner } from "@/components/common/error-banner";
import { usePullToRefresh } from "@/components/common/pull-to-refresh";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { ServiceHeader } from "@/components/common/service-header";
import { WorkspaceServiceGuard } from "@/components/common/workspace-service-guard";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { ProgressBar } from "@/components/ui/progress-bar";
import { SkeletonCardContent } from "@/components/ui/skeleton";
import { useServiceQuery } from "@/hooks/use-service-query";
import type { TrueNasPool } from "@/lib/truenas-rpc";
import { formatBytes } from "@/lib/utils";
import { getTrueNasOverview } from "@/services/truenas-api";

const OVERVIEW_POLL_MS = 60000;

export default function TrueNasScreen() {
  return (
    <WorkspaceServiceGuard kinds={["truenas"]}>
      <TrueNasContent />
    </WorkspaceServiceGuard>
  );
}

function TrueNasContent() {
  const { data, isLoading, error } = useServiceQuery(
    "truenas",
    ["overview"],
    getTrueNasOverview,
    OVERVIEW_POLL_MS,
  );
  const { refreshing, onRefresh } = usePullToRefresh([["truenas"]]);

  return (
    <ScreenWrapper refreshing={refreshing} onRefresh={onRefresh}>
      <ServiceHeader name="TrueNAS" serviceId="truenas" />
      <CachedDataBanner serviceId="truenas" label="TrueNAS" />

      <View className="gap-4">
        {isLoading ? (
          <Card><SkeletonCardContent /></Card>
        ) : null}
        {error ? (
          <ErrorBanner error={error} title="Couldn't load TrueNAS status" />
        ) : null}
        {data ? (
          <>
            <Card className="gap-3">
              <CardHeader className="gap-2 justify-start">
                <Icon icon={Server} size={18} color="#38bdf8" />
                <CardTitle>{data.system.hostname || "System"}</CardTitle>
              </CardHeader>
              <View className="gap-2">
                <SystemDetail label="Version" value={data.system.version} />
                <SystemDetail label="Uptime" value={data.system.uptime} />
                <SystemDetail label="CPU" value={data.system.model} />
                {data.system.memory !== null ? (
                  <SystemDetail label="Memory" value={formatBytes(data.system.memory)} />
                ) : null}
              </View>
            </Card>

            <View className="gap-3">
              <View className="flex-row items-center gap-2">
                <Icon icon={Database} size={18} color="#38bdf8" />
                <Text className="text-base font-semibold text-zinc-100">Storage pools</Text>
              </View>
              {data.pools.length === 0 ? (
                <EmptyState title="No storage pools" message="Imported pools on this TrueNAS server appear here." />
              ) : (
                data.pools.map((pool) => <PoolCard key={pool.id} pool={pool} />)
              )}
            </View>
          </>
        ) : null}
      </View>
    </ScreenWrapper>
  );
}

function SystemDetail({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <View className="flex-row justify-between gap-3">
      <Text className="text-sm text-zinc-400">{label}</Text>
      <Text className="shrink text-right text-sm text-zinc-100">{value}</Text>
    </View>
  );
}

function PoolCard({ pool }: { pool: TrueNasPool }) {
  const progress = pool.size && pool.allocated !== null ? pool.allocated / pool.size : null;
  const statusColor = pool.status === "ONLINE" && !pool.warning ? "text-success" : "text-amber-400";
  const statusLabel = pool.status === "ONLINE" && pool.warning ? "ONLINE · Warning" : pool.status;

  return (
    <Card className="gap-2">
      <CardHeader className="gap-2">
        <Text className="shrink text-base font-semibold text-zinc-100">{pool.name}</Text>
        <Text className={`text-xs font-medium ${statusColor}`}>{statusLabel}</Text>
      </CardHeader>
      {progress !== null ? <ProgressBar progress={progress} showLabel /> : null}
      {pool.allocated !== null && pool.size !== null ? (
        <Text className="text-sm text-zinc-300">
          {formatBytes(pool.allocated)} allocated of {formatBytes(pool.size)}
        </Text>
      ) : null}
      {pool.free !== null ? (
        <Text className="text-sm text-zinc-400">{formatBytes(pool.free)} free</Text>
      ) : null}
    </Card>
  );
}
