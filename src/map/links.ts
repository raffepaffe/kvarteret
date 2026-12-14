// Turns a handful of places with coordinates into a walkable map: who is next to
// whom, and in which compass direction.

import { DIRS } from '../engine/types.ts';
import type { Dir, MapLink } from '../engine/types.ts';

export interface Spot {
  id: string;
  lat: number;
  lon: number;
}

const OPPOSITE: Record<Dir, Dir> = { n: 's', ne: 'sw', e: 'w', se: 'nw', s: 'n', sw: 'ne', w: 'e', nw: 'se' };

/** Metres east and north from one spot to another. Flat-earth maths; fine across a town. */
function offset(from: Spot, to: Spot): { east: number; north: number } {
  const metresPerDegree = 111_320;
  const midLat = ((from.lat + to.lat) / 2) * (Math.PI / 180);
  // The short way round, so two spots either side of the date line are neighbours.
  const lonDiff = ((to.lon - from.lon + 540) % 360) - 180;
  return {
    east: lonDiff * metresPerDegree * Math.cos(midLat),
    north: (to.lat - from.lat) * metresPerDegree,
  };
}

export function metresBetween(a: Spot, b: Spot): number {
  const { east, north } = offset(a, b);
  return Math.hypot(east, north);
}

/** The nearest of the eight compass points when walking from one spot to another. */
export function direction(from: Spot, to: Spot): Dir {
  const { east, north } = offset(from, to);
  const degrees = (Math.atan2(east, north) * 180) / Math.PI;
  return DIRS[((Math.round(degrees / 45) % 8) + 8) % 8];
}

/**
 * Links places to their neighbours.
 *
 * Two places are neighbours when no third place lies between them (inside the
 * circle that has the two as its diameter). Shorter links are made first, and
 * a link is skipped if either end already has an exit in that direction, since
 * "go north" can only lead to one place. Should that ever leave the map in
 * pieces, the shortest links that still fit join them up, and a place that
 * cannot be joined is left without links for the caller to deal with. No
 * layout tried so far has needed this, so it is a safety net without a test.
 *
 * The result does not depend on the order of the input.
 */
export function linkPlaces(spots: Spot[]): MapLink[] {
  const places = [...spots].sort((a, b) => (a.id < b.id ? -1 : 1));
  const pairs: { a: Spot; b: Spot; cm: number }[] = [];
  for (let i = 0; i < places.length; i++) {
    for (let j = i + 1; j < places.length; j++) {
      // Whole centimetres, so equal distances compare equal and the order is stable.
      pairs.push({ a: places[i], b: places[j], cm: Math.round(metresBetween(places[i], places[j]) * 100) });
    }
  }
  pairs.sort((x, y) => x.cm - y.cm || (x.a.id + ' ' + x.b.id < y.a.id + ' ' + y.b.id ? -1 : 1));

  const nothingBetween = ({ a, b }: { a: Spot; b: Spot }) => {
    const middle = { id: '', lat: (a.lat + b.lat) / 2, lon: (a.lon + b.lon) / 2 };
    const radius = metresBetween(a, b) / 2;
    return places.every((c) => c === a || c === b || metresBetween(c, middle) >= radius);
  };

  const taken = new Map(places.map((place) => [place.id, new Set<Dir>()]));
  const group = new Map(places.map((place) => [place.id, place.id]));
  const groupOf = (id: string): string => (group.get(id) === id ? id : groupOf(group.get(id)!));
  const links: MapLink[] = [];

  const join = ({ a, b }: { a: Spot; b: Spot }): boolean => {
    const dir = direction(a, b);
    const back = OPPOSITE[dir];
    if (taken.get(a.id)!.has(dir) || taken.get(b.id)!.has(back)) return false;
    taken.get(a.id)!.add(dir);
    taken.get(b.id)!.add(back);
    group.set(groupOf(a.id), groupOf(b.id));
    // Written from the end where the way points north or east, so the same map always reads the same.
    links.push(DIRS.indexOf(dir) < 4 ? { from: a.id, to: b.id, dir } : { from: b.id, to: a.id, dir: back });
    return true;
  };

  for (const pair of pairs) if (nothingBetween(pair)) join(pair);
  for (const pair of pairs) if (groupOf(pair.a.id) !== groupOf(pair.b.id)) join(pair);
  return links;
}
