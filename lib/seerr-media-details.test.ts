import {
  buildSeerrMediaFacts, extractCast, extractCertification, extractCrewGroups,
  extractMovieReleaseDates, extractTvReleaseDates, formatUsdCurrency,
  resolveImdbId, resolveOriginalLanguage,
} from "./seerr-media-details";

const release = (type: number, day: number, certification = "") => ({
  type, certification, release_date: `2024-03-0${day}T00:00:00.000Z`,
});
const movie = {
  releaseDate: "2024-02-28",
  releases: { results: [
    { iso_3166_1: "IT", release_dates: [release(1, 1)] },
    { iso_3166_1: "CA", release_dates: [release(2, 2, "G")] },
    { iso_3166_1: "US", release_dates: [release(2, 3, "PG")] },
    { iso_3166_1: "GB", release_dates: [
      release(2, 1), release(3, 9, "12A"), release(3, 4),
      release(4, 8), release(4, 5), release(5, 6), release(5, 7),
    ] },
  ] },
};

it("uses earliest local calendar dates per format and prefers wide theatrical release", () => {
  expect(extractMovieReleaseDates(movie, "GB")).toEqual([
    { label: "Cinemas", date: new Date(2024, 2, 4) },
    { label: "Digital", date: new Date(2024, 2, 5) },
    { label: "Physical", date: new Date(2024, 2, 6) },
  ]);
});

it("falls back to US, then the first usable region, then the top-level release day", () => {
  expect(extractMovieReleaseDates(movie, "IT")).toEqual([{ label: "Cinemas", date: new Date(2024, 2, 3) }]);
  const noUS = { releases: { results: movie.releases.results.slice(0, 2) } };
  expect(extractMovieReleaseDates(noUS)).toEqual([{ label: "Cinemas", date: new Date(2024, 2, 2) }]);
  expect(extractCertification(noUS, false)).toBe("G");
  expect(extractMovieReleaseDates({ releaseDate: movie.releaseDate })).toEqual([
    { label: "Cinemas", date: new Date(2024, 1, 28) },
  ]);
});

it("keeps distinct TV air dates and omits duplicate premiere dates", () => {
  const tv = { firstAirDate: "2024-01-01", lastAirDate: "2024-01-01", nextEpisodeToAir: { airDate: "2024-01-08" } };
  expect(extractTvReleaseDates(tv)).toEqual([
    { label: "First Aired", date: new Date(2024, 0, 1) },
    { label: "Next Episode", date: new Date(2024, 0, 8) },
  ]);
  expect(extractTvReleaseDates({ ...tv, lastAirDate: "2024-01-02" })[1]).toEqual({
    label: "Last Aired", date: new Date(2024, 0, 2),
  });
});

it("resolves non-empty movie and TV ratings by region", () => {
  expect(extractCertification(movie, false, "GB")).toBe("12A");
  expect(extractCertification(movie, false, "IT")).toBe("PG");
  const results = [{ iso_3166_1: "GB", rating: "15" }, { iso_3166_1: "US", rating: "TV-MA" }];
  expect(extractCertification({ contentRatings: { results } }, true, "GB")).toBe("15");
  expect(extractCertification({ contentRatings: { results } }, true, "AU")).toBe("TV-MA");
  expect(extractCertification({ contentRatings: { results: results.slice(0, 1) } }, true)).toBe("15");
});

it("orders cast before deduplicating, skipping blanks and applying the limit", () => {
  const cast = [{ id: 1, order: 3, name: "Later" }, { id: 2, order: 2, name: "B" },
    { id: 1, order: 1, name: "A" }, { id: 3, order: 0, name: " " }];
  expect(extractCast({ credits: { cast } })).toEqual([cast[2], cast[1]]);
  expect(extractCast({ credits: { cast } }, 1)).toEqual([cast[2]]);
  expect(extractCast({ credits: { cast: Array.from({ length: 22 }, (_, id) => ({ id, name: `Actor ${id}` })) } })).toHaveLength(20);
});

it("groups directors, writers and TV creators once per role", () => {
  const details = { createdBy: [{ name: "C" }, { name: "C" }], credits: { crew: [
    { name: "D", job: "Director" }, { name: "D", job: "Director" },
    { name: "D", job: "Writer" }, { name: "A", job: "Screenplay" },
    { name: "A", job: "Story" }, { name: "B", job: "Story" }, { name: "X", job: "Producer" },
  ] } };
  const roles = [{ label: "Director", value: "D" }, { label: "Writers", value: "D, A, B" }];
  expect(extractCrewGroups(details, false)).toEqual(roles);
  expect(extractCrewGroups(details, true)).toEqual([{ label: "Created By", value: "C" }, ...roles]);
});

it("resolves both spoken language shapes, normalized names and unknown codes", () => {
  expect(resolveOriginalLanguage("xx", [{ iso_639_1: "xx", english_name: "Movie" }])).toBe("Movie");
  expect(resolveOriginalLanguage("xx", [{ iso_639_1: "xx", englishName: "TV" }])).toBe("TV");
  expect(resolveOriginalLanguage("de")).toBe("German");
  expect(resolveOriginalLanguage("qq")).toBe("QQ");
});

it("omits unknown amounts and duplicate titles, retaining distinct originals and IDs", () => {
  expect(formatUsdCurrency(200000000)).toBe("$200,000,000");
  for (const amount of [0, undefined, -1, Infinity, NaN]) expect(formatUsdCurrency(amount)).toBeNull();
  expect(buildSeerrMediaFacts({ title: "A", originalTitle: "A", budget: 0, revenue: 100 }, false))
    .toEqual([{ label: "Revenue", value: "$100" }]);
  expect(buildSeerrMediaFacts({ name: "A", originalName: "B" }, true)).toEqual([{ label: "Original Title", value: "B" }]);
  expect(resolveImdbId({ imdbId: "tt1", externalIds: { imdbId: "tt2" } })).toBe("tt1");
  expect(resolveImdbId({ externalIds: { imdbId: "tt2" } })).toBe("tt2");
});

it("omits missing metadata", () => {
  expect(extractCertification({}, false)).toBeNull();
  expect(extractMovieReleaseDates({})).toEqual([]);
  expect(extractTvReleaseDates({})).toEqual([]);
  expect(extractCrewGroups({}, true)).toEqual([]);
  expect(extractCast({})).toEqual([]);
  expect(buildSeerrMediaFacts({}, false)).toEqual([]);
  expect(buildSeerrMediaFacts({}, true)).toEqual([]);
});
