import { normalizeLanguage } from "./language-codes";
import type { OverseerrMovieDetails, OverseerrTVDetails } from "./types";

// Both endpoints can return partial metadata, including from older caches.
type Details = Partial<OverseerrMovieDetails & OverseerrTVDetails>;
type Row = { label: string; value: string };

function preferred<T extends { iso_3166_1?: string }>(rows: T[], region?: string) {
  return rows.find((r) => r.iso_3166_1 === (region || "US").toUpperCase()) ??
    rows.find((r) => r.iso_3166_1 === "US") ?? rows[0];
}

export function extractCertification(details: Details, isTv: boolean, region?: string) {
  const ratings = isTv
    ? details.contentRatings?.results?.map((r) => ({ ...r, rating: r.rating?.trim() }))
    : details.releases?.results?.map((r) => ({
        iso_3166_1: r.iso_3166_1,
        rating: r.release_dates?.find((d) => d.certification?.trim())?.certification?.trim(),
      }));
  return preferred((ratings ?? []).filter((r) => r.rating), region)?.rating ?? null;
}

// TMDB timestamps represent calendar days, even when they end in midnight UTC.
function calendarDate(raw?: string) {
  const match = raw?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
}

function dateRows(entries: [string, Date | null][]) {
  return entries.flatMap(([label, date]) => date ? [{ label, date }] : []);
}

export function extractMovieReleaseDates(details: Details, region?: string) {
  const countries = (details.releases?.results ?? []).map((country) => {
    const dates = new Map<number, Date>();
    for (const { type, release_date } of country.release_dates ?? []) {
      if (!type || type < 2 || type > 5) continue;
      const date = calendarDate(release_date);
      const current = dates.get(type);
      if (date && (!current || date < current)) dates.set(type, date);
    }
    return { iso_3166_1: country.iso_3166_1, dates };
  });
  const dates = preferred(countries.filter((c) => c.dates.size), region)?.dates;
  return dateRows([
    ["Cinemas", dates?.get(3) ?? dates?.get(2) ?? calendarDate(details.releaseDate)],
    ["Digital", dates?.get(4) ?? null],
    ["Physical", dates?.get(5) ?? null],
  ]);
}

export function extractTvReleaseDates(details: Details) {
  const first = calendarDate(details.firstAirDate);
  const last = calendarDate(details.lastAirDate);
  return dateRows([
    ["First Aired", first],
    ["Last Aired", last?.getTime() === first?.getTime() ? null : last],
    ["Next Episode", calendarDate(details.nextEpisodeToAir?.airDate)],
  ]);
}

function addNames(rows: Row[], label: string, items?: { name?: string }[], plural = `${label}s`) {
  const names = new Set(items?.map((item) => item.name?.trim()).filter(Boolean));
  if (names.size) rows.push({ label: names.size > 1 ? plural : label, value: [...names].join(", ") });
}

export function extractCrewGroups(details: Details, isTv: boolean) {
  const rows: Row[] = [];
  const crew = details.credits?.crew ?? [];
  if (isTv) addNames(rows, "Created By", details.createdBy, "Created By");
  addNames(rows, "Director", crew.filter((c) => c.job === "Director"));
  addNames(rows, "Writer", crew.filter((c) => ["Writer", "Screenplay", "Story"].includes(c.job ?? "")));
  return rows;
}

export function extractCast(details: Details, limit = 20) {
  const seen = new Set<number>();
  return [...(details.credits?.cast ?? [])]
    .sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity))
    .filter(({ name, id }) => {
      if (!name?.trim()) return false;
      if (id == null) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    })
    .slice(0, Math.max(0, limit));
}

export function resolveOriginalLanguage(originalLanguage?: string, spokenLanguages?: Details["spokenLanguages"]) {
  const code = originalLanguage?.trim().toLowerCase();
  if (!code) return null;
  const language = spokenLanguages?.find((l) => l.iso_639_1?.toLowerCase() === code);
  return language?.englishName?.trim() || language?.english_name?.trim() ||
    language?.name?.trim() || normalizeLanguage(code)?.name || code.toUpperCase();
}

export function formatUsdCurrency(amount?: number) {
  if (!amount || amount < 0 || !Number.isFinite(amount)) return null;
  return amount.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

export function buildSeerrMediaFacts(details: Details, isTv: boolean) {
  const rows: Row[] = [];
  function add(label: string, value?: string | null) {
    if (value?.trim()) rows.push({ label, value: value.trim() });
  }
  add("Status", details.status);
  addNames(rows, "Studio", details.productionCompanies);
  if (isTv) addNames(rows, "Network", details.networks);
  add("Original Language", resolveOriginalLanguage(details.originalLanguage, details.spokenLanguages));
  if (isTv) {
    if (details.numberOfSeasons) add("Seasons", String(details.numberOfSeasons));
    if (details.numberOfEpisodes) add("Episodes", String(details.numberOfEpisodes));
  } else {
    add("Budget", formatUsdCurrency(details.budget));
    add("Revenue", formatUsdCurrency(details.revenue));
  }
  const original = isTv ? details.originalName : details.originalTitle;
  const title = isTv ? details.name : details.title;
  if (original?.trim() !== title?.trim()) add("Original Title", original);
  return rows;
}

export function resolveImdbId(details: Details) {
  return details.imdbId?.trim() || details.externalIds?.imdbId?.trim() || null;
}
