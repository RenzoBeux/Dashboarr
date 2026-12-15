import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Platform, Pressable, Text, View } from "react-native";
import {
  AlertTriangle,
  EyeOff,
  Eye,
  ExternalLink,
  Info,
  TestTube,
} from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import { TestAllResultsPanel } from "@/components/services/test-all-results-panel";
import { useUiScale } from "@/hooks/use-ui-scale";
import { useTestAllForHealth } from "@/hooks/use-arr-health";
import { lightHaptic } from "@/lib/haptics";
import { healthCheckName } from "@/lib/arr-health-names";
import {
  HEALTH_TYPE_COLOR,
  testAllTargetForHealthSource,
  type ArrHealthIssue,
  type ArrHealthServiceId,
  type ArrHealthType,
} from "@/services/arr-health";

/**
 * The "Test all" run of a health sheet: one mutation for every row, and the
 * results panel that covers the sheet while it runs (#268). The panel must be
 * rendered last inside the sheet's root view. Cleared whenever the sheet
 * closes, since the sheets stay mounted between openings.
 */
export function useHealthTestAll(visible: boolean) {
  const testAll = useTestAllForHealth();
  const [tested, setTested] = useState<{ noun: string; nouns: string } | null>(null);

  const resetTestAll = testAll.reset;
  useEffect(() => {
    if (!visible) {
      setTested(null);
      resetTestAll();
    }
  }, [visible, resetTestAll]);

  const rowProps = (serviceId: ArrHealthServiceId | null, instanceId: string, source: string) => {
    const target = serviceId != null ? testAllTargetForHealthSource(serviceId, source) : null;
    if (!target || !serviceId) return { canTest: false, testing: false, onTestAll: undefined };
    return {
      canTest: true,
      testing:
        testAll.isPending &&
        testAll.variables?.instanceId === instanceId &&
        testAll.variables?.source === source,
      onTestAll: () => {
        lightHaptic();
        setTested({ noun: target.noun, nouns: target.nouns });
        testAll.mutate({ serviceId, instanceId, source });
      },
    };
  };

  // Covers the whole sheet, header included, so the run owns the screen the
  // way a dialog would. See TestAllResultsPanel on why it isn't a nested Modal.
  const panel = (
    <TestAllResultsPanel
      visible={tested != null}
      noun={tested?.noun ?? ""}
      nouns={tested?.nouns ?? ""}
      // mutate() flips the status on the next render, so the frame between the
      // press and that flip still reads as the run being under way.
      status={testAll.status === "idle" ? "pending" : testAll.status}
      outcome={testAll.data}
      error={testAll.error}
      onClose={() => {
        setTested(null);
        testAll.reset();
      }}
    />
  );

  return { rowProps, panel };
}

/** One *arr health check: plain name, message, and its actions. */
export function HealthIssueRow({
  issue,
  canTest,
  testing,
  onTestAll,
  hidden = false,
  onHide,
  onShow,
}: {
  issue: ArrHealthIssue;
  canTest: boolean;
  testing: boolean;
  onTestAll?: () => void;
  // Hidden from the banner on this phone; listed last with "Show again".
  hidden?: boolean;
  // Opens the hide menu.
  onHide?: () => void;
  onShow?: () => void;
}) {
  const uiScale = useUiScale();
  const openWiki = () => {
    if (!issue.wikiUrl) return;
    lightHaptic();
    Linking.openURL(issue.wikiUrl).catch(() => {});
  };
  const hideAction = hidden ? onShow : onHide;

  return (
    <View
      className={`flex-row gap-3 bg-surface border border-border rounded-2xl p-3 ${
        hidden ? "opacity-70" : ""
      }`}
    >
      <View className="pt-0.5">
        <Icon icon={issueIcon(issue.type)} size={18} color={HEALTH_TYPE_COLOR[issue.type]} />
      </View>
      <View className="flex-1 gap-1">
        <View className="flex-row items-center gap-2">
          <Text className="text-zinc-200 text-sm font-semibold shrink">
            {healthCheckName(issue.source)}
          </Text>
          {hidden ? (
            <View className="flex-row items-center gap-1">
              <Icon icon={EyeOff} size={12} color="#71717a" />
              <Text className="text-zinc-500 text-xs">Hidden</Text>
            </View>
          ) : null}
        </View>
        <Text className="text-zinc-400 text-sm">{issue.message}</Text>
        {canTest || issue.wikiUrl || hideAction ? (
          <View className="flex-row flex-wrap items-center gap-x-4 gap-y-2 mt-1">
            {canTest && onTestAll ? (
              <Pressable
                onPress={onTestAll}
                disabled={testing}
                hitSlop={6}
                className="flex-row items-center gap-1.5 active:opacity-70"
              >
                {testing ? (
                  <ActivityIndicator
                    // Native spinner so it always animates (#196). iOS clamps
                    // numeric sizes, so "small" there; Android tracks the
                    // UI-scale setting.
                    size={Platform.OS === "android" ? Math.round(13 * uiScale) : "small"}
                    color="#3b82f6"
                  />
                ) : (
                  <Icon icon={TestTube} size={13} color="#3b82f6" />
                )}
                <Text className="text-primary text-sm font-medium">
                  {testing ? "Testing…" : "Test all"}
                </Text>
              </Pressable>
            ) : null}
            {issue.wikiUrl ? (
              <Pressable
                onPress={openWiki}
                hitSlop={6}
                className="flex-row items-center gap-1.5 active:opacity-70"
              >
                <Icon icon={ExternalLink} size={13} color="#3b82f6" />
                <Text className="text-primary text-sm font-medium">Open wiki</Text>
              </Pressable>
            ) : null}
            {hideAction ? (
              <Pressable
                onPress={hideAction}
                hitSlop={6}
                accessibilityRole="button"
                className="flex-row items-center gap-1.5 active:opacity-70"
              >
                <Icon icon={hidden ? Eye : EyeOff} size={13} color="#3b82f6" />
                <Text className="text-primary text-sm font-medium">
                  {hidden ? "Show again" : "Hide…"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function issueIcon(type: ArrHealthType) {
  return type === "notice" ? Info : AlertTriangle;
}
