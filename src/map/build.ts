// Builds a map pack from OpenStreetMap features: choose the places, link them,
// and write them in the shape the game reads.

import { fold } from '../engine/text.ts';
import type { MapPack, MapPlace } from '../engine/types.ts';
import { validateMap } from '../engine/validate.ts';
import { linkPlaces, metresBetween } from './links.ts';
import { candidates, choosePlaces, label, positionOf } from './osm.ts';
import type { OsmElement } from './osm.ts';

export interface MapRequest {
  /** The id and file name of the map pack. */
  id: string;
  /** What the area is called, in Swedish. */
  name: string;
  center: { lat: number; lon: number };
  /** Metres from the centre. */
  radius: number;
  /** How many places to aim for. */
  count: number;
  /** The least distance in metres between two places. Defaults to a share of the radius. */
  spacing?: number;
  /** Says whether the game can tell a name from a command; such names are skipped. */
  sayable?: (name: string) => boolean;
  elements: OsmElement[];
}

export interface BuiltMap {
  map: MapPack;
  /** Names of chosen places that could not be linked to the rest and were left out. */
  left: string[];
  /** Names of features skipped because the game could not tell them from a command. */
  skipped: string[];
}

/** OpenStreetMap data may be used freely as long as this credit is shown. */
export const ATTRIBUTION = 'Kartdata © OpenStreetMap-bidragsgivare, ODbL. openstreetmap.org/copyright';

export function buildMap(request: MapRequest): BuiltMap {
  const { center, radius, count } = request;
  const centre = { id: '', ...center };
  const fromCentre = (place: { lat: number; lon: number }) => metresBetween({ id: '', ...place }, centre);

  // Only what lies inside the radius competes, so nothing outside can displace a namesake inside.
  const inside = request.elements.filter((element) => {
    const position = positionOf(element);
    return position !== undefined && fromCentre(position) <= radius;
  });
  const skipped: string[] = [];
  const found = candidates(inside, { sayable: request.sayable, skipped });
  if (!found.length) {
    throw new Error('No places worth visiting were found here. Try a larger radius or another centre.');
  }
  const chosen = choosePlaces(found, { count, spacing: request.spacing ?? Math.max(60, radius * 0.15), center })
    .sort((a, b) => fromCentre(a) - fromCentre(b));
  if (chosen.length < 2) {
    throw new Error(`A map needs at least two places, and only "${label(chosen[0].name)}" was found. Try a larger radius.`);
  }

  const ids = new Map<(typeof chosen)[number], string>();
  for (const place of chosen) {
    const slug = fold(label(place.name)).replaceAll(' ', '-');
    let id = slug;
    for (let n = 2; [...ids.values()].includes(id); n++) id = `${slug}-${n}`;
    ids.set(place, id);
  }

  const allLinks = linkPlaces(chosen.map((place) => ({ id: ids.get(place)!, lat: place.lat, lon: place.lon })));

  // Keep what can be walked to from the middle of the map.
  const start = ids.get(chosen[0])!;
  const reached = new Set([start]);
  for (const id of reached) {
    for (const link of allLinks) {
      if (link.from === id) reached.add(link.to);
      if (link.to === id) reached.add(link.from);
    }
  }
  const kept = chosen.filter((place) => reached.has(ids.get(place)!));

  // Another name for a place is only kept if it can mean nothing else on this map.
  const uses = new Map<string, number>();
  for (const place of kept) {
    for (const name of new Set([...Object.values(place.name), ...place.aliases].map((text) => fold(text ?? '')))) {
      uses.set(name, (uses.get(name) ?? 0) + 1);
    }
  }

  const places: Record<string, MapPlace> = {};
  for (const place of kept) {
    const aliases = place.aliases.filter((alias) => uses.get(fold(alias)) === 1);
    places[ids.get(place)!] = {
      name: place.name,
      ...(aliases.length ? { aliases: { sv: aliases } } : {}),
      kind: place.kind,
      lat: place.lat,
      lon: place.lon,
    };
  }
  const map: MapPack = {
    id: request.id,
    name: { sv: request.name },
    attribution: ATTRIBUTION,
    places,
    links: allLinks.filter((link) => reached.has(link.from) && reached.has(link.to)),
  };

  const problems = validateMap(map);
  if (problems.length) throw new Error(`The map came out inconsistent:\n- ${problems.join('\n- ')}`);
  return {
    map,
    left: chosen.filter((place) => !kept.includes(place)).map((place) => label(place.name)),
    skipped: [...new Set(skipped)].sort(),
  };
}
