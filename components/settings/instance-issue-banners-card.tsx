import { Pressable, Text, View } from "react-native";
import { Card } from "@/components/ui/card";
import { toast } from "@/components/ui/toast";
import { DefaultSegments } from "@/components/settings/default-segments";
import { useHiddenCheckGroups } from "@/hooks/use-hidden-check-groups";
import { healthCheckName } from "@/lib/arr-health-names";
import { lightHaptic } from "@/lib/haptics";
import type { ServiceId } from "@/lib/constants";
import type { IssueBannerKind, IssueBannerMode } from "@/lib/config-types";
import { useConfigStore } from "@/store/config-store";
import { describeHideRule, useIssueHideStore } from "@/store/issue-hide-store";

// Which issue lists each *arr screen shows: Prowlarr has no queue, Bindery no
// health checks.
const KINDS_FOR: Partial<Record<ServiceId, IssueBannerKind[]>> = {
  radarr: ["health", "queue"],
  sonarr: ["health", "queue"],
  lidarr: ["health", "queue"],
  prowlarr: ["health"],
  bindery: ["queue"],
};

const MODE_NAME: Record<IssueBannerMode, string> = { banner: "Banner", icon: "Icon", off: "Off" };
const KIND_LABEL: Record<IssueBannerKind, string> = {
  health: "Health issues",
  queue: "Queue issues",
};

type ModeChoice = IssueBannerMode | "inherit";
const MODE_OPTIONS: readonly { value: ModeChoice; label: string }[] = [
  { value: "inherit", label: "Default" },
  { value: "banner", label: "Banner" },
  { value: "icon", label: "Icon" },
  { value: "off", label: "Off" },
];

type BoolChoice = "inherit" | "on" | "off";
const BOOL_OPTIONS: readonly { value: BoolChoice; label: string }[] = [
  { value: "inherit", label: "Default" },
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];

/**
 * One instance's override of Settings › Notifications › Issue banners, plus
 * the health checks hidden on it. Renders nothing for kinds without an issues
 * screen.
 */
export function InstanceIssueBannersCard({
  serviceId,
  instanceId,
}: {
  serviceId: ServiceId;
  instanceId: string;
}) {
  const settings = useConfigStore((s) => s.issueBanners);
  const setOverride = useConfigStore((s) => s.setInstanceIssueBannerOverride);
  const groups = useHiddenCheckGroups(instanceId);
  const show = useIssueHideStore((s) => s.show);
  const kinds = KINDS_FOR[serviceId];
  if (!kinds) return null;

  const override = settings.perInstance?.[instanceId];
  const hidden = groups[0]?.checks ?? [];
  const warnOverride = override?.warningsAsIcon;

  return (
    <Card className="gap-4 mb-4">
      <Text className="text-zinc-400 text-xs font-semibold uppercase tracking-wider">
        Issue banners
      </Text>

      {kinds.map((kind) => (
        <DefaultSegments
          key={kind}
          label={KIND_LABEL[kind]}
          defaultLabel={MODE_NAME[settings[kind]]}
          options={MODE_OPTIONS}
          value={override?.[kind] ?? "inherit"}
          onChange={(v) => setOverride(instanceId, kind, v)}
        />
      ))}

      <DefaultSegments
        label="Warnings as an icon only"
        description="Errors still get a banner"
        defaultLabel={settings.warningsAsIcon ? "On" : "Off"}
        options={BOOL_OPTIONS}
        value={warnOverride === undefined ? "inherit" : warnOverride ? "on" : "off"}
        onChange={(v) => setOverride(instanceId, "warningsAsIcon", v === "inherit" ? "inherit" : v === "on")}
      />

      {kinds.includes("health") ? (
        <View>
          <Text className="text-zinc-400 text-sm mb-1">Hidden health checks</Text>
          {hidden.length === 0 ? (
            <Text className="text-zinc-500 text-sm py-1">None</Text>
          ) : (
            hidden.map((check) => (
              <View key={check.id} className="flex-row items-center gap-3 py-2">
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
            ))
          )}
        </View>
      ) : null}
    </Card>
  );
}
