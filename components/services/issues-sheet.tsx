import { Modal, ScrollView, View } from "react-native";
import { CheckCircle2 } from "lucide-react-native";
import { ActionSheet, type ActionSheetAction } from "@/components/ui/action-sheet";
import { Icon } from "@/components/ui/icon";
import { EmptyState } from "@/components/ui/empty-state";
import { FilterChip } from "@/components/ui/filter-chip";
import { SheetHeader } from "@/components/ui/sheet-header";
import { ToastOverlay } from "@/components/ui/toast";
import { HealthIssueRow, useHealthTestAll } from "@/components/services/health-issue-row";
import { QueueIssueRow } from "@/components/services/queue-issue-row";
import { useSheetBottomPadding } from "@/hooks/use-bottom-inset";
import { useModalClosed } from "@/hooks/use-modal-closed";
import { healthSeverity } from "@/lib/issue-hide";
import type { ArrQueueItem } from "@/lib/arr-queue-adapter";
import type { ArrHealthIssue, ArrHealthServiceId } from "@/services/arr-health";

export type IssuesTab = "all" | "health" | "queue";

type Row =
  | { kind: "health"; issue: ArrHealthIssue; hidden: boolean; error: boolean }
  | { kind: "queue"; item: ArrQueueItem; hidden: boolean; error: boolean };

/**
 * Everything wrong on one *arr instance: its health checks and its stuck
 * grabs, with All / Health / Queue chips when it has both. A banner opens its
 * own tab, the header's issues icon opens All. All lists errors first, and
 * issues hidden on this phone last.
 *
 * A modal-flow step: a queue action leads to its confirmation, so it wires
 * `onClosed` and is only ever opened through the flow. The menu of a row
 * ("Hide…", "Actions…") opens inside this modal, so the list stays open behind
 * it.
 */
export function IssuesSheet({
  visible,
  onClose,
  onClosed,
  serviceName,
  tab,
  onTab,
  health,
  queue,
  menu,
  onHideCheck,
  onShowCheck,
  onQueueActions,
  onHideQueueItem,
  onShowQueueItem,
}: {
  visible: boolean;
  onClose: () => void;
  onClosed?: () => void;
  serviceName: string;
  tab: IssuesTab;
  onTab: (tab: IssuesTab) => void;
  // null where the screen has no health checks (Bindery).
  health: {
    serviceId: ArrHealthServiceId;
    instanceId: string;
    shown: ArrHealthIssue[];
    hidden: ArrHealthIssue[];
  } | null;
  // null where the screen has no queue (Prowlarr).
  queue: { shown: ArrQueueItem[]; hidden: ArrQueueItem[] } | null;
  menu: {
    visible: boolean;
    onClose: () => void;
    title?: string;
    subtitle?: string;
    actions: ActionSheetAction[];
  };
  onHideCheck: (issue: ArrHealthIssue) => void;
  onShowCheck: (issue: ArrHealthIssue) => void;
  onQueueActions: (item: ArrQueueItem) => void;
  onHideQueueItem: (item: ArrQueueItem) => void;
  onShowQueueItem: (item: ArrQueueItem) => void;
}) {
  const handleDismiss = useModalClosed(visible, onClosed);
  const scrollPadding = useSheetBottomPadding(16);
  const { rowProps, panel } = useHealthTestAll(visible);

  const healthRows: Row[] = health
    ? [
        ...health.shown.map((issue) => ({
          kind: "health" as const,
          issue,
          hidden: false,
          error: healthSeverity(issue) === "error",
        })),
        ...health.hidden.map((issue) => ({
          kind: "health" as const,
          issue,
          hidden: true,
          error: healthSeverity(issue) === "error",
        })),
      ]
    : [];
  const queueRow = (item: ArrQueueItem, hidden: boolean): Row => ({
    kind: "queue",
    item,
    hidden,
    error: item.severity === "error",
  });
  const queueRows: Row[] = queue
    ? [
        ...queue.shown.map((item) => queueRow(item, false)),
        ...queue.hidden.map((item) => queueRow(item, true)),
      ]
    : [];

  const both = health != null && queue != null;
  const current: IssuesTab = both ? tab : health ? "health" : "queue";
  const rows =
    current === "health"
      ? healthRows
      : current === "queue"
        ? queueRows
        : // Errors first, then warnings; hidden ones last. sort() is stable,
          // so each group keeps the service's own order.
          [...healthRows, ...queueRows].sort(
            (a, b) => rank(a) - rank(b),
          );

  const title = both
    ? `${serviceName} Issues`
    : health
      ? `${serviceName} Health`
      : `${serviceName} Queue Issues`;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      // Android back closes the menu first.
      onRequestClose={menu.visible ? menu.onClose : onClose}
      onDismiss={handleDismiss}
    >
      <View className="flex-1 bg-background">
        <SheetHeader title={title} onClose={onClose} />

        {/* Anchors ToastOverlay below the header: the root ToastContainer sits
            behind this modal (#268). */}
        <View className="flex-1">
          <ScrollView
            contentContainerClassName="px-4 py-4 gap-2"
            contentContainerStyle={scrollPadding}
            showsVerticalScrollIndicator={false}
          >
            {both ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerClassName="gap-2"
                className="mb-2 grow-0 shrink-0"
              >
                <FilterChip
                  label={`All ${healthRows.length + queueRows.length}`}
                  selected={current === "all"}
                  onPress={() => onTab("all")}
                />
                <FilterChip
                  label={`Health ${healthRows.length}`}
                  selected={current === "health"}
                  onPress={() => onTab("health")}
                />
                <FilterChip
                  label={`Queue ${queueRows.length}`}
                  selected={current === "queue"}
                  onPress={() => onTab("queue")}
                />
              </ScrollView>
            ) : null}

            {/* The sheet stays mounted while it dismisses, so a poll that
                clears the last issue can empty it out from under it. */}
            {rows.length === 0 ? (
              <EmptyState
                icon={<Icon icon={CheckCircle2} size={28} color="#22c55e" />}
                title={current === "queue" ? "Nothing stuck" : "All clear"}
                message={
                  current === "queue"
                    ? `${serviceName} has no stuck grabs right now`
                    : current === "health"
                      ? `${serviceName} has no health issues right now`
                      : `${serviceName} has no issues right now`
                }
              />
            ) : null}

            {rows.map((row, idx) =>
              row.kind === "health" ? (
                <HealthIssueRow
                  key={`h:${row.issue.source}:${idx}`}
                  issue={row.issue}
                  hidden={row.hidden}
                  onHide={() => onHideCheck(row.issue)}
                  onShow={() => onShowCheck(row.issue)}
                  {...rowProps(health!.serviceId, health!.instanceId, row.issue.source)}
                />
              ) : (
                <QueueIssueRow
                  key={`q:${row.item.id}`}
                  item={row.item}
                  hidden={row.hidden}
                  onActions={() => onQueueActions(row.item)}
                  onHide={() => onHideQueueItem(row.item)}
                  onShow={() => onShowQueueItem(row.item)}
                />
              ),
            )}
          </ScrollView>

          <ToastOverlay />
        </View>

        {panel}
        <ActionSheet inline {...menu} />
      </View>
    </Modal>
  );
}

function rank(row: Row): number {
  if (row.hidden) return 2;
  return row.error ? 0 : 1;
}
