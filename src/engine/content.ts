// Loads maps and adventures from the /content folder. How a file is read is
// passed in, so the same code works in the browser (fetch) and in tests (disk).

import type { Adventure, MapPack } from './types.ts';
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
