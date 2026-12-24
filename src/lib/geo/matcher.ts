import { CITIES, COUNTRIES, type LonLat } from "./places";

export interface GeoPoint {
  label: string;
  coord: LonLat;
}

export interface GeoHit extends GeoPoint {
  cc: string;
  /** The text fragment that produced this hit, for explaining a position */
  matched: string;
}

/** text + optional ISO country hint → best place, or null */
export type GeoMatcher = (text: string | null | undefined, countryHint?: string) => GeoHit | null;

interface Place extends GeoPoint {
  cc: string;
  aliases: readonly string[];
}

interface AliasRule {
  place: Place;
  alias: string;
  pattern: RegExp;
}

interface Hit {
  rule: AliasRule;
  index: number;
  matched: string;
}

// ── alias → pattern ────────────────────────────────────────────

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PATTERN_BUILDERS = {
  /** Whole word; digits may touch it ("LAX01"); separators are optional ("losangeles") */
  word: (alias: string) =>
    new RegExp(
      `(?<![a-z])${alias.split(/[\s_-]+/).map(escapeRegExp).join("[\\s_.-]*")}(?![a-z])`,
      "i"
    ),
  /** Scripts without word spacing (CJK) or with diacritics: plain substring */
  literal: (alias: string) => new RegExp(escapeRegExp(alias), "i"),
};

const patternKind = (alias: string): keyof typeof PATTERN_BUILDERS =>
  /^[\x20-\x7e]+$/.test(alias) ? "word" : "literal";

const compile = (places: readonly Place[]): AliasRule[] =>
  places.flatMap((place) =>
    place.aliases.map((alias) => ({
      place,
      alias,
      pattern: PATTERN_BUILDERS[patternKind(alias)](alias),
    }))
  );

// ── ranking ────────────────────────────────────────────────────

type Comparator<T> = (a: T, b: T) => number;

const descBy =
  <T>(score: (item: T) => number): Comparator<T> =>
  (a, b) =>
    score(b) - score(a);

const chain =
  <T>(...comparators: Comparator<T>[]): Comparator<T> =>
  (a, b) =>
    comparators.reduce((result, compare) => result || compare(a, b), 0);

/** Same country as the node's flag → more specific alias → earlier in the text */
const ranking = (countryHint: string) =>
  chain<Hit>(
    descBy((hit) => Number(hit.rule.place.cc === countryHint)),
    descBy((hit) => hit.rule.alias.length),
    descBy((hit) => -hit.index)
  );

// ── matchers ───────────────────────────────────────────────────

const hitsOf = (rule: AliasRule, text: string): Hit[] =>
  [rule.pattern.exec(text)]
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ rule, index: m.index, matched: m[0] }));

const toGeoHit = ({ rule, matched }: Hit): GeoHit => ({
  label: rule.place.label,
  coord: rule.place.coord,
  cc: rule.place.cc,
  matched,
});

function createMatcher(places: readonly Place[]): GeoMatcher {
  const rules = compile(places);
  return (text, countryHint = "") => {
    const [best] = rules.flatMap((rule) => hitsOf(rule, text ?? "")).sort(ranking(countryHint));
    return best ? toGeoHit(best) : null;
  };
}

const CITY_BY_LABEL = new Map(CITIES.map((city) => [city.label, city]));

const COUNTRY_PLACES: Place[] = COUNTRIES.flatMap((country) =>
  [CITY_BY_LABEL.get(country.hub)]
    .filter((hub) => hub !== undefined)
    .map((hub) => ({ label: hub.label, coord: hub.coord, cc: country.cc, aliases: country.aliases }))
);

const COUNTRY_HUB_BY_CODE = new Map(COUNTRY_PLACES.map((place) => [place.cc, place]));

export const matchCity: GeoMatcher = createMatcher(CITIES);
export const matchCountry: GeoMatcher = createMatcher(COUNTRY_PLACES);

const COORDINATE_PATTERN = /^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/;

/** "lat, lon" typed as text; anything else yields NaN and fails the range check */
export const matchCoordinates: GeoMatcher = (text) => {
  const trimmed = text?.trim() ?? "";
  const [, lat, lon] = (trimmed.match(COORDINATE_PATTERN) ?? []).map(Number);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180
    ? { label: trimmed, coord: [lon, lat], cc: "", matched: trimmed }
    : null;
};

/** First matcher that hits wins */
export const firstOf =
  (...matchers: GeoMatcher[]): GeoMatcher =>
  (text, countryHint) =>
    matchers.reduce<GeoHit | null>((hit, match) => hit ?? match(text, countryHint), null);

/** Coordinates → city → country */
export const matchPlace: GeoMatcher = firstOf(matchCoordinates, matchCity, matchCountry);

/** Default position for an ISO country code */
export const countryHub = (cc: string): GeoHit | null => {
  const place = COUNTRY_HUB_BY_CODE.get(cc);
  return place ? { label: place.label, coord: place.coord, cc: place.cc, matched: cc } : null;
};

/** Within ~1° (~110 km) */
export const isNear = ([lonA, latA]: LonLat, [lonB, latB]: LonLat): boolean =>
  Math.hypot((lonA - lonB) * Math.cos((latA * Math.PI) / 180), latA - latB) < 1;

/** Every country hub must point at a known city — exposed for tests */
export const unresolvedCountryHubs = (): string[] =>
  COUNTRIES.filter((country) => !CITY_BY_LABEL.has(country.hub)).map((country) => country.cc);
