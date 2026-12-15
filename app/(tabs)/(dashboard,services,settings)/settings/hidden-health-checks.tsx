import { Pressable, Text, View } from "react-native";
import { EyeOff } from "lucide-react-native";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { BackHeader } from "@/components/common/back-header";
import { SettingsGroup } from "@/components/settings/settings-group";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { toast } from "@/components/ui/toast";
import { healthCheckName } from "@/lib/arr-health-names";
import { lightHaptic } from "@/lib/haptics";
import { useHiddenCheckGroups } from "@/hooks/use-hidden-check-groups";
import { describeHideRule, useIssueHideStore } from "@/store/issue-hide-store";

// Every health check hidden on this phone, by instance, with "Show again".
export default function HiddenHealthChecksScreen() {
  const groups = useHiddenCheckGroups();
  const show = useIssueHideStore((s) => s.show);

  return (
    <ScreenWrapper>
      <BackHeader title="Hidden health checks" />

      {groups.length === 0 ? (
        <EmptyState
          icon={<Icon icon={EyeOff} size={28} color="#71717a" />}
          title="No hidden health checks"
          message="Hide a check from the issues list on a Radarr, Sonarr, Lidarr or Prowlarr screen."
        />
      ) : null}

      {groups.map((group) => (
        <SettingsGroup key={group.instanceId} title={group.instanceName}>
          {group.checks.map((check) => (
            <View key={check.id} className="flex-row items-center px-4 py-3 gap-3">
              <View className="flex-1">
                <Text className="text-zinc-100 text-base">{healthCheckName(check.source)}</Text>
                <Text className="text-zinc-500 text-xs">{describeHideRule(check.rule)}</Text>
              </View>
              <Pressable
                onPress={() => {
                  lightHaptic();
                  show(check.id);
                  toast(`${healthCheckName(check.source)} shows in the banner again`, "info");
                }}
                hitSlop={8}
                accessibilityRole="button"
                className="active:opacity-60"
              >
                <Text className="text-primary text-sm font-semibold">Show again</Text>
              </Pressable>
            </View>
          ))}
        </SettingsGroup>
      ))}
    </ScreenWrapper>
  );
}
