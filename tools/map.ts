// Makes a map pack from OpenStreetMap and saves it in content/maps.
//
//   npm run map -- --id goteborg-haga-osm --name "Haga, Göteborg" --at 57.6985,11.9545
//
// Options: --radius <metres, default 700>  --places <how many, default 8>
//          --from <file>  use a saved Overpass answer instead of the network
//          --dry-run      show the map without saving it
//          --force        replace a map that already exists

import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { exitsFrom } from '../src/engine/engine.ts';
import { buildMap } from '../src/map/build.ts';
import { elementsFrom, overpassQuery } from '../src/map/osm.ts';
import { sayable } from '../src/engine/parser.ts';
import type { OsmElement } from '../src/map/osm.ts';
import { sv } from '../src/i18n/sv.ts';

export interface MapOptions {
  id: string;
  name: string;
  center: { lat: number; lon: number };
  radius: number;
  count: number;
  from: string | undefined;
  force: boolean;
  dryRun: boolean;
}

/** Reads the command line. Throws a sentence the user can act on. */
export function readOptions(argv: string[]): MapOptions {
  // A southern or western coordinate starts with a minus sign and would be taken for an option.
  const args = argv.flatMap((arg, i) => (arg === '--at' ? [] : [argv[i - 1] === '--at' ? `--at=${arg}` : arg]));
  const { values } = parseArgs({
    args,
    options: {
      id: { type: 'string' },
      name: { type: 'string' },
      at: { type: 'string' },
      radius: { type: 'string', default: '700' },
      places: { type: 'string', default: '8' },
      from: { type: 'string' },
      force: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
    },
  });

  // The id becomes a file name, so it is held to plain lower-case words.
  if (!values.id || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(values.id)) {
    throw new Error('--id is needed: lower-case letters, digits and hyphens, such as goteborg-haga');
  }
  if (!values.name?.trim()) throw new Error('--name is needed: what the area is called, such as "Haga, Göteborg"');

  const parts = (values.at ?? '').split(',').map((part) => part.trim());
  const [lat, lon] = parts.map(Number);
  const isNumber = (part: string) => /^-?\d+(\.\d+)?$/.test(part);
  if (parts.length !== 2 || !parts.every(isNumber) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new Error('--at is needed: latitude and longitude of the centre, such as 57.6985,11.9545');
  }

  const whole = (text: string, flag: string, least: number, most: number) => {
    const value = Number(text);
    if (!/^\d+$/.test(text) || value < least || value > most) {
      throw new Error(`${flag} must be a whole number from ${least} to ${most}`);
    }
    return value;
  };

  if (values.from !== undefined && !values.from.trim()) throw new Error('--from needs the path of a saved Overpass answer');

  return {
    id: values.id,
    name: values.name.trim(),
    center: { lat, lon },
    radius: whole(values.radius, '--radius', 100, 5000),
    count: whole(values.places, '--places', 2, 40),
    from: values.from,
    force: values.force,
    dryRun: values['dry-run'],
  };
}

const OVERPASS = 'https://overpass-api.de/api/interpreter';

/** The public server is shared and often busy, so a busy answer is retried a few times. */
const WAITS_BEFORE_RETRY = [5, 15, 30];

async function fetchElements(options: MapOptions): Promise<OsmElement[]> {
  if (options.from !== undefined) {
    let saved: unknown;
    try {
      saved = JSON.parse(await readFile(options.from, 'utf8'));
    } catch (error) {
      throw new Error(`Could not read ${options.from} as JSON: ${error instanceof Error ? error.message : error}`);
    }
    return elementsFrom(saved);
  }

  for (const wait of [...WAITS_BEFORE_RETRY, null]) {
    let response: Response;
    try {
      response = await fetch(OVERPASS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'kvarteret-map-builder/0.1' },
        body: new URLSearchParams({ data: overpassQuery(options.center, options.radius) }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch (error) {
      throw new Error(`Could not reach OpenStreetMap: ${error instanceof Error ? error.message : error}`);
    }
    if (response.ok) return elementsFrom(await response.json());
    if (![429, 502, 503, 504].includes(response.status)) throw new Error(`OpenStreetMap answered ${response.status}.`);
    if (wait === null) break;
    console.error(`OpenStreetMap is busy (${response.status}). Trying again in ${wait} seconds.`);
    await new Promise((done) => setTimeout(done, wait * 1000));
  }
  throw new Error('OpenStreetMap is still busy. Wait a few minutes and try again.');
}

async function main(): Promise<void> {
  const options = readOptions(process.argv.slice(2));
  const file = join(resolve(import.meta.dirname, '..'), 'content', 'maps', `${options.id}.json`);
  const exists = await access(file).then(() => true, () => false);
  if (exists && !options.force && !options.dryRun) {
    throw new Error(`content/maps/${options.id}.json already exists. Use --force to replace it, or another --id.`);
  }

  const elements = await fetchElements(options);
  // Swedish is the only language so far, so names are checked against its commands.
  const { map, left, skipped } = buildMap({ ...options, elements, sayable: (name) => sayable(name, sv.vocab) });

  console.log(`${options.name}: ${Object.keys(map.places).length} places from ${elements.length} features\n`);
  for (const [id, place] of Object.entries(map.places)) {
    const ways = exitsFrom(map, id).map((exit) => `${sv.dirName[exit.dir]} → ${map.places[exit.to].name.sv ?? map.places[exit.to].name.en}`);
    console.log(`  ${place.name.sv ?? place.name.en} (${place.kind})\n    ${ways.join(', ')}`);
  }
  if (left.length) console.log(`\nLeft out, because no walkable link fitted: ${left.join(', ')}`);
  if (skipped.length) console.log(`\nSkipped, because the game would take the name for a command or cannot read it: ${skipped.join(', ')}`);

  if (options.dryRun) return console.log('\nDry run: nothing was saved.');
  await mkdir(join(file, '..'), { recursive: true });
  await writeFile(file, `${JSON.stringify(map, null, 2)}\n`);
  console.log(`\nSaved content/maps/${options.id}.json. Walk it with: npm run dev, then http://localhost:5173/?karta=${options.id}`);
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
