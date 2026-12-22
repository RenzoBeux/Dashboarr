import { ScrollView, Text, View } from "react-native";
import { Image } from "expo-image";
import { User } from "lucide-react-native";
import { ExpandableText } from "@/components/common/expandable-text";
import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icon";
import { SectionLabel } from "@/components/ui/section-label";
import { getProfileUrl } from "@/services/overseerr-api";
import type { OverseerrMediaResult, OverseerrMovieDetails, OverseerrTVDetails } from "@/lib/types";
import {
  buildSeerrMediaFacts,
  extractCast,
  extractCrewGroups,
  extractMovieReleaseDates,
  extractTvReleaseDates,
} from "@/lib/seerr-media-details";

function InfoCard({ title, rows }: {
  title: string;
  rows: { label: string; value: string }[];
}) {
  if (!rows.length) return null;
  return (
    <View className="mt-5">
      <SectionLabel>{title}</SectionLabel>
      <View className="rounded-2xl bg-surface border border-border p-3 gap-3">
        {rows.map(({ label, value }) => (
          <View key={label} className="flex-row gap-3">
            <Text className="w-1/3 text-zinc-500 text-sm">{label}</Text>
            <Text className="flex-1 text-zinc-200 text-sm">{value}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export function MediaDetailsSections({ item, details, region }: {
  item: OverseerrMediaResult;
  details?: OverseerrMovieDetails | OverseerrTVDetails;
  region: string;
}) {
  const isTv = item.mediaType === "tv";
  const overview = details?.overview || item.overview;
  const genres = details?.genres?.map(({ name }) => name?.trim()).filter((name): name is string => !!name) ?? [];
  const cast = extractCast(details ?? {});
  const dates = isTv
    ? extractTvReleaseDates({ firstAirDate: item.firstAirDate, ...details })
    : extractMovieReleaseDates({ releaseDate: item.releaseDate, ...details }, region);

  return (
    <>
      {genres.length > 0 && (
        <View className="mt-5">
          <SectionLabel>Genres</SectionLabel>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {genres.map((name) => (
              <Badge key={name} label={name} className="mr-2" />
            ))}
          </ScrollView>
        </View>
      )}
      {overview || details?.tagline ? (
        <View className="mt-5">
          <SectionLabel>Overview</SectionLabel>
          {details?.tagline ? <Text className="italic text-zinc-300 text-sm mb-2">{details.tagline}</Text> : null}
          {overview ? <ExpandableText text={overview} /> : null}
        </View>
      ) : null}
      <InfoCard title="Crew" rows={extractCrewGroups(details ?? {}, isTv)} />
      {cast.length > 0 && (
        <View className="mt-5">
          <SectionLabel>Cast</SectionLabel>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            {cast.map((person, index) => {
              const uri = getProfileUrl(person.profilePath);
              return (
                <View key={person.id ?? `actor-${index}`} className="w-24 mr-3">
                  <View className="h-36 bg-surface-light rounded-xl overflow-hidden items-center justify-center">
                    {uri ? (
                      <Image source={{ uri }} className="w-full h-full" contentFit="cover" recyclingKey={uri} />
                    ) : (
                      <Icon icon={User} size={28} color="#71717a" />
                    )}
                  </View>
                  <Text className="text-zinc-200 text-xs font-semibold mt-2" numberOfLines={2}>{person.name}</Text>
                  {person.character ? (
                    <Text className="text-zinc-500 text-xs" numberOfLines={2}>{person.character}</Text>
                  ) : null}
                </View>
              );
            })}
          </ScrollView>
        </View>
      )}
      {dates.length > 0 && (
        <View className="mt-5">
          <SectionLabel>Release</SectionLabel>
          <View className="flex-row rounded-2xl bg-surface border border-border py-3">
            {dates.map(({ label, date }, index) => (
              <View key={label} className={`flex-1 px-2 ${index ? "border-l border-border/60" : ""}`}>
                <Text className="text-zinc-500 text-[0.65rem] uppercase font-semibold">{label}</Text>
                <Text className="text-yellow-500 text-xs font-semibold mt-1">
                  {date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
      <InfoCard title="Details" rows={buildSeerrMediaFacts(details ?? {}, isTv)} />
    </>
  );
}
