import { Text, View } from "react-native";
import type { IssueBannerMode } from "@/lib/config-types";
import { lightHaptic } from "@/lib/haptics";
import { SegmentedControl, type SegmentOption } from "@/components/ui/segmented-control";

export type BoolOverride = "inherit" | "on" | "off";

/** Segments for a per-instance override of an on/off setting. */
export const BOOL_OVERRIDE_OPTIONS: readonly SegmentOption<BoolOverride>[] = [
  { value: "inherit", label: "Default" },
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];

export function toBoolOverride(value: boolean | undefined): BoolOverride {
  return value === undefined ? "inherit" : value ? "on" : "off";
}

export function fromBoolOverride(value: BoolOverride): boolean | "inherit" {
  return value === "inherit" ? value : value === "on";
}

export const BANNER_MODE_OPTIONS: readonly SegmentOption<IssueBannerMode>[] = [
  { value: "banner", label: "Banner" },
  { value: "icon", label: "Icon" },
  { value: "off", label: "Off" },
];

/**
 * A labelled segmented setting. With `defaultLabel` it is a per-instance
 * override: the options should start with a "Default" segment, and the caption
 * says what Default currently means ("Default is On").
 *
 * `inset`: inside a SettingsGroup row (px-4 py-3). Leave it off inside a
 * padded Card.
 */
export function DefaultSegments<T extends string>({
  label,
  description,
  defaultLabel,
  options,
  value,
  onChange,
  disabled = false,
  inset = false,
}: {
  label: string;
  description?: string;
  defaultLabel?: string;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
  inset?: boolean;
}) {
  return (
    <View className={`gap-2 ${inset ? "px-4 py-3" : ""}`}>
      <View>
        <View className="flex-row items-baseline gap-2">
          <Text className="text-zinc-100 text-base flex-1">{label}</Text>
          {defaultLabel ? (
            <Text className="text-zinc-500 text-xs">{`Default is ${defaultLabel}`}</Text>
          ) : null}
        </View>
        {description ? <Text className="text-zinc-500 text-xs">{description}</Text> : null}
      </View>
      {/* Up to four short labels (Default | Banner | Icon | Off) still fit as
          equal segments at the largest UI scale. */}
      <SegmentedControl
        options={options}
        value={value}
        onChange={(next) => {
          lightHaptic();
          onChange(next);
        }}
        disabled={disabled}
        scrollThreshold={4}
      />
    </View>
  );
}
