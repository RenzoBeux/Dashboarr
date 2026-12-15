import { Pressable, Text, View } from "react-native";
import { AlertTriangle, ChevronRight } from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import type { ArrQueueItem } from "@/lib/arr-queue-adapter";

/** One stuck grab (#285): a blocked import, a stalled or failed download. */
export function QueueIssueRow({
  item,
  onPress,
}: {
  item: ArrQueueItem;
  onPress: () => void;
}) {
  const isError = item.severity === "error";
  return (
    <Pressable
      onPress={onPress}
      className="flex-row gap-3 bg-surface border border-border rounded-2xl p-3 active:opacity-70"
    >
      <View className="pt-0.5">
        <Icon icon={AlertTriangle} size={18} color={isError ? "#f87171" : "#fbbf24"} />
      </View>

      <View className="flex-1 gap-1">
        <Text className="text-zinc-200 text-sm font-semibold" numberOfLines={2}>
          {item.title}
        </Text>
        {item.subtitle ? <Text className="text-zinc-500 text-xs">{item.subtitle}</Text> : null}

        <Text className={`text-xs font-semibold ${isError ? "text-red-300" : "text-amber-200"}`}>
          {item.statusLabel}
        </Text>

        {item.messages.map((message, idx) => (
          <Text key={idx} className="text-zinc-400 text-sm">
            {message}
          </Text>
        ))}

        {/* The release name is what the removal actions act on, so it stays
            visible even though the media title leads the row. */}
        <Text className="text-zinc-600 text-xs mt-1" numberOfLines={2}>
          {item.releaseTitle}
        </Text>
      </View>

      <View className="justify-center">
        <Icon icon={ChevronRight} size={16} color="#71717a" />
      </View>
    </Pressable>
  );
}
