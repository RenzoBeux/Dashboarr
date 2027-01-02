import { Modal, View, Text, ScrollView } from "react-native";
import { CheckCircle2 } from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import { EmptyState } from "@/components/ui/empty-state";
import { SheetHeader } from "@/components/ui/sheet-header";
import { ToastOverlay } from "@/components/ui/toast";
import { HealthIssueRow, useHealthTestAll } from "@/components/services/health-issue-row";
import { useSheetBottomPadding } from "@/hooks/use-bottom-inset";
import type { ArrHealthServiceId } from "@/services/arr-health";
import type { ArrInstanceHealth } from "@/hooks/use-arr-health";

interface HealthIssuesSheetProps {
  visible: boolean;
  // Service kind of the listed instances; routes the "Test all" action (#268).
  // null when closed.
  serviceId: ArrHealthServiceId | null;
  // Display name of the tapped service kind (e.g. "Sonarr").
  serviceName: string;
  // Instances that currently have actionable health issues. null when closed.
  instances: ArrInstanceHealth[] | null;
  onClose: () => void;
}

// The dashboard Health alerts card's sheet, across several instances. The
// *arr screens use IssuesSheet instead, which can also hide checks.
// Read-only, non-chaining info sheet → plain props/useState (no useModalFlow),
// per the modal-sequencing rules in CLAUDE.md.
export function HealthIssuesSheet({
  visible,
  serviceId,
  serviceName,
  instances,
  onClose,
}: HealthIssuesSheetProps) {
  // Only label each section by instance when there's more than one to
  // disambiguate; a single-instance setup needs no header noise.
  const showInstanceNames = (instances?.length ?? 0) > 1;
  const scrollPadding = useSheetBottomPadding(16);
  const { rowProps, panel } = useHealthTestAll(visible);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View className="flex-1 bg-background">
        <SheetHeader title={`${serviceName} Health`} onClose={onClose} />

        {/* The wrapper anchors ToastOverlay just below the header — the root
            ToastContainer sits behind this modal, so "Test all" results would
            otherwise be invisible while the sheet is open (#268). */}
        <View className="flex-1">
          <ScrollView
            contentContainerClassName="px-4 py-4 gap-4"
            contentContainerStyle={scrollPadding}
            showsVerticalScrollIndicator={false}
          >
            {/* The callers keep this sheet mounted while it dismisses, so a poll
              that resolves the last issue can empty it out from under an open
              sheet. Say so rather than showing a blank pane. */}
            {instances?.every((inst) => inst.issues.length === 0) ? (
              <EmptyState
                icon={<Icon icon={CheckCircle2} size={28} color="#22c55e" />}
                title="All clear"
                message={`${serviceName} has no health issues right now`}
              />
            ) : null}

            {instances?.map((inst) => (
              <View key={inst.instanceId} className="gap-2">
                {showInstanceNames ? (
                  <Text className="text-zinc-400 text-xs font-semibold uppercase tracking-wide">
                    {inst.instanceName}
                  </Text>
                ) : null}
                {inst.issues.map((issue, idx) => (
                  <HealthIssueRow
                    key={`${issue.source}:${idx}`}
                    issue={issue}
                    {...rowProps(serviceId, inst.instanceId, issue.source)}
                  />
                ))}
              </View>
            ))}
          </ScrollView>

          <ToastOverlay />
        </View>

        {panel}
      </View>
    </Modal>
  );
}
