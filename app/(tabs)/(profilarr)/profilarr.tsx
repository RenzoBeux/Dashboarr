import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react-native";

import { ConfirmModal } from "@/components/common/confirm-modal";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { ServiceHeader } from "@/components/common/service-header";
import { WorkspaceServiceGuard } from "@/components/common/workspace-service-guard";
import { usePullToRefresh } from "@/components/common/pull-to-refresh";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SkeletonCardContent } from "@/components/ui/skeleton";
import { toast, toastError } from "@/components/ui/toast";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import { useServiceMutation, useServiceQuery } from "@/hooks/use-service-query";
import { HttpError } from "@/lib/http-client";
import {
  getProfilarrJob,
  getProfilarrStatus,
  startProfilarrSync,
  type ProfilarrDatabase,
} from "@/services/profilarr-api";

export default function ProfilarrScreen() {
  return (
    <WorkspaceServiceGuard kinds={["profilarr"]}>
      <ProfilarrOverview />
    </WorkspaceServiceGuard>
  );
}

function ProfilarrOverview() {
  const target = useInstanceTarget("profilarr");
  const instanceId = target.instanceId ?? undefined;
  const status = useServiceQuery("profilarr", ["status"], getProfilarrStatus, 15_000, instanceId);
  const { refreshing, onRefresh } = usePullToRefresh([["profilarr", target.instanceId]]);

  return (
    <ScreenWrapper refreshing={refreshing} onRefresh={onRefresh}>
      <ServiceHeader name="Profilarr" serviceId="profilarr" online={status.data ? !status.isError : undefined} />
      <View className="gap-4">
        {status.isPending && target.enabled && <SkeletonCardContent rows={3} />}
        {status.isError && (
          <EmptyState
            title="Could not load Profilarr"
            message="Check the connection and make sure the API key has System read access."
          />
        )}
        {status.data && (
          <>
            <Card className="gap-3">
              <CardTitle>Profile databases</CardTitle>
              {status.data.databases.length === 0 && <EmptyState title="No linked databases" />}
              {status.data.databases.map((database) => (
                <DatabaseRow
                  key={`${instanceId}:${database.id}`}
                  database={database}
                  instanceId={instanceId}
                  disabled={!target.enabled || status.isError}
                />
              ))}
            </Card>
            <Card className="gap-3">
              <CardTitle>Connected apps</CardTitle>
              {status.data.arrs.length === 0 && <EmptyState title="No connected apps" />}
              {status.data.arrs.map((arr) => (
                <View key={arr.id} className="gap-1 border-t border-border pt-3">
                  <Text className="text-sm font-semibold text-zinc-100">{arr.name}</Text>
                  <Text className="text-xs text-zinc-400">
                    {arr.enabled ? `Quality profiles: ${syncLabel(arr.sync.qualityProfiles.status)}` : "Disabled"}
                  </Text>
                  {arr.enabled && arr.sync.delayProfiles.configured && (
                    <Text className="text-xs text-zinc-400">Delay profiles: {syncLabel(arr.sync.delayProfiles.status)}</Text>
                  )}
                  {arr.enabled && arr.sync.mediaManagement.configured && (
                    <Text className="text-xs text-zinc-400">Media management: {syncLabel(arr.sync.mediaManagement.status)}</Text>
                  )}
                </View>
              ))}
            </Card>
          </>
        )}
      </View>
    </ScreenWrapper>
  );
}

function syncLabel(status: string) {
  if (status === "in_progress") return "Syncing";
  if (status === "pending") return "Pending";
  if (status === "failed") return "Failed";
  if (status === "idle") return "Idle";
  return status;
}

function DatabaseRow({ database, instanceId, disabled }: {
  database: ProfilarrDatabase;
  instanceId?: string;
  disabled: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  const [jobId, setJobId] = useState<number>();
  const submitting = useRef(false);
  const queryClient = useQueryClient();
  const sync = useServiceMutation("profilarr", startProfilarrSync, instanceId);
  const job = useQuery({
    queryKey: ["profilarr", instanceId, "jobs", jobId],
    queryFn: async () => {
      if (jobId === undefined) throw new Error("No sync job selected");
      return getProfilarrJob(jobId, instanceId);
    },
    enabled: jobId !== undefined && instanceId !== undefined && !disabled,
    retry: false,
    refetchInterval: ({ state }) =>
      state.status !== "error" && (!state.data || state.data.status === "queued" || state.data.status === "running")
        ? 2_000
        : false,
  });
  const jobActive = jobId !== undefined && !job.isError &&
    (!job.data || job.data.status === "queued" || job.data.status === "running");
  const finished = Boolean(job.data) && !jobActive && !job.isError;
  useEffect(() => {
    if (finished) {
      void queryClient.invalidateQueries({ queryKey: ["profilarr", instanceId, "status"] });
    }
  }, [finished, instanceId, queryClient]);
  const outcome = job.data?.result?.status ?? job.data?.status;
  const jobLabel = job.isError ? (job.error instanceof HttpError && job.error.status === 403
    ? "The Profilarr API key needs Jobs read access to check sync status"
    : "Could not check sync status") : jobActive
    ? (outcome === "running" ? "Syncing…" : "Sync queued")
    : outcome === "success" ? "Sync completed"
    : outcome === "failed" || outcome === "failure" ? "Sync failed"
    : outcome === "cancelled" ? "Sync cancelled"
    : outcome === "skipped" ? "Sync skipped" : null;
  const lastSync = database.lastSyncedAt ? new Date(database.lastSyncedAt).toLocaleString() : "Never";

  function runSync() {
    setConfirm(false);
    if (submitting.current || disabled || jobActive || !instanceId || !database.enabled) return;
    submitting.current = true;
    sync.mutate(database.id, {
      onSuccess: ({ jobId: id }) => {
        setJobId(id);
        toast("Profilarr sync queued");
      },
      onError: (error) => {
        if (error instanceof HttpError && error.status === 403) {
          toast("The Profilarr API key needs Databases write access to start a sync", "error");
        } else {
          toastError("Could not start the Profilarr sync", error);
        }
      },
      onSettled: () => { submitting.current = false; },
    });
  }

  return (
    <View className="gap-2 border-t border-border pt-3">
      <Text className="text-sm font-semibold text-zinc-100">{database.name}</Text>
      <Text className="text-xs text-zinc-400">
        {database.enabled ? `Last synced: ${lastSync}` : "Disabled"}
      </Text>
      {jobLabel && <Text accessibilityLiveRegion="polite" className="text-xs text-zinc-300">{jobLabel}</Text>}
      {finished && job.data?.result?.output && (
        <Text className="text-xs text-zinc-400">{job.data.result.output}</Text>
      )}
      {job.isError ? (
        <Button label="Check sync status" size="sm" variant="outline" disabled={disabled}
          onPress={() => void job.refetch()} />
      ) : (
        <Button label="Sync now" size="sm" variant="outline"
          disabled={disabled || !database.enabled || !instanceId || jobActive}
          loading={sync.isPending} onPress={() => setConfirm(true)} />
      )}
      <ConfirmModal visible={confirm} title="Sync profile database?"
        message={`Profilarr will check "${database.name}" for updates and may apply them to linked apps according to its sync settings.`}
        icon={RefreshCw} confirmLabel="Sync now"
        onCancel={() => setConfirm(false)} onConfirm={runSync} />
    </View>
  );
}
