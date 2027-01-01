import { useEffect, useState } from "react";
import { useLocalSearchParams } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { Pressable, Text, View } from "react-native";
import { EyeOff, ShieldCheck, SlidersHorizontal, Trash2 } from "lucide-react-native";
import type { LucideIcon } from "lucide-react-native";
import { BackHeader } from "@/components/common/back-header";
import { ConfirmModal } from "@/components/common/confirm-modal";
import { ErrorBanner } from "@/components/common/error-banner";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { usePullToRefresh } from "@/components/common/pull-to-refresh";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { SkeletonCardContent } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { toast, toastError } from "@/components/ui/toast";
import {
  useExcludeMaintainerrMedia,
  useMaintainerrCollectionMedia,
  useMaintainerrCollections,
  useRunMaintainerrAction,
} from "@/hooks/use-maintainerr";
import { lightHaptic, mediumHaptic } from "@/lib/haptics";
import { isAbortError } from "@/lib/http-client";
import { formatBytes, relativeDate } from "@/lib/utils";
import {
  maintainerrActionDate,
  maintainerrActionVerb,
  maintainerrCanRunAction,
  maintainerrMediaTitle,
  type MaintainerrActionVerb,
} from "@/services/maintainerr-api";
import type { MaintainerrCollection, MaintainerrCollectionMedia } from "@/lib/types";

// Row glyphs for the per-item "run action" button, mirroring the overview's mapping.
const RUN_ICON: Record<MaintainerrActionVerb["icon"], LucideIcon> = {
  delete: Trash2,
  unmonitor: EyeOff,
  quality: SlidersHorizontal,
};

type PendingAction = "run" | "exclude";

// Aborting a handle request stops us waiting, not Maintainerr: the action keeps
// running there. Our own 120s limit aborts; the OS can also give up first.
function lostTrackOfRun(err: unknown): boolean {
  return isAbortError(err) || (err instanceof TypeError && /timed out/i.test(err.message));
}

export default function MaintainerrCollectionScreen() {
  const { collectionId } = useLocalSearchParams<{ collectionId: string }>();
  const id = Number(collectionId);
  const { refreshing, onRefresh } = usePullToRefresh([["maintainerr"]]);
  const { data: collections } = useMaintainerrCollections();
  const collection = collections?.find((c) => c.id === id);

  const {
    data,
    isLoading,
    error,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = useMaintainerrCollectionMedia(id);
  const items = data?.pages.flatMap((p) => p.items) ?? [];
  const total = data?.pages[0]?.totalSize;

  // Maintainerr pages the collection's rows in SQL and only then drops the ones
  // whose media-server metadata didn't resolve, so a page can come back empty
  // (or short) while later pages hold media. Skip past an empty page instead of
  // reading it as the end; a failed fetch stops the chain so it can't loop.
  const lastPage = data?.pages[data.pages.length - 1];
  useEffect(() => {
    if (lastPage && lastPage.items.length === 0 && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) {
      fetchNextPage();
    }
  }, [lastPage, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  // Target and visibility are separate so the modal's message doesn't flash to
  // the fallback while it fades out after confirm/cancel. Kept separate per
  // action so the two modals never chain or clobber each other's state.
  const [excludeTarget, setExcludeTarget] = useState<MaintainerrCollectionMedia | null>(null);
  const [excludeVisible, setExcludeVisible] = useState(false);
  const [runTarget, setRunTarget] = useState<MaintainerrCollectionMedia | null>(null);
  const [runVisible, setRunVisible] = useState(false);
  const exclude = useExcludeMaintainerrMedia();
  const run = useRunMaintainerrAction();
  const queryClient = useQueryClient();
  // Which action each row has in flight, tracked per item rather than read off
  // the mutations' variables, which only hold the latest call.
  const [pending, setPending] = useState<ReadonlyMap<string, PendingAction>>(new Map());
  // Maintainerr runs one collection action at a time. A second Run while one is
  // in flight answers 409 at once (the handle route only tries its execution
  // lock), and an Exclude queues behind it for up to 30s, past our 15s request
  // limit. So any pending action disables Run on every row, and a pending Run
  // disables Exclude too.
  const runInFlight = [...pending.values()].includes("run");

  const markPending = (mediaServerId: string, action: PendingAction) =>
    setPending((prev) => new Map(prev).set(mediaServerId, action));
  const unmarkPending = (mediaServerId: string) =>
    setPending((prev) => {
      const next = new Map(prev);
      next.delete(mediaServerId);
      return next;
    });

  const confirmExclude = async () => {
    const target = excludeTarget;
    setExcludeVisible(false);
    if (!target) return;
    mediumHaptic();
    const title = mediaTitle(target);
    const mediaServerId = target.mediaServerId;
    markPending(mediaServerId, "exclude");
    // mutateAsync, not mutate's per-call callbacks: those fire only for the
    // latest call, so overlapping excludes would drop the earlier toast.
    try {
      await exclude.mutateAsync({ collectionId: id, mediaServerId });
      toast(`${title} excluded`);
    } catch (err) {
      toastError(`Couldn't exclude ${title}`, err, (message) => `${title}: ${message}`);
    } finally {
      unmarkPending(mediaServerId);
    }
  };

  const confirmRun = async () => {
    const target = runTarget;
    setRunVisible(false);
    if (!target) return;
    // A refetch dropped the collection (deleted on the server) while the
    // confirm was open.
    if (!collection) {
      toastError("This collection no longer exists");
      return;
    }
    mediumHaptic();
    const title = mediaTitle(target);
    const mediaServerId = target.mediaServerId;
    const { verb } = maintainerrActionVerb(collection.arrAction, collection.type);
    markPending(mediaServerId, "run");
    try {
      await run.mutateAsync({ collectionId: id, mediaServerId });
      toast(`${verb} done: ${title}`);
    } catch (err) {
      if (lostTrackOfRun(err)) {
        toast(`Maintainerr is still working on ${title}. Pull to refresh in a moment to confirm.`, "info");
        // The mutation only refreshes on success; the row may already be gone.
        queryClient.invalidateQueries({ queryKey: ["maintainerr"] });
      } else {
        toastError(`Couldn't ${verb.toLowerCase()} ${title}`, err, (message) => `${title}: ${message}`);
      }
    } finally {
      unmarkPending(mediaServerId);
    }
  };

  const runVerb = collection ? maintainerrActionVerb(collection.arrAction, collection.type) : null;

  return (
    <ScreenWrapper refreshing={refreshing} onRefresh={onRefresh}>
      <BackHeader title={collection?.title ?? "Collection"} />

      <Card>
        <CardHeader>
          <View className="flex-row items-center gap-2">
            <CardTitle>Media</CardTitle>
            {/* The worker only handles active collections, so nothing here is scheduled. */}
            {collection && !collection.isActive ? <Badge label="Inactive" variant="paused" /> : null}
          </View>
          {total != null ? <Text className="text-zinc-500 text-xs tabular-nums">{total}</Text> : null}
        </CardHeader>

        {isLoading ? (
          <SkeletonCardContent rows={4} />
        ) : error && items.length === 0 ? (
          <ErrorBanner error={error} title="Couldn't load this collection" />
        ) : items.length === 0 && !hasNextPage ? (
          <EmptyState compact title="Nothing in this collection" />
        ) : items.length === 0 ? (
          // Still skipping empty pages (see the effect above).
          <SkeletonCardContent rows={4} />
        ) : (
          <View className="gap-3">
            {items.map((item) => (
              <MediaRow
                key={item.id}
                item={item}
                collection={collection}
                pendingAction={pending.get(item.mediaServerId)}
                runDisabled={pending.size > 0}
                excludeDisabled={pending.has(item.mediaServerId) || runInFlight}
                onExclude={() => {
                  setExcludeTarget(item);
                  setExcludeVisible(true);
                }}
                onRun={() => {
                  setRunTarget(item);
                  setRunVisible(true);
                }}
              />
            ))}

            {hasNextPage && (
              <Pressable
                onPress={() => {
                  lightHaptic();
                  fetchNextPage();
                }}
                disabled={isFetchingNextPage}
                className="items-center py-2 active:opacity-70"
              >
                {isFetchingNextPage ? (
                  <Spinner size={18} />
                ) : (
                  <Text className="text-primary text-sm font-medium">Load more</Text>
                )}
              </Pressable>
            )}
          </View>
        )}
      </Card>

      <ConfirmModal
        visible={excludeVisible}
        title="Exclude from collection"
        message={`Keep ${excludeTarget ? mediaTitle(excludeTarget) : "this item"} out of ${
          collection?.title ?? "this collection"
        }? Maintainerr removes it now and the collection's rules skip it from then on.`}
        icon={ShieldCheck}
        confirmLabel="Exclude"
        onConfirm={confirmExclude}
        onCancel={() => setExcludeVisible(false)}
      />

      <ConfirmModal
        visible={runVisible}
        title={runVerb ? `Run: ${runVerb.verb}` : "Run action"}
        message={`Run "${runVerb ? runVerb.verb.toLowerCase() : "the collection's action"}" on ${
          runTarget ? mediaTitle(runTarget) : "this item"
        } now, without waiting for the collection's schedule?`}
        icon={runVerb ? RUN_ICON[runVerb.icon] : undefined}
        tone={runVerb?.destructive ? "danger" : "default"}
        confirmLabel="Run Now"
        onConfirm={confirmRun}
        onCancel={() => setRunVisible(false)}
      />
    </ScreenWrapper>
  );
}

function mediaTitle(item: MaintainerrCollectionMedia): string {
  const title = maintainerrMediaTitle(item.mediaData);
  if (!title) return "this item";
  return item.mediaData?.year ? `${title} (${item.mediaData.year})` : title;
}

function MediaRow({
  item,
  collection,
  pendingAction,
  runDisabled,
  excludeDisabled,
  onExclude,
  onRun,
}: {
  item: MaintainerrCollectionMedia;
  collection: MaintainerrCollection | undefined;
  pendingAction: PendingAction | undefined;
  runDisabled: boolean;
  excludeDisabled: boolean;
  onExclude: () => void;
  onRun: () => void;
}) {
  // When the worker acts on this item; what it does is already on the
  // collection row, so the date alone is shown ("Scheduled", the Overview's word).
  // An inactive collection is never handled, so it has no date.
  const actionDate = collection?.isActive
    ? maintainerrActionDate(item.addDate, collection.arrAction, collection.deleteAfterDays)
    : null;
  const details = [
    actionDate ? `Scheduled ${relativeDate(actionDate.toISOString())}` : null,
    item.sizeBytes ? formatBytes(item.sizeBytes) : null,
  ].filter(Boolean);
  // Maintainerr's own UI offers the trigger only for members its rules added
  // (MediaModal's canTriggerRuleAction), so a manually added one gets Exclude only.
  const runIcon =
    collection && maintainerrCanRunAction(collection.arrAction) && !item.isManual
      ? RUN_ICON[maintainerrActionVerb(collection.arrAction, collection.type).icon]
      : null;

  return (
    <View className="flex-row items-center gap-3">
      <View className="flex-1 gap-0.5">
        <Text className="text-zinc-100 text-sm font-medium" numberOfLines={1}>
          {maintainerrMediaTitle(item.mediaData) ?? `Item ${item.mediaServerId}`}
          {item.mediaData?.year ? <Text className="text-zinc-500 font-normal"> ({item.mediaData.year})</Text> : null}
        </Text>
        {details.length > 0 ? (
          <Text className="text-zinc-500 text-xs" numberOfLines={1}>
            {details.join(" · ")}
          </Text>
        ) : null}
      </View>
      {runIcon ? (
        <RowButton
          label="Run"
          icon={runIcon}
          pending={pendingAction === "run"}
          disabled={runDisabled}
          onPress={onRun}
        />
      ) : null}
      <RowButton
        label="Exclude"
        icon={ShieldCheck}
        pending={pendingAction === "exclude"}
        disabled={excludeDisabled}
        onPress={onExclude}
      />
    </View>
  );
}

function RowButton({
  label,
  icon,
  pending,
  disabled,
  onPress,
}: {
  label: string;
  icon: LucideIcon;
  pending: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      className={`flex-row items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 active:opacity-70 ${
        disabled && !pending ? "opacity-50" : ""
      }`}
    >
      {pending ? <Spinner size={14} /> : <Icon icon={icon} size={14} color="#a1a1aa" />}
      <Text className="text-zinc-200 text-xs font-medium">{label}</Text>
    </Pressable>
  );
}
