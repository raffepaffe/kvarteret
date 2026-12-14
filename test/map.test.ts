import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { exitsFrom } from '../src/engine/engine.ts';
import { validateMap } from '../src/engine/validate.ts';
import { direction, linkPlaces, metresBetween } from '../src/map/links.ts';
import type { MapPack } from '../src/engine/types.ts';

const content = join(import.meta.dirname, '..', 'content');
const json = async (path: string) => JSON.parse(await readFile(path, 'utf8'));

/** A point a number of metres east and north of a spot in Gothenburg. */
const at = (id: string, east: number, north: number) => ({
  id,
  lat: 57.7 + north / 111_320,
  lon: 11.95 + east / (111_320 * Math.cos((57.7 * Math.PI) / 180)),
});

const tiny = (): MapPack => ({
  id: 'tiny',
  name: { sv: 'Liten' },
  places: { a: { name: { sv: 'A' } }, b: { name: { sv: 'B' } }, c: { name: { sv: 'C' } } },
  links: [{ from: 'a', to: 'b', dir: 'e' }, { from: 'b', to: 'c', dir: 'n' }],
});

// ---------- A map on its own ----------

test('every map in the content folder is consistent', async () => {
  const files = (await readdir(join(content, 'maps'))).filter((name) => name.endsWith('.json'));
  assert.ok(files.length > 0);
  for (const file of files) {
    const map = (await json(join(content, 'maps', file))) as MapPack;
    assert.equal(`${map.id}.json`, file, 'a map is stored under its id');
    assert.deepEqual(validateMap(map), [], file);
  }
});

test('a consistent map has no problems', () => {
  assert.deepEqual(validateMap(tiny()), []);
});

test('problems in a map are reported in plain words', () => {
  const has = (map: MapPack, part: string) =>
    assert.ok(validateMap(map).some((problem) => problem.includes(part)), `${part} in ${JSON.stringify(validateMap(map))}`);

  const unknown = tiny();
  unknown.links.push({ from: 'a', to: 'x', dir: 's' });
  has(unknown, 'unknown place "x"');

  const twice = tiny();
  twice.links.push({ from: 'c', to: 'a', dir: 'w' }); // the way back from a is east, already taken
  has(twice, 'two exits going e');

  const island = tiny();
  island.places.d = { name: { sv: 'D' } };
  has(island, '"d" cannot be reached');

  const loop = tiny();
  loop.links.push({ from: 'a', to: 'a', dir: 'n' });
  has(loop, 'leads back to itself');

  const nameless = tiny();
  nameless.places.b.name = {};
  has(nameless, '"b" has no name');

  const reserved = tiny();
  reserved.places['@x'] = { name: { sv: 'X' } };
  has(reserved, 'may not start with @');

  const empty = tiny();
  empty.places = {};
  empty.links = [];
  has(empty, 'no places');

  const sideways = tiny();
  (sideways.links[0] as { dir: string }).dir = 'up';
  has(sideways, 'unknown direction "up"');

  const numbered = tiny();
  numbered.places['42'] = { name: { sv: 'Fyrtiotvå' } };
  numbered.links.push({ from: 'c', to: '42', dir: 'e' });
  has(numbered, '"42" may not be a number');

  const trap = tiny();
  trap.links[1].oneWay = true; // b -> c only: whoever walks to c stays there
  has(trap, '"c" has no way back');

  const namesakes = tiny();
  namesakes.places.a = { name: { sv: 'Stadsteatern' }, aliases: { sv: ['Teatern'] } };
  namesakes.places.c = { name: { sv: 'Teatern' } };
  has(namesakes, '"teatern" is used for both "a" and "c"');
});

test('a one-way link is fine as long as there is another way round', () => {
  const loop = tiny();
  loop.links[1].oneWay = true; // b -> c
  loop.links.push({ from: 'c', to: 'a', dir: 'sw', oneWay: true });
  assert.deepEqual(validateMap(loop), []);
});

// ---------- Compass directions and links ----------

test('direction is the nearest of the eight compass points', () => {
  const origin = at('o', 0, 0);
  assert.equal(direction(origin, at('p', 0, 100)), 'n');
  assert.equal(direction(origin, at('p', 100, 100)), 'ne');
  assert.equal(direction(origin, at('p', 100, 0)), 'e');
  assert.equal(direction(origin, at('p', 100, -100)), 'se');
  assert.equal(direction(origin, at('p', 0, -100)), 's');
  assert.equal(direction(origin, at('p', -100, -100)), 'sw');
  assert.equal(direction(origin, at('p', -100, 0)), 'w');
  assert.equal(direction(origin, at('p', -100, 100)), 'nw');
  assert.equal(direction(origin, at('p', 20, 100)), 'n', 'a little off north is still north');
  assert.equal(direction(origin, at('p', 60, 100)), 'ne');
});

test('places in a row are linked to their neighbours, not past them', () => {
  const links = linkPlaces([at('a', 0, 0), at('b', 100, 0), at('c', 200, 0)]);
  assert.deepEqual(links, [
    { from: 'a', to: 'b', dir: 'e' },
    { from: 'b', to: 'c', dir: 'e' },
  ]);
});

test('two places in the same direction: the nearer one is the exit, the farther lies beyond it', () => {
  const links = linkPlaces([at('home', 0, 0), at('near', 5, 100), at('far', -5, 220)]);
  const pairs = links.map((link) => `${link.from}>${link.to}:${link.dir}`).sort();
  assert.deepEqual(pairs, ['home>near:n', 'near>far:n']);
});

test('linked places always form one map with one exit per direction', () => {
  // A deliberately awkward layout: a tight cluster, a far outlier and several places in line.
  const places = [
    at('a', 0, 0), at('b', 30, 10), at('c', -20, 35), at('d', 15, -40), at('e', 400, 380),
    at('f', 0, 150), at('g', 0, 300), at('h', 0, 450), at('i', -300, -20), at('j', 320, -260),
  ];
  const map: MapPack = {
    id: 'awkward',
    name: { sv: 'Besvärlig' },
    places: Object.fromEntries(places.map((place) => [place.id, { name: { sv: place.id }, lat: place.lat, lon: place.lon }])),
    links: linkPlaces(places),
  };
  assert.deepEqual(validateMap(map), []);
  for (const place of places) assert.ok(exitsFrom(map, place.id).length >= 1, `${place.id} has a way out`);
  assert.deepEqual(linkPlaces(places), map.links, 'the same places always give the same links');
  assert.deepEqual(linkPlaces([...places].reverse()), map.links, 'whatever order they come in');
});

test('distances and directions hold across the date line', () => {
  const west = { id: 'w', lat: 0, lon: 179.999 };
  const east = { id: 'e', lat: 0, lon: -179.999 };
  assert.ok(metresBetween(west, east) < 300, `${metresBetween(west, east)} m`);
  assert.equal(direction(west, east), 'e');
  assert.equal(direction(east, west), 'w');
});

test('one place alone, or none, has no links', () => {
  assert.deepEqual(linkPlaces([at('a', 0, 0)]), []);
  assert.deepEqual(linkPlaces([]), []);
});
