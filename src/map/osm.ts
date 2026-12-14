// From OpenStreetMap features to places worth visiting in a game.
// Nothing here touches the network; tools/map.ts does the fetching.

import { fold } from '../engine/text.ts';
import type { Text } from '../engine/types.ts';
import { metresBetween } from './links.ts';

/** One feature as the Overpass API returns it with "out center tags". */
export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  /** Ways and relations have no position of their own, only a centre. */
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface Candidate {
  name: Text;
  aliases: string[];
  /** What sort of place it is, in the game's own words: "square", "church", "fort". */
  kind: string;
  lat: number;
  lon: number;
  /** Higher means more worth a place on the map. */
  score: number;
}

/**
 * The features that may become places: tag, value, the game's kind, and how
 * much it is worth. Landmarks and public places only. Restaurants, shops and
 * hotels are left out on purpose: the game tells absurd stories, and those
 * should not be about somebody's real business.
 */
const KINDS: [key: string, value: string, kind: string, weight: number][] = [
  // Someone tagged it as a sight on purpose. That counts for as much as an encyclopedia entry.
  ['tourism', 'attraction', 'sight', 12],
  ['tourism', 'museum', 'museum', 8],
  ['tourism', 'viewpoint', 'viewpoint', 8],
  ['tourism', 'zoo', 'zoo', 8],
  ['tourism', 'aquarium', 'zoo', 8],
  ['tourism', 'theme_park', 'funfair', 8],
  ['tourism', 'gallery', 'museum', 6],
  ['tourism', 'artwork', 'artwork', 4],
  ['historic', 'castle', 'castle', 9],
  ['historic', 'fort', 'fort', 9],
  ['historic', 'fortress', 'fort', 9],
  ['historic', 'tower', 'tower', 8],
  ['historic', 'city_gate', 'gate', 8],
  ['historic', 'ship', 'ship', 7],
  ['historic', 'ruins', 'ruin', 7],
  ['historic', 'monument', 'monument', 7],
  ['historic', 'citywalls', 'wall', 6],
  ['historic', 'memorial', 'monument', 3],
  ['place', 'square', 'square', 8],
  ['leisure', 'park', 'park', 8],
  ['leisure', 'stadium', 'stadium', 7],
  ['leisure', 'garden', 'park', 6],
  ['leisure', 'marina', 'harbour', 6],
  ['leisure', 'playground', 'playground', 3],
  ['amenity', 'marketplace', 'market', 8],
  ['amenity', 'place_of_worship', 'church', 7],
  ['amenity', 'townhall', 'townhall', 7],
  ['amenity', 'theatre', 'theatre', 6],
  ['amenity', 'library', 'library', 6],
  ['amenity', 'public_bath', 'bath', 6],
  ['amenity', 'ferry_terminal', 'harbour', 6],
  ['amenity', 'cinema', 'cinema', 5],
  ['amenity', 'fountain', 'fountain', 5],
  ['man_made', 'lighthouse', 'tower', 8],
  ['man_made', 'windmill', 'mill', 7],
  ['man_made', 'tower', 'tower', 6],
  ['man_made', 'bridge', 'bridge', 5],
  ['railway', 'station', 'station', 7],
  ['natural', 'beach', 'beach', 7],
  ['natural', 'peak', 'hill', 6],
  ['natural', 'water', 'water', 6],
  ['highway', 'pedestrian', 'street', 4],
  ['highway', 'steps', 'stairs', 3],
];

/** Every kind of place the builder can produce; the wording for each lives in src/i18n. */
export const PLACE_KINDS: string[] = [...new Set(KINDS.map(([, , kind]) => kind))];

/** Being known to Wikidata or Wikipedia is the best sign that people know the place. */
const WIKIDATA_BONUS = 3;
const WIKIPEDIA_BONUS = 2;

/** The Overpass question for every named feature of a wanted kind around a point. */
export function overpassQuery(center: { lat: number; lon: number }, radius: number): string {
  const values = new Map<string, string[]>();
  for (const [key, value] of KINDS) values.set(key, [...(values.get(key) ?? []), value]);
  const around = `around:${radius},${center.lat},${center.lon}`;
  const lines = [...values].map(([key, list]) => `  nwr(${around})[name]["${key}"~"^(${list.join('|')})$"];`);
  return `[out:json][timeout:60];\n(\n${lines.join('\n')}\n);\nout center tags;`;
}

/**
 * Reads what the Overpass server sent. A search that timed out still answers
 * "200 OK", with a remark and whatever it had found so far; that must never be
 * built into a map as if it were the whole area.
 */
export function elementsFrom(answer: unknown): OsmElement[] {
  const reply = answer as { elements?: unknown; remark?: unknown } | null;
  if (!reply || typeof reply !== 'object' || !Array.isArray(reply.elements)) {
    throw new Error('That is not an Overpass answer: it has no list of elements.');
  }
  if (typeof reply.remark === 'string' && reply.remark.trim()) {
    throw new Error(`OpenStreetMap could not finish the search (${reply.remark.trim().slice(0, 140)}). Try again, or use a smaller radius.`);
  }
  return reply.elements as OsmElement[];
}

/** Where a feature is: its own position, or the centre of a way or relation. */
export function positionOf(element: OsmElement): { lat: number; lon: number } | undefined {
  const lat = element.lat ?? element.center?.lat;
  const lon = element.lon ?? element.center?.lon;
  return lat === undefined || lon === undefined ? undefined : { lat, lon };
}

/** A name needs at least two letters the game can read, whatever else it has. */
const readable = (name: string) => fold(name).replace(/[^a-z]/g, '').length >= 2;

/** The display name of a place: Swedish if there is one, else English. */
export const label = (name: Text): string => name.sv ?? name.en ?? '';

export interface CandidateOptions {
  /** Says whether the game can tell this name from a command. Defaults to yes. */
  sayable?: (name: string) => boolean;
  /** Names of features left out because nothing they are called is sayable are added here. */
  skipped?: string[];
}

/** Every feature that could be a place, one per name, in no particular order. */
export function candidates(elements: OsmElement[], options: CandidateOptions = {}): Candidate[] {
  const usable = (name: string) => readable(name) && (options.sayable?.(name) ?? true);
  const best = new Map<string, Candidate & { order: string }>();

  for (const element of elements) {
    const tags = element.tags ?? {};
    const position = positionOf(element);
    const tagged = (key: string) => (tags[key] ?? '').trim();
    if (!position || !(tagged('name:sv') || tagged('name') || tagged('name:en'))) continue;
    if (tags.access === 'private' || tags.access === 'no') continue;

    const matches = KINDS.filter(([key, value]) => tags[key] === value).sort((x, y) => y[3] - x[3]);
    if (!matches.length) continue;
    // "A sight" says little; if the feature is also a street or a tower, call it that.
    const kind = (matches.find((match) => match[2] !== 'sight') ?? matches[0])[2];

    // The name in the local language if the game can read it, otherwise the English one.
    const local = [tagged('name:sv'), tagged('name')].find(usable);
    const english = usable(tagged('name:en')) ? tagged('name:en') : undefined;
    const name = local ?? english;
    if (!name) {
      options.skipped?.push(tagged('name:sv') || tagged('name') || tagged('name:en'));
      continue;
    }

    const key = fold(name);
    const aliases = [tags.name, tags.alt_name, tags.loc_name, tags.short_name]
      .flatMap((value) => (value ?? '').split(';'))
      .map((alias) => alias.trim())
      .filter((alias, i, all) => usable(alias) && fold(alias) !== key && all.findIndex((a) => fold(a) === fold(alias)) === i);

    const candidate = {
      name: local ? (english ? { sv: local, en: english } : { sv: local }) : { en: name },
      aliases,
      kind,
      ...position,
      score: matches[0][3] + (tags.wikidata ? WIKIDATA_BONUS : 0) + (tags.wikipedia ? WIKIPEDIA_BONUS : 0),
      // Decides between equals, so the outcome never depends on the order of the input.
      order: `${element.type} ${String(element.id).padStart(12, '0')}`,
    };
    const rival = best.get(key);
    if (!rival || candidate.score > rival.score || (candidate.score === rival.score && candidate.order < rival.order)) {
      best.set(key, candidate);
    }
  }
  return [...best.values()].map(({ order, ...candidate }) => candidate);
}

export interface Choice {
  /** How many places the map should have. */
  count: number;
  /** The least distance in metres between two places. */
  spacing: number;
  center: { lat: number; lon: number };
}

/**
 * Picks the places for a map: the most notable first, nearest the centre among
 * equals, never two within the spacing, and no more than a quarter of the map
 * of one kind while other kinds are on offer.
 */
export function choosePlaces(found: Candidate[], { count, spacing, center }: Choice): Candidate[] {
  const spot = (c: { lat: number; lon: number }) => ({ id: '', lat: c.lat, lon: c.lon });
  const fromCentre = (c: Candidate) => metresBetween(spot(c), spot(center));
  const ranked = [...found].sort(
    (a, b) => b.score - a.score || fromCentre(a) - fromCentre(b) || (fold(label(a.name)) < fold(label(b.name)) ? -1 : 1),
  );

  const chosen: Candidate[] = [];
  const perKind = new Map<string, number>();
  const most = Math.ceil(count / 4);
  for (const limit of [most, Infinity]) {
    for (const candidate of ranked) {
      if (chosen.length >= count) return chosen;
      if (chosen.includes(candidate)) continue;
      if ((perKind.get(candidate.kind) ?? 0) >= limit) continue;
      if (chosen.some((other) => metresBetween(spot(candidate), spot(other)) < spacing)) continue;
      chosen.push(candidate);
      perKind.set(candidate.kind, (perKind.get(candidate.kind) ?? 0) + 1);
    }
  }
  return chosen;
}
