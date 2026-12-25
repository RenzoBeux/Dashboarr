import { Text, View } from "react-native";
import { AlertTriangle, Wrench } from "lucide-react-native";
import { Icon } from "@/components/ui/icon";
import {
  IssueHideAction,
  IssueRowAction,
  IssueRowTitle,
} from "@/components/services/issue-row-parts";
import type { ArrQueueItem } from "@/lib/arr-queue-adapter";

/** One stuck grab (#285): a blocked import, a stalled or failed download. */
export function QueueIssueRow({
  item,
  hidden,
  onActions,
  onHide,
  onShow,
}: {
  item: ArrQueueItem;
  // Hidden from the banner on this phone; listed last with "Show again".
  hidden: boolean;
  // Opens the menu with force import, remove and so on.
  onActions: () => void;
  // Opens the hide menu.
  onHide: () => void;
  onShow: () => void;
}) {
  const isError = item.severity === "error";
  return (
    <View
      className={`flex-row gap-3 bg-surface border border-border rounded-2xl p-3 ${
        hidden ? "opacity-70" : ""
      }`}
    >
      <View className="pt-0.5">
        <Icon icon={AlertTriangle} size={18} color={isError ? "#f87171" : "#fbbf24"} />
      </View>

      <View className="flex-1 gap-1">
        <IssueRowTitle title={item.title} hidden={hidden} />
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
        {item.releaseTitle !== item.title ? (
          <Text className="text-zinc-600 text-xs mt-1" numberOfLines={2}>
            {item.releaseTitle}
          </Text>
        ) : null}

        <View className="flex-row flex-wrap items-center gap-x-4 gap-y-2 mt-1">
          <IssueRowAction icon={Wrench} label="Actions…" onPress={onActions} />
          <IssueHideAction hidden={hidden} onPress={hidden ? onShow : onHide} />
        </View>
      </View>
    </View>
  );
}
