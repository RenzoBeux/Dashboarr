import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { BackHeader } from "@/components/common/back-header";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { InstancePickerRow } from "@/components/dashboard/widget-settings/instance-picker-row";
import { SettingsGroup } from "@/components/settings/settings-group";
import { useEnabledInstances } from "@/hooks/use-instance-target";
import { useConfigStore } from "@/store/config-store";
import { getWidgetSources, setWidgetSource, subscribeToWidgetSources, type WidgetSources } from "@/widgets/widget-sources";

export default function ReleasingSoonSettingsScreen() {
  const [sources, setSources] = useState(getWidgetSources);
  const demoMode = useConfigStore((state) => state.demoMode);
  useEffect(() => subscribeToWidgetSources(() => setSources(getWidgetSources())), []);

  return (
    <ScreenWrapper>
      <BackHeader title="Releasing Soon Widget" />
      {demoMode ? (
        <Text className="text-sm text-zinc-400">Turn off Demo Mode to choose widget sources.</Text>
      ) : (
        <SettingsGroup
          title="Calendar sources"
          footer="These choices apply to every Releasing Soon widget on this device."
        >
          <SourcePicker kind="sonarr" label="Sonarr" sources={sources} />
          <SourcePicker kind="radarr" label="Radarr" sources={sources} />
        </SettingsGroup>
      )}
    </ScreenWrapper>
  );
}

function SourcePicker({ kind, label, sources }: {
  kind: keyof WidgetSources;
  label: string;
  sources: WidgetSources;
}) {
  const instances = useEnabledInstances(kind);
  const selection = sources[kind];
  const noSelectedInstances = selection !== "all" && !instances.some((instance) => selection.includes(instance.id));

  return (
    <View className="gap-2 p-4">
      <InstancePickerRow
        serviceId={kind}
        label={label}
        scope="global"
        value={selection}
        onChange={(value) => setWidgetSource(kind, value)}
      />
      {noSelectedInstances ? (
        <Text className="text-xs text-zinc-400">The selected instances are unavailable. Choose another instance or All instances.</Text>
      ) : instances.length === 0 ? (
        <Text className="text-xs text-zinc-400">No enabled instances.</Text>
      ) : null}
    </View>
  );
}
