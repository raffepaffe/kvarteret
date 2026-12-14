// Deciding whether a saved game may be continued. A save is written by an
// earlier version of the page, on a map or adventure that may since have been
// rebuilt, so nothing in it is taken on trust.

import type { Adventure, GameState, MapPack } from './types.ts';
import { INVENTORY } from './types.ts';
import { highestScore } from './engine.ts';

export function usableSave(state: unknown, map: MapPack, adventure: Adventure): state is GameState {
  if (!state || typeof state !== 'object' || Array.isArray(state)) return false;
  const s = state as Record<string, any>;
  const isPlace = (id: unknown) => typeof id === 'string' && Object.hasOwn(map.places, id);
  const whole = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;

  if (!isPlace(s.place)) return false;
  if (![s.touched, s.fired, s.visited].every(Array.isArray)) return false;
  if (!s.visited.every(isPlace)) return false;
  if (!s.flags || typeof s.flags !== 'object') return false;
  if (!s.where || typeof s.where !== 'object') return false;
  for (const id of Object.keys(adventure.things)) {
    const at = s.where[id];
    if (at !== null && at !== INVENTORY && !isPlace(at)) return false;
  }
  if (!whole(s.moves) || !whole(s.score)) return false;
  return s.score <= highestScore(map, adventure);
}
