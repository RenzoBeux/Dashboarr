import { useEffect, useState } from "react";
import { useLocalSearchParams } from "expo-router";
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
import { formatBytes, relativeDate } from "@/lib/utils";
import {
  maintainerrActionDate,
  maintainerrActionVerb,
  maintainerrCanRunAction,
  maintainerrMediaTitle,
} from "@/services/maintainerr-api";
import type { MaintainerrCollection, MaintainerrCollectionMedia } from "@/lib/types";

// Row glyphs for the per-item "run action" button, mirroring the overview's mapping.
const RUN_ICON: Record<"delete" | "unmonitor" | "quality", LucideIcon> = {
  delete: Trash2,
  unmonitor: EyeOff,
  quality: SlidersHorizontal,
};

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
  // One per-row pending set shared by both buttons: a row in flight disables
  // both actions until it resolves. Tracked per item rather than read off the
  // mutations' variables, which only hold the latest call.
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());

  const markPending = (mediaServerId: string) => setPending((prev) => new Set(prev).add(mediaServerId));
  const unmarkPending = (mediaServerId: string) =>
    setPending((prev) => {
      const next = new Set(prev);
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
    markPending(mediaServerId);
    // mutateAsync, not mutate's per-call callbacks: those fire only for the
    // latest call, so overlapping excludes would drop the earlier toast.
    try {
      await exclude.mutateAsync({ collectionId: id, mediaServerId });
      toast(`${title} excluded`);
    } catch (err) {
      toastError(`Couldn't exclude ${title}`, err);
    } finally {
      unmarkPending(mediaServerId);
    }
  };

  const confirmRun = async () => {
    const target = runTarget;
    setRunVisible(false);
    if (!target || !collection) return;
    mediumHaptic();
    const title = mediaTitle(target);
    const mediaServerId = target.mediaServerId;
    const { verb } = maintainerrActionVerb(collection.arrAction);
    markPending(mediaServerId);
    try {
      await run.mutateAsync({ collectionId: id, mediaServerId });
      toast(`${title} — ${verb.toLowerCase()} complete`);
    } catch (err) {
      toastError(`Couldn't ${verb.toLowerCase()} ${title}`, err);
    } finally {
      unmarkPending(mediaServerId);
    }
  };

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
                busy={pending.has(item.mediaServerId)}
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
        title={
          collection
            ? `Run: ${maintainerrActionVerb(collection.arrAction).verb}`
            : "Run action"
        }
        message={`${
          runTarget ? mediaTitle(runTarget) : "This item"
        } — ${
          collection ? maintainerrActionVerb(collection.arrAction).verb.toLowerCase() : "run"
        } now, ignoring the collection's schedule? Maintainerr runs the collection's action immediately.`}
        icon={collection ? RUN_ICON[maintainerrActionVerb(collection.arrAction).icon] : undefined}
        tone={
          collection && maintainerrActionVerb(collection.arrAction).destructive ? "danger" : "default"
        }
        confirmLabel={collection ? maintainerrActionVerb(collection.arrAction).verb : "Run"}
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
  busy,
  onExclude,
  onRun,
}: {
  item: MaintainerrCollectionMedia;
  collection: MaintainerrCollection | undefined;
  busy: boolean;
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
      {collection ? (
        maintainerrCanRunAction(collection.arrAction) ? (
          <Pressable
            onPress={onRun}
            disabled={busy}
            hitSlop={6}
            className="flex-row items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 active:opacity-70"
          >
            {busy ? (
              <Spinner size={14} />
            ) : (
              <Icon icon={RUN_ICON[maintainerrActionVerb(collection.arrAction).icon]} size={14} color="#a1a1aa" />
            )}
            <Text className="text-zinc-200 text-xs font-medium">Run</Text>
          </Pressable>
        ) : null
      ) : null}
      <Pressable
        onPress={onExclude}
        disabled={busy}
        hitSlop={6}
        className="flex-row items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-1.5 active:opacity-70"
      >
        {busy ? <Spinner size={14} /> : <Icon icon={ShieldCheck} size={14} color="#a1a1aa" />}
        <Text className="text-zinc-200 text-xs font-medium">Exclude</Text>
      </Pressable>
    </View>
  );
}
