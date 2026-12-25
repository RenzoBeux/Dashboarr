import { Pressable, Text, View } from "react-native";
import { toast } from "@/components/ui/toast";
import { healthCheckName } from "@/lib/arr-health-names";
import { lightHaptic } from "@/lib/haptics";
import {
  describeHideRule,
  useIssueHideStore,
  type HiddenCheck,
} from "@/store/issue-hide-store";

/** A health check hidden on this phone, with "Show again". */
export function HiddenCheckRow({
  check,
  className,
}: {
  check: HiddenCheck;
  // The row's padding.
  className: string;
}) {
  const show = useIssueHideStore((s) => s.show);
  const name = healthCheckName(check.source);
  return (
    <View className={`flex-row items-center gap-3 ${className}`}>
      <View className="flex-1">
        <Text className="text-zinc-100 text-base">{name}</Text>
        <Text className="text-zinc-500 text-xs">{describeHideRule(check.rule)}</Text>
      </View>
      <Pressable
        onPress={() => {
          lightHaptic();
          show(check.id);
          toast(`${name} is no longer hidden`, "info");
        }}
        hitSlop={8}
        accessibilityRole="button"
        className="active:opacity-60"
      >
        <Text className="text-primary text-sm font-semibold">Show again</Text>
      </Pressable>
    </View>
  );
}
