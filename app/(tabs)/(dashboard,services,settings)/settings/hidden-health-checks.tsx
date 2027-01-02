import { EyeOff } from "lucide-react-native";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { BackHeader } from "@/components/common/back-header";
import { HiddenCheckRow } from "@/components/settings/hidden-check-row";
import { SettingsGroup } from "@/components/settings/settings-group";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { useHiddenCheckGroups } from "@/hooks/use-hidden-check-groups";

// Every health check hidden on this phone, by instance, with "Show again".
export default function HiddenHealthChecksScreen() {
  const groups = useHiddenCheckGroups();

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
            <HiddenCheckRow key={check.id} check={check} className="px-4 py-3" />
          ))}
        </SettingsGroup>
      ))}
    </ScreenWrapper>
  );
}
