import { Search, UserSearch } from "lucide-react-native";
import { ActionSheet } from "@/components/ui/action-sheet";
import { Icon } from "@/components/ui/icon";

interface ReleaseSearchSheetProps {
  visible: boolean;
  onClose: () => void;
  onClosed: () => void;
  subtitle: string;
  automaticHint?: string;
  interactiveHint?: string;
  interactiveDisabled?: boolean;
  onAutomaticSearch: () => void;
  onInteractiveSearch: () => void;
}

export function ReleaseSearchSheet({
  subtitle,
  automaticHint = "Download the best match automatically",
  interactiveHint = "Choose a release from the search results",
  interactiveDisabled,
  onAutomaticSearch,
  onInteractiveSearch,
  ...modal
}: ReleaseSearchSheetProps) {
  return (
    <ActionSheet
      {...modal}
      title="Search"
      subtitle={subtitle}
      actions={[
        {
          label: "Automatic Search",
          subtitle: automaticHint,
          icon: <Icon icon={Search} size={18} color="#a1a1aa" />,
          onPress: onAutomaticSearch,
        },
        {
          label: "Interactive Search",
          subtitle: interactiveHint,
          icon: <Icon icon={UserSearch} size={18} color="#a1a1aa" />,
          disabled: interactiveDisabled,
          onPress: onInteractiveSearch,
        },
      ]}
    />
  );
}
