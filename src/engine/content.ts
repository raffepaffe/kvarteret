// Loads maps and adventures from the /content folder. How a file is read is
// passed in, so the same code works in the browser (fetch) and in tests (disk).

import type { Adventure, MapPack } from './types.ts';
import type { Locale } from '../i18n/locale.ts';
import { stroll } from './stroll.ts';
import { validate } from './validate.ts';

/** Reads one JSON file, given its path inside /content. */
export type ReadJson = (path: string) => Promise<unknown>;

export interface ContentIndex {
  /** Adventure ids, in the order they are offered. */
  adventures: string[];
}

export interface Loaded {
  map: MapPack;
  adventure: Adventure;
}

export async function loadIndex(read: ReadJson): Promise<ContentIndex> {
  return (await read('index.json')) as ContentIndex;
}

/** Loads an adventure and its map, and refuses content that does not fit together. */
export async function loadAdventure(read: ReadJson, id: string): Promise<Loaded> {
  const adventure = (await read(`adventures/${id}.json`)) as Adventure;
  const map = (await read(`maps/${adventure.map}.json`)) as MapPack;
  const errors = validate(map, adventure);
  if (errors.length) throw new Error(`Adventure "${id}" is not valid:\n- ${errors.join('\n- ')}`);
  return { map, adventure };
}

/**
 * Loads a map to be walked without a story. The id comes from outside (the
 * page address), so it is checked before it is used as part of a file path.
 */
export async function loadStroll(read: ReadJson, mapId: string, loc: Locale): Promise<Loaded> {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(mapId)) throw new Error(`"${mapId}" is not a map id`);
  const map = (await read(`maps/${mapId}.json`)) as MapPack;
  if (map.id !== mapId) throw new Error(`The file holds map "${map.id}", not "${mapId}"`);
  const adventure = stroll(map, loc);
  const errors = validate(map, adventure);
  if (errors.length) throw new Error(`Map "${mapId}" is not valid:\n- ${errors.join('\n- ')}`);
  return { map, adventure };
}
