import { useEffect, useMemo, useState, type ComponentType } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import {
  Ban,
  Clock,
  EyeOff,
  FolderInput,
  ListChecks,
  Search,
  Trash2,
  BellOff,
} from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import { ActionSheet, type ActionSheetAction } from "@/components/ui/action-sheet";
import { ConfirmModal, type ConfirmTone } from "@/components/common/confirm-modal";
import { toast, toastWithAction } from "@/components/ui/toast";
import { IssueBanner } from "@/components/services/issue-banner";
import { IssuesHeaderButton } from "@/components/services/issues-header-button";
import { IssuesSheet, type IssuesTab } from "@/components/services/issues-sheet";
import type { ScreenScroll } from "@/components/common/screen-scroll";
import { useModalFlow } from "@/hooks/use-modal-flow";
import { useArrInstanceHealth } from "@/hooks/use-arr-health";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import {
  useArrQueueIssues,
  useForceImportArrQueue,
  useRemoveFromArrQueue,
  type ArrQueueRemoveMode,
} from "@/hooks/use-arr-queue-issues";
import { healthCheckName } from "@/lib/arr-health-names";
import { lightHaptic, mediumHaptic } from "@/lib/haptics";
import {
  bannerRuleId,
  buildIssueView,
  checkRuleId,
  headerIconState,
  healthIssueKey,
  makeHideRule,
  resolveIssueSettings,
  type HeaderIconEntry,
  type HideChoice,
} from "@/lib/issue-hide";
import type { IssueBannerKind } from "@/lib/config-types";
import type { ArrQueueAdapter, ArrQueueItem } from "@/lib/arr-queue-adapter";
import type { ArrHealthIssue, ArrHealthServiceId } from "@/services/arr-health";
import { useConfigStore } from "@/store/config-store";
import { useIssueHideStore } from "@/store/issue-hide-store";

// Everything a stuck grab can have done to it: the three removal modes (#285)
// plus importing it anyway (#325).
type QueueActionMode = ArrQueueRemoveMode | "forceImport";

interface PendingAction {
  item: ArrQueueItem;
  mode: QueueActionMode;
}

// What the hide menu acts on: a whole banner (held on the screen) or one health
// check ("Hide…" in the issues sheet). Same menu for both.
type BannerTarget = { type: "banner"; kind: IssueBannerKind };
type CheckTarget = { type: "check"; issue: ArrHealthIssue };
type HideTarget = BannerTarget | CheckTarget;

// Confirm-dialog copy per action. "Blocklist" here means *arr marks the grab as
// failed so the release is never picked up again; the search variant
// additionally kicks off a hunt for a replacement (issue #285).
const ACTION_COPY: Record<
  QueueActionMode,
  {
    title: string;
    confirmLabel: string;
    tone: ConfirmTone;
    icon: ComponentType<any>;
    describe: (service: string) => string;
  }
> = {
  forceImport: {
    title: "Force import?",
    confirmLabel: "Force Import",
    tone: "default",
    icon: FolderInput,
    describe: (service) =>
      `${service} imports the downloaded files even though it blocked them, replacing the current file if one exists.`,
  },
  remove: {
    title: "Remove from queue?",
    confirmLabel: "Remove",
    tone: "danger",
    icon: Trash2,
    describe: (service) =>
      `${service} drops this grab and deletes it from the download client. The release stays eligible, so it can be grabbed again.`,
  },
  blocklistAndSearch: {
    title: "Blocklist and search?",
    confirmLabel: "Blocklist & Search",
    tone: "danger",
    icon: Ban,
    describe: (service) =>
      `${service} removes this grab, blocks the release so it is never grabbed again, and starts searching for a replacement.`,
  },
  blocklist: {
    title: "Blocklist release?",
    confirmLabel: "Blocklist",
    tone: "danger",
    icon: Ban,
    describe: (service) =>
      `${service} removes this grab and blocks the release so it is never grabbed again. No replacement search runs.`,
  },
};

const KIND_WORDS: Record<IssueBannerKind, [string, string]> = {
  health: ["health issue", "health issues"],
  queue: ["queue issue", "queue issues"],
};

function countLabel(kind: IssueBannerKind, count: number): string {
  const [one, many] = KIND_WORDS[kind];
  return count === 1 ? `1 ${one}` : `${count} ${many}`;
}

/**
 * The health checks and stuck grabs of an *arr screen's active instance:
 * slim banners (tap for the list, ×/swipe to hide, hold for the hide choices),
 * the header's issues icon for everything not shown as a banner, the issues
 * sheet, and the queue actions behind it. Settings › Notifications › Issue
 * banners (and each instance's override) decide what gets a banner; the hide
 * rules (store/issue-hide-store.ts) what the user put away.
 *
 * The screen places `banners` where the old banners were (in the list header),
 * `headerButton` among its header actions, and `modals` outside the list so
 * they stay mounted (#83). The whole modal chain runs through one
 * useModalFlow, per CLAUDE.md.
 */
export function useArrIssues({
  healthServiceId = null,
  queueAdapter = null,
  serviceName,
  scroll,
  headerVariant = "toolbar",
}: {
  // null where the screen has no health checks (Bindery, Jackett, NZBHydra2).
  healthServiceId?: ArrHealthServiceId | null;
  // null where it has no queue (Prowlarr).
  queueAdapter?: ArrQueueAdapter | null;
  serviceName: string;
  // For counting banners scrolled out of view under the header icon.
  scroll?: ScreenScroll;
  headerVariant?: "toolbar" | "plain";
}) {
  const router = useRouter();
  const settings = useConfigStore((s) => s.issueBanners);
  const setOverride = useConfigStore((s) => s.setInstanceIssueBannerOverride);
  const rules = useIssueHideStore((s) => s.rules);
  const hideRule = useIssueHideStore((s) => s.hide);
  const showRule = useIssueHideStore((s) => s.show);

  const { data: healthData } = useArrInstanceHealth(healthServiceId);
  const { instanceId: healthInstanceId } = useInstanceTarget(healthServiceId ?? "radarr");
  const { issues: fetchedQueue, instanceId: queueInstanceId } = useArrQueueIssues(queueAdapter);
  const removeMutation = useRemoveFromArrQueue(queueAdapter);
  const forceImportMutation = useForceImportArrQueue(queueAdapter);

  // Health and queue come from the same service on a screen.
  const instanceId = healthServiceId ? healthInstanceId : queueInstanceId;
  const kindId = healthServiceId ?? queueAdapter?.serviceId ?? null;
  const instanceName = useConfigStore((s) =>
    kindId && instanceId
      ? (s.serviceInstances[kindId]?.find((i) => i.id === instanceId)?.name ?? serviceName)
      : serviceName,
  );

  // Queue ids already removed on the service but still in the cached response
  // until the invalidated refetch lands. Without this the list reopens with the
  // row the user just handled still on it, and tapping it again fires a DELETE
  // for an id the service no longer has (404 → error toast).
  const [removedIds, setRemovedIds] = useState<number[]>([]);
  // Forget an id once the refetch confirms it's gone, so the set can't grow
  // unbounded across a long session.
  useEffect(() => {
    setRemovedIds((prev) => {
      const next = prev.filter((id) => fetchedQueue.some((i) => i.id === id));
      return next.length === prev.length ? prev : next;
    });
  }, [fetchedQueue]);
  const queueIssues = useMemo(
    () => fetchedQueue.filter((i) => !removedIds.includes(i.id)),
    [fetchedQueue, removedIds],
  );

  const resolved = resolveIssueSettings(settings, instanceId);
  const now = Date.now();
  const view = buildIssueView({
    instanceId,
    settings: resolved,
    rules,
    now,
    health: healthServiceId ? (healthData ?? []) : null,
    queue: queueAdapter ? queueIssues : null,
  });

  const flow = useModalFlow<{
    issues: void;
    // Only banners: a health check's menu opens inside the issues sheet.
    hideMenu: BannerTarget;
    itemActions: ArrQueueItem;
    confirmAction: PendingAction;
  }>();
  const [tab, setTab] = useState<IssuesTab>("all");
  // The menu inside the issues sheet. Kept while it closes, so its text doesn't
  // change during the animation.
  const [rowMenu, setRowMenu] = useState<{ open: boolean; target: CheckTarget | null }>({
    open: false,
    target: null,
  });
  const openRowMenu = (target: CheckTarget) => {
    lightHaptic();
    setRowMenu({ open: true, target });
  };
  const openIssues = (next: IssuesTab) => {
    setTab(next);
    flow.open("issues");
  };

  // --- Hiding ----------------------------------------------------------------

  const hide = (target: HideTarget, choice: HideChoice) => {
    if (!instanceId) return;
    if (target.type === "banner") {
      const kind = target.kind;
      if (choice === "always") {
        // Settings are the one place that says "never a banner": set this
        // instance to Icon instead of keeping a rule of our own.
        const previous = settings.perInstance?.[instanceId]?.[kind] ?? "inherit";
        setOverride(instanceId, kind, "icon");
        toastWithAction(
          `${kind === "health" ? "Health" : "Queue"} issues on ${instanceName} now show as an icon. Change it in its settings.`,
          { label: "Undo", onPress: () => setOverride(instanceId, kind, previous) },
        );
        return;
      }
      const group = kind === "health" ? view.health : view.queue;
      const id = bannerRuleId(instanceId, kind);
      hideRule(id, makeHideRule(choice, group?.keys ?? [], now));
      toastWithAction(
        choice === "day" ? "Hidden for 24 hours" : "Hidden until something changes",
        { label: "Undo", onPress: () => showRule(id) },
      );
      return;
    }
    const source = target.issue.source;
    const keys = (view.health?.all ?? [])
      .filter((i) => i.source === source)
      .map(healthIssueKey);
    const id = checkRuleId(instanceId, source);
    hideRule(id, makeHideRule(choice, keys, now));
    toastWithAction(
      choice === "always"
        ? `${healthCheckName(source)} hidden`
        : choice === "day"
          ? `${healthCheckName(source)} hidden for 24 hours`
          : `${healthCheckName(source)} hidden until it changes`,
      { label: "Undo", onPress: () => showRule(id) },
    );
  };

  const hideMenu = (
    target: HideTarget,
  ): { title: string; subtitle: string; actions: ActionSheetAction[] } => ({
    title:
      target.type === "banner"
        ? `Hide the ${KIND_WORDS[target.kind][1]} banner`
        : `Hide “${healthCheckName(target.issue.source)}”`,
    subtitle: "Still listed under the issues icon.",
    actions: [
      {
        label: "Hide until something changes",
        icon: <Icon icon={EyeOff} size={18} color="#a1a1aa" />,
        onPress: () => hide(target, "change"),
      },
      {
        label: "Hide for 24 hours",
        icon: <Icon icon={Clock} size={18} color="#a1a1aa" />,
        onPress: () => hide(target, "day"),
      },
      {
        label: "Always hide",
        subtitle:
          target.type === "banner"
            ? `Shows ${target.kind} issues on ${instanceName} as an icon`
            : "Until you show it again",
        icon: <Icon icon={BellOff} size={18} color="#a1a1aa" />,
        onPress: () => hide(target, "always"),
      },
    ],
  });
  const hideTarget = flow.payload("hideMenu");

  // --- Queue actions -----------------------------------------------------------

  const sheetItem = flow.payload("itemActions");
  const pending = flow.payload("confirmAction");
  const queueName = queueAdapter?.displayName ?? serviceName;

  const queueActions: ActionSheetAction[] =
    sheetItem && queueAdapter
      ? [
          // The constructive fix comes first: import the blocked download
          // anyway (#325). Only offered where it can work.
          ...(sheetItem.canForceImport && queueAdapter.forceImport
            ? [
                {
                  label: "Force import",
                  icon: <Icon icon={FolderInput} size={18} color="#34d399" />,
                  onPress: () =>
                    flow.open("confirmAction", { item: sheetItem, mode: "forceImport" as const }),
                },
              ]
            : []),
          // The by-hand fallback (#306): the release is named in a way *arr
          // can't parse, so Force import above would refuse.
          ...(sheetItem.canForceImport && queueAdapter.supportsManualImport
            ? [
                {
                  label: "Manual import",
                  subtitle: "Map the files yourself",
                  icon: <Icon icon={ListChecks} size={18} color="#a1a1aa" />,
                  onPress: () => {
                    const target = {
                      pathname: "/manual-import" as const,
                      params: {
                        service: queueAdapter.serviceId,
                        downloadId: sheetItem.downloadId!,
                        title: sheetItem.releaseTitle,
                        ...(queueInstanceId ? { instanceId: queueInstanceId } : {}),
                      },
                    };
                    // Pushing a route is a "present" for iOS's purposes, so it
                    // waits for the sheet to be fully gone — see CLAUDE.md.
                    flow.whenClear(() => router.push(target));
                  },
                },
              ]
            : []),
          {
            label: "Remove from queue",
            icon: <Icon icon={Trash2} size={18} color="#a1a1aa" />,
            onPress: () => flow.open("confirmAction", { item: sheetItem, mode: "remove" }),
          },
          // Both blocklist actions depend on the service being able to
          // blocklist during a removal; otherwise they'd silently do a plain
          // remove and the release would come straight back.
          ...(queueAdapter.supportsBlocklist !== false
            ? [
                {
                  label: "Blocklist & Search",
                  icon: <Icon icon={Search} size={18} color="#ef4444" />,
                  variant: "danger" as const,
                  onPress: () =>
                    flow.open("confirmAction", {
                      item: sheetItem,
                      mode: "blocklistAndSearch" as const,
                    }),
                },
                {
                  label: "Blocklist only",
                  icon: <Icon icon={Ban} size={18} color="#ef4444" />,
                  variant: "danger" as const,
                  onPress: () =>
                    flow.open("confirmAction", { item: sheetItem, mode: "blocklist" as const }),
                },
              ]
            : []),
        ]
      : [];

  const confirmAction = () => {
    if (!pending) return;
    const { item, mode } = pending;
    flow.close();
    const othersLeft = queueIssues.some((i) => i.id !== item.id) || (view.health?.all.length ?? 0) > 0;

    if (mode === "forceImport") {
      if (!item.downloadId) return;
      forceImportMutation.mutate(
        { downloadId: item.downloadId },
        {
          // Unlike a removal the row is NOT hidden: the import runs async on
          // the server, and hiding it would also hide an import that fails and
          // stays blocked. The invalidated refetch clears the row once *arr
          // moves it out of the blocked state.
          onSuccess: () => {
            if (othersLeft) flow.open("issues");
          },
        },
      );
      return;
    }

    removeMutation.mutate(
      { queueId: item.id, mode },
      {
        // Back to the list so several stuck grabs can be cleared in a row.
        onSuccess: () => {
          setRemovedIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
          if (othersLeft) flow.open("issues");
        },
      },
    );
  };

  // --- What the screen renders ---------------------------------------------------

  const scrolledOut: HeaderIconEntry[] =
    scroll?.bannersOut
      ? view.banners.map((b) => ({ count: b.count, severity: b.severity, acknowledged: false }))
      : [];
  const iconState = headerIconState([...view.iconEntries, ...scrolledOut]);

  const hasBanners = view.banners.length > 0;
  const setBannersBottom = scroll?.setBannersBottom;
  useEffect(() => {
    if (!hasBanners) setBannersBottom?.(null);
  }, [hasBanners, setBannersBottom]);

  const banners = hasBanners ? (
    <View
      className="gap-2 mb-4"
      onLayout={(e) => {
        const { y, height } = e.nativeEvent.layout;
        setBannersBottom?.(y + height);
      }}
    >
      {view.banners.map((b) => {
        return (
          <IssueBanner
            key={b.kind}
            label={countLabel(b.kind, b.count)}
            severity={b.severity}
            onPress={() => openIssues(b.kind)}
            onHide={() => hide({ type: "banner", kind: b.kind }, "change")}
            onHideMenu={() => flow.open("hideMenu", { type: "banner", kind: b.kind })}
          />
        );
      })}
    </View>
  ) : null;

  const headerButton = iconState ? (
    <IssuesHeaderButton state={iconState} variant={headerVariant} onPress={() => openIssues("all")} />
  ) : null;

  // Only the banners and the icon are conditional. The modals stay mounted even
  // once everything is clear: a poll that clears the last issue while one is
  // dismissing would otherwise unmount it mid-dismiss, the iOS freeze from #83.
  const modals = (
    <>
      <IssuesSheet
        {...flow.bind("issues")}
        serviceName={serviceName}
        tab={tab}
        onTab={setTab}
        health={
          healthServiceId && instanceId
            ? {
                serviceId: healthServiceId,
                instanceId,
                shown: view.health?.shown ?? [],
                hidden: view.health?.hiddenOne ?? [],
              }
            : null
        }
        queue={queueAdapter ? queueIssues : null}
        menu={{
          visible: rowMenu.open,
          onClose: () => setRowMenu((m) => ({ ...m, open: false })),
          ...(rowMenu.target ? hideMenu(rowMenu.target) : { actions: [] }),
        }}
        onHideCheck={(issue) => openRowMenu({ type: "check", issue })}
        onShowCheck={(issue) => {
          if (!instanceId) return;
          showRule(checkRuleId(instanceId, issue.source));
          toast(`${healthCheckName(issue.source)} shows in the banner again`, "info");
        }}
        onSelectQueueItem={(item) => {
          mediumHaptic();
          flow.open("itemActions", item);
        }}
      />

      <ActionSheet
        {...flow.bind("hideMenu")}
        {...(hideTarget ? hideMenu(hideTarget) : { actions: [] })}
      />

      <ActionSheet
        {...flow.bind("itemActions")}
        title={sheetItem?.title}
        subtitle={sheetItem?.statusLabel}
        actions={queueActions}
      />

      <ConfirmModal
        {...flow.bind("confirmAction")}
        title={pending ? ACTION_COPY[pending.mode].title : ""}
        message={
          pending
            ? `${ACTION_COPY[pending.mode].describe(queueName)}\n\n${pending.item.releaseTitle}`
            : ""
        }
        icon={pending ? ACTION_COPY[pending.mode].icon : Trash2}
        tone={pending ? ACTION_COPY[pending.mode].tone : "danger"}
        confirmLabel={pending ? ACTION_COPY[pending.mode].confirmLabel : undefined}
        onConfirm={confirmAction}
      />
    </>
  );

  return { banners, headerButton, modals };
}
