import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import { Eye, EyeOff, type LucideIcon } from "lucide-react-native";
import { Icon } from "@/components/ui/icon";

// What a health check and a stuck grab share in the issues sheet, so both rows
// look and work the same.

/** One text button under an issue, such as "Test all" or "Hide…". */
export function IssueRowAction({
  icon,
  indicator,
  label,
  onPress,
  disabled,
}: {
  icon: LucideIcon;
  // Takes the icon's place, e.g. a spinner.
  indicator?: ReactNode;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      className="flex-row items-center gap-1.5 active:opacity-70"
    >
      {indicator ?? <Icon icon={icon} size={13} color="#3b82f6" />}
      <Text className="text-primary text-sm font-medium">{label}</Text>
    </Pressable>
  );
}

/** "Hide…", or "Show again" once hidden. */
export function IssueHideAction({ hidden, onPress }: { hidden: boolean; onPress: () => void }) {
  return (
    <IssueRowAction
      icon={hidden ? Eye : EyeOff}
      label={hidden ? "Show again" : "Hide…"}
      onPress={onPress}
    />
  );
}

/** The issue's name, marked when it is hidden on this phone. */
export function IssueRowTitle({ title, hidden }: { title: string; hidden: boolean }) {
  return (
    <View className="flex-row items-center gap-2">
      <Text className="text-zinc-200 text-sm font-semibold shrink">{title}</Text>
      {hidden ? (
        <View className="flex-row items-center gap-1">
          <Icon icon={EyeOff} size={12} color="#71717a" />
          <Text className="text-zinc-500 text-xs">Hidden</Text>
        </View>
      ) : null}
    </View>
  );
}
