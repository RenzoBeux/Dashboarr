import { useEffect, useState } from "react";
import { View, Text, ActivityIndicator } from "react-native";
import { useLocalSearchParams } from "expo-router";
import {
  Pause,
  Play,
  Trash2,
  ArrowDown,
  Clock,
  ChevronsUp,
  ChevronUp,
  ChevronDown,
  ChevronsDown,
} from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { ErrorBanner } from "@/components/common/error-banner";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Button } from "@/components/ui/button";
import { ActionSheet } from "@/components/ui/action-sheet";
import { useModalFlow } from "@/hooks/use-modal-flow";
import { useSabQueueSnapshot } from "@/hooks/use-sab-queue-snapshot";
import { SAB_QUEUE_PAGE_SIZE } from "@/lib/sab-queue-snapshot";
import { useMoveSabSlot } from "@/hooks/use-sab-queue-order";
import {
  sabQueueMoveAvailable,
  sabQueueMoveStatus,
  type SabQueueMove,
} from "@/lib/sab-queue-move";
import { toast, toastError } from "@/components/ui/toast";
import {
  useSabHistory,
  usePauseSabSlot,
  useResumeSabSlot,
  useDeleteSabSlot,
  useDeleteSabHistorySlot,
} from "@/hooks/use-sabnzbd";
import type { SabSlotStatus } from "@/lib/types";
import {
  downloadBadgeColor,
  type DownloadBadgeVariant,
} from "@/lib/download-status";

function getBadgeVariant(status: SabSlotStatus): DownloadBadgeVariant {
  if (status === "Paused") return "paused";
  if (status === "Failed") return "error";
  if (status === "Completed") return "seeding";
  if (status === "Queued") return "default";
  return "downloading";
}

export default function SabSlotDetailScreen() {
  // `instanceId` lands here from dashboard widget pushes (`/sab/<id>?instanceId=<uuid>`).
  // Omitted when the user navigates from the SAB tab, where it's implicit and
  // resolves to the active SAB instance.
  const { nzo_id, instanceId } = useLocalSearchParams<{
    nzo_id: string;
    instanceId?: string;
  }>();
  // The same queue as the Downloads list (#514), so the two show the same
  // ETA, with the job's own page polled too once it's found.
  const [jobPages, setJobPages] = useState<number[]>([]);
  const queueView = useSabQueueSnapshot(instanceId, { livePages: jobPages });
  const queue = queueView.queue;
  const {
    data: history,
    isLoading: historyLoading,
    error: historyError,
  } = useSabHistory(50, instanceId);
  const pauseSlot = usePauseSabSlot(instanceId);
  const resumeSlot = useResumeSabSlot(instanceId);
  const deleteSlot = useDeleteSabSlot(instanceId);
  const deleteHistory = useDeleteSabHistorySlot(instanceId);
  const moveSlot = useMoveSabSlot(instanceId);
  const flow = useModalFlow<{ deleteSheet: void }>();

  const queueSlot = queue?.slots.find((s) => s.nzo_id === nzo_id);
  const historySlot = history?.slots.find((s) => s.nzo_id === nzo_id);
  const jobPage = queueSlot ? Math.floor(queueSlot.index / SAB_QUEUE_PAGE_SIZE) : 0;
  useEffect(() => {
    setJobPages((prev) => (prev[0] === jobPage ? prev : [jobPage]));
  }, [jobPage]);
  // Not in the first page: wait for the whole queue before calling it gone.
  const queueLoading =
    queueView.isLoading || (!queueSlot && !queueView.complete && !queueView.readError);
  const queueError = queueView.error ?? (queueView.complete ? null : queueView.readError);

  if (!queueSlot && !historySlot) {
    // "Not found" only after both queue and history have actually resolved.
    // Otherwise we'd flash this message during the normal load that follows
    // navigation, which looks like a broken link.
    const fetchError = queueError ?? historyError;
    const stillLoading = !fetchError && (queueLoading || historyLoading);
    return (
      <ScreenWrapper>
        {fetchError ? (
          <ErrorBanner
            error={fetchError}
            title="Failed to load download"
            className="mt-4"
          />
        ) : stillLoading ? (
          <View className="items-center justify-center mt-10">
            <ActivityIndicator color="#3b82f6" />
          </View>
        ) : (
          <Text className="text-zinc-400 text-center mt-10">Download not found</Text>
        )}
      </ScreenWrapper>
    );
  }

  // Queue slot takes precedence — if a download is in both lists (which
  // shouldn't really happen) the active queue entry is more useful.
  const inQueue = !!queueSlot;
  const status: SabSlotStatus = inQueue ? queueSlot!.status : historySlot!.status;
  const name = inQueue ? queueSlot!.filename : historySlot!.name;
  const category = inQueue ? queueSlot!.cat : historySlot!.category;
  const progress = inQueue
    ? parseFloat(queueSlot!.percentage || "0") / 100
    : status === "Completed"
    ? 1
    : 0;
  const isPaused = status === "Paused";
  const badgeVariant = getBadgeVariant(status);

  // Where the job sits (#515), from the same read of the queue as its order
  // in Downloads: the whole queue once read, the first page until then.
  const slotPosition = queueSlot
    ? {
        position: queueSlot.index,
        length: queueView.complete
          ? queue!.slots.length
          : Math.max(Number(queue!.noofslots) || 0, queueSlot.index + 1),
      }
    : null;
  // After a move the order on screen is the old one until the queue is read
  // again, so the buttons wait for that read, or a retry when it failed.
  const moveStatus = sabQueueMoveStatus(
    moveSlot.isPending,
    moveSlot.data?.at,
    queueView.order,
  );
  const runMove = (move: SabQueueMove) => {
    if (!slotPosition) return;
    moveSlot.mutate(
      { nzoId: nzo_id, move, ...slotPosition },
      {
        onSuccess: ({ result }) => {
          // SAB answers -1 when the job it was to move next to left first.
          if (result && result.position < 0) {
            toast("The queue changed before the move. Try again.", "error");
          }
        },
        onError: (err) => toastError("Failed to move download", err),
      },
    );
  };
  const moveButton = (move: SabQueueMove, label: string, icon: typeof ChevronUp) => (
    <Button
      label={label}
      variant="outline"
      size="sm"
      onPress={() => runMove(move)}
      disabled={
        moveStatus !== "idle" ||
        !slotPosition ||
        !sabQueueMoveAvailable(move, slotPosition.position, slotPosition.length)
      }
      icon={<Icon icon={icon} size={14} color="#a1a1aa" />}
      className="flex-1"
    />
  );

  const runDelete = (deleteFiles: boolean) => {
    if (inQueue) {
      deleteSlot.mutate({ nzoId: nzo_id, deleteFiles });
    } else {
      deleteHistory.mutate({ nzoId: nzo_id, deleteFiles });
    }
    // flow.back() pops only once the sheet has fully dismissed.
    flow.back();
  };

  return (
    <ScreenWrapper>
      <Text className="text-zinc-100 text-lg font-bold mt-2 mb-1">{name}</Text>
      <Badge label={status} variant={badgeVariant} className="self-start mb-4" />

      {/* Progress / Speed */}
      <Card className="mb-4">
        <ProgressBar
          progress={progress}
          fillColor={downloadBadgeColor(badgeVariant)}
          showLabel
          className="mb-3"
        />
        <View className="flex-row justify-between">
          {inQueue && queue?.speed?.trim() && (
            <View className="flex-row items-center gap-1">
              <Icon icon={ArrowDown} size={14} color="#3b82f6" />
              <Text className="text-zinc-300 text-sm">{queue.speed}B/s</Text>
            </View>
          )}
          {inQueue && queueSlot!.timeleft && queueSlot!.timeleft !== "0:00:00" && (
            <View className="flex-row items-center gap-1">
              <Icon icon={Clock} size={14} color="#a1a1aa" />
              <Text className="text-zinc-300 text-sm">ETA {queueSlot!.timeleft}</Text>
            </View>
          )}
        </View>
      </Card>

      {/* Info */}
      <Card className="mb-4 gap-2">
        <InfoRow
          label="Size"
          value={inQueue ? queueSlot!.size : historySlot!.size}
        />
        {inQueue && (
          <InfoRow label="Remaining" value={queueSlot!.sizeleft} />
        )}
        {inQueue && (
          <InfoRow label="Priority" value={queueSlot!.priority} />
        )}
        <InfoRow label="Category" value={category || "—"} />
        {!inQueue && historySlot!.storage && (
          <InfoRow label="Storage" value={historySlot!.storage} />
        )}
        {!inQueue && historySlot!.fail_message && (
          <InfoRow label="Error" value={historySlot!.fail_message} />
        )}
        {!inQueue && historySlot!.completed > 0 && (
          <InfoRow
            label="Completed"
            value={new Date(historySlot!.completed * 1000).toLocaleString()}
          />
        )}
      </Card>

      {/* Queue order (#515): SAB's mode=switch. */}
      {inQueue && slotPosition && (
        <Card className="mb-4">
          <View className="flex-row items-center justify-between mb-3">
            <Text className="text-zinc-100 text-sm font-semibold">Queue position</Text>
            {moveStatus === "idle" ? (
              <Text className="text-zinc-400 text-sm">
                {(slotPosition.position + 1).toLocaleString()} of{" "}
                {slotPosition.length.toLocaleString()}
              </Text>
            ) : moveStatus !== "failed" ? (
              <ActivityIndicator size="small" color="#3b82f6" />
            ) : null}
          </View>
          {/* SAB answered the move, but the queue couldn't be read after it.
              Retrying swaps this for the spinner; it is also retried on its
              own, on the snapshot's schedule. */}
          {moveStatus === "failed" && (
            <View className="gap-2 mb-3">
              <ErrorBanner error={queueView.order.error} title="Couldn't read the queue again" />
              <Button
                label="Retry"
                variant="outline"
                size="sm"
                onPress={() => void queueView.refetch()}
                className="self-center"
              />
            </View>
          )}
          <View className="flex-row gap-2 mb-2">
            {moveButton("top", "Top", ChevronsUp)}
            {moveButton("up", "Up", ChevronUp)}
          </View>
          <View className="flex-row gap-2">
            {moveButton("down", "Down", ChevronDown)}
            {moveButton("bottom", "Bottom", ChevronsDown)}
          </View>
          <Text className="text-zinc-500 text-xs mt-3">
            SABnzbd keeps jobs grouped by priority, so a move can change this
            job&apos;s priority.
          </Text>
        </Card>
      )}

      {/* Actions */}
      <View className="flex-row gap-3">
        {inQueue && (
          <Button
            label={isPaused ? "Resume" : "Pause"}
            variant="outline"
            onPress={() =>
              isPaused
                ? resumeSlot.mutate(nzo_id)
                : pauseSlot.mutate(nzo_id)
            }
            loading={pauseSlot.isPending || resumeSlot.isPending}
            icon={
              isPaused ? (
                <Icon icon={Play} size={16} color="#3b82f6" />
              ) : (
                <Icon icon={Pause} size={16} color="#f59e0b" />
              )
            }
            className="flex-1"
          />
        )}
        <Button
          label="Delete"
          variant="danger"
          onPress={() => flow.open("deleteSheet")}
          loading={deleteSlot.isPending || deleteHistory.isPending}
          icon={<Icon icon={Trash2} size={16} color="white" />}
          className="flex-1"
        />
      </View>

      <ActionSheet
        {...flow.bind("deleteSheet")}
        title={name}
        subtitle="Delete this download?"
        actions={[
          {
            label: "Delete",
            icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
            variant: "danger",
            onPress: () => runDelete(false),
          },
          {
            label: "Delete + Files",
            icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
            variant: "danger",
            onPress: () => runDelete(true),
          },
        ]}
      />
    </ScreenWrapper>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row justify-between">
      <Text className="text-zinc-500 text-sm">{label}</Text>
      <Text className="text-zinc-300 text-sm flex-1 text-right ml-4" numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}
