import { Text, View } from "react-native";
import { Card } from "@/components/ui/card";
import type { SegmentOption } from "@/components/ui/segmented-control";
import {
  BANNER_MODE_OPTIONS,
  BOOL_OVERRIDE_OPTIONS,
  DefaultSegments,
  fromBoolOverride,
  toBoolOverride,
} from "@/components/settings/default-segments";
import { HiddenCheckRow } from "@/components/settings/hidden-check-row";
import { useHiddenCheckGroups } from "@/hooks/use-hidden-check-groups";
import type { ServiceId } from "@/lib/constants";
import type { IssueBannerKind, IssueBannerMode } from "@/lib/config-types";
import { useConfigStore } from "@/store/config-store";

// Which issue lists each *arr screen shows: Prowlarr has no queue, Bindery no
// health checks.
const KINDS_FOR: Partial<Record<ServiceId, IssueBannerKind[]>> = {
  radarr: ["health", "queue"],
  sonarr: ["health", "queue"],
  lidarr: ["health", "queue"],
  prowlarr: ["health"],
  bindery: ["queue"],
};

const KIND_LABEL: Record<IssueBannerKind, string> = {
  health: "Health issues",
  queue: "Queue issues",
};

const MODE_OPTIONS: readonly SegmentOption<IssueBannerMode | "inherit">[] = [
  { value: "inherit", label: "Default" },
  ...BANNER_MODE_OPTIONS,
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
  const kinds = KINDS_FOR[serviceId];
  if (!kinds) return null;

  const override = settings.perInstance?.[instanceId];
  const hidden = groups[0]?.checks ?? [];

  return (
    <Card className="gap-4 mb-4">
      <Text className="text-zinc-400 text-xs font-semibold uppercase tracking-wider">
        Issue banners
      </Text>

      {kinds.map((kind) => (
        <DefaultSegments
          key={kind}
          label={KIND_LABEL[kind]}
          defaultLabel={BANNER_MODE_OPTIONS.find((o) => o.value === settings[kind])?.label}
          options={MODE_OPTIONS}
          value={override?.[kind] ?? "inherit"}
          onChange={(v) => setOverride(instanceId, kind, v)}
        />
      ))}

      <DefaultSegments
        label="Warnings as an icon only"
        description="Errors still get a banner"
        defaultLabel={settings.warningsAsIcon ? "On" : "Off"}
        options={BOOL_OVERRIDE_OPTIONS}
        value={toBoolOverride(override?.warningsAsIcon)}
        onChange={(v) => setOverride(instanceId, "warningsAsIcon", fromBoolOverride(v))}
      />

      {kinds.includes("health") ? (
        <View>
          <Text className="text-zinc-400 text-sm mb-1">Hidden health checks</Text>
          {hidden.length === 0 ? (
            <Text className="text-zinc-500 text-sm py-1">None</Text>
          ) : (
            hidden.map((check) => (
              <HiddenCheckRow key={check.id} check={check} className="py-2" />
            ))
          )}
        </View>
      ) : null}
    </Card>
  );
}
