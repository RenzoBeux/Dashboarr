import { useRef, useState } from "react";
import { FlatList, Text, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Container } from "lucide-react-native";

import { ConfirmModal } from "@/components/common/confirm-modal";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { ServiceHeader } from "@/components/common/service-header";
import { WorkspaceServiceGuard } from "@/components/common/workspace-service-guard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { TextInput } from "@/components/ui/text-input";
import { toast, toastError } from "@/components/ui/toast";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import {
  dozzleActions, getDozzleCapabilities, getDozzleContainers, runDozzleAction,
  type DozzleAction, type DozzleContainer,
} from "@/services/dozzle-api";
import { HttpError } from "@/lib/http-client";
import { useConfigStore } from "@/store/config-store";

const actionLabels = { start: "Start", stop: "Stop", restart: "Restart", update: "Update" };
const progressLabels: Record<string, string> = {
  pulling: "Pulling image…",
  recreating: "Replacing container…",
  verifying: "Verifying container…",
};

export default function DozzleScreen() {
  return (
    <WorkspaceServiceGuard kinds={["dozzle"]}>
      <DozzleOverview />
    </WorkspaceServiceGuard>
  );
}

function DozzleOverview() {
  const { instanceId, enabled } = useInstanceTarget("dozzle");
  const baseUrl = useConfigStore((store) => instanceId ? store.getActiveUrl("dozzle", instanceId) : "");
  const demoMode = useConfigStore((store) => store.demoMode);
  const router = useRouter();
  const focused = useIsFocused();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState<{
    baseUrl: string; instanceId: string; action: DozzleAction; container: DozzleContainer;
  }>();
  const [progress, setProgress] = useState<Record<string, string>>({});
  const running = useRef(new Set<string>());

  const canQuery = focused && enabled && Boolean(instanceId && (baseUrl || demoMode));
  const scope = ["dozzle", instanceId, baseUrl, demoMode] as const;
  const containers = useQuery({
    queryKey: [...scope, "containers"],
    queryFn: () => getDozzleContainers(instanceId!, baseUrl),
    enabled: canQuery,
    refetchInterval: 60_000,
  });
  const capabilities = useQuery({
    queryKey: [...scope, "capabilities"],
    queryFn: () => getDozzleCapabilities(instanceId!, baseUrl),
    enabled: canQuery,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  const config = capabilities.isError ? undefined : capabilities.data;
  const hostName = (host: string) => config?.hosts?.find(({ id }) => id === host)?.name ?? host;
  const keyFor = (container: DozzleContainer) => `${container.host}/${container.id}`;
  const progressKey = (container: DozzleContainer) => `${instanceId}:${baseUrl}:${keyFor(container)}`;
  const needle = search.trim().toLowerCase();
  const items = (containers.data ?? []).filter((item) => {
    return [item.name, item.image, item.host, hostName(item.host), item.state]
      .some((value) => value.toLowerCase().includes(needle));
  }).sort((a, b) => a.name.localeCompare(b.name));

  async function confirmAction() {
    setPending(undefined);
    if (!pending || pending.instanceId !== instanceId || pending.baseUrl !== baseUrl ||
        !canQuery || containers.isError || !dozzleActions(pending.container, config).includes(pending.action)) return;
    const { container, action } = pending;
    const key = progressKey(container);
    if (running.current.has(key)) return;
    // The container may have been replaced while its confirmation was open.
    const current = containers.data?.find((item) => keyFor(item) === keyFor(container));
    if (!current || !dozzleActions(current, config).includes(action)) {
      toast("The container changed. Check its current status and try again.", "error");
      return;
    }
    running.current.add(key);
    const showProgress = (message: string) => setProgress((state) => ({ ...state, [key]: message }));
    showProgress(action === "update" ? "Starting update…" : `${actionLabels[action]} requested…`);
    try {
      const result = await runDozzleAction(pending.instanceId, pending.baseUrl, current, action,
        (stage) => showProgress(progressLabels[stage] ?? "Updating…"));
      toast(result === "up-to-date" ? "The container image is up to date" :
        action === "update" ? "Container updated" : "Container action completed", "success");
    } catch (error) {
      if (error instanceof HttpError && error.status === 403) {
        toast("Dozzle denied this action. Check the account roles and host restrictions.", "error");
      } else {
        toastError(`Could not ${action} ${container.name}`, error);
      }
    } finally {
      // Keep the row locked until a fresh snapshot of its state has been requested.
      await queryClient.invalidateQueries({ queryKey: [...scope, "containers"] });
      running.current.delete(key);
      setProgress(({ [key]: _, ...other }) => other);
    }
  }

  return (
    <ScreenWrapper scrollable={false}>
      <ServiceHeader name="Dozzle" serviceId="dozzle" online={containers.isSuccess} />
      <View className="mb-3">
        <TextInput label="Filter containers" value={search} onChangeText={setSearch} />
      </View>
      <FlatList
        data={items}
        keyExtractor={keyFor}
        contentContainerStyle={{ gap: 10, paddingBottom: 24 }}
        refreshing={containers.isRefetching || capabilities.isRefetching}
        onRefresh={() => {
          if (!canQuery) return;
          void containers.refetch();
          void capabilities.refetch();
        }}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={containers.isError ? (
          <Text className="text-sm text-danger">Could not refresh containers. Check Dozzle’s URL and Custom Headers.</Text>
        ) : capabilities.isError && containers.isSuccess ? (
          <Text className="text-sm text-zinc-400">Container controls unavailable. Pull to refresh.</Text>
        ) : null}
        ListEmptyComponent={(
          <EmptyState title={!canQuery ? "Configure a Dozzle connection" :
            containers.isPending ? "Loading containers…" :
            containers.isError ? "Containers unavailable" :
            needle ? "No matching containers" : "No containers"} />
        )}
        renderItem={({ item }) => {
          const busy = progress[progressKey(item)];
          return (
            <Card className="gap-2">
              <Text className="text-zinc-100 font-semibold">{item.name}</Text>
              <Text className="text-zinc-400 text-xs">{hostName(item.host)} · {item.state}{item.health ? ` · ${item.health}` : ""}</Text>
              <Text className="text-zinc-500 text-xs" numberOfLines={1}>{item.image}</Text>
              {busy && <Text accessibilityLiveRegion="polite" className="text-zinc-300 text-xs">{busy}</Text>}
              <View className="flex-row flex-wrap gap-2">
                <Button label="Live logs" size="sm" variant="outline" onPress={() => {
                  if (!instanceId) return;
                  router.push({
                    pathname: "/(tabs)/(dozzle)/dozzle/logs",
                    params: { instanceId, host: item.host, id: item.id, name: item.name },
                  });
                }} />
                {dozzleActions(item, config).map((action) => (
                  <Button key={action} label={actionLabels[action]} size="sm" variant="outline"
                    disabled={!canQuery || containers.isError || Boolean(busy)}
                    onPress={() => {
                      if (instanceId) setPending({ action, container: item, instanceId, baseUrl });
                    }} />
                ))}
              </View>
            </Card>
          );
        }}
      />
      <ConfirmModal
        visible={Boolean(pending)}
        title={pending ? `${actionLabels[pending.action]} container?` : ""}
        message={pending ? `${pending.container.name} on ${hostName(pending.container.host)}.${
          pending.action === "update" ? " Dozzle may recreate this container with a newer image. Changes saved only inside the container can be lost." : ""
        }` : ""}
        icon={Container}
        tone={pending?.action === "stop" ? "danger" : "default"}
        confirmLabel={pending && actionLabels[pending.action]}
        onConfirm={() => void confirmAction()}
        onCancel={() => setPending(undefined)}
      />
    </ScreenWrapper>
  );
}
