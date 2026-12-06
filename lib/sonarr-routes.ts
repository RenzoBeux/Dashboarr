export function sonarrEpisodeHref(episodeId: number, instanceId: string): string {
  return `/series/episode/${episodeId}?instanceId=${encodeURIComponent(instanceId)}`;
}
