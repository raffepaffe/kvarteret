import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { validateMap } from '../src/engine/validate.ts';
import { exitsFrom } from '../src/engine/engine.ts';
import { candidates, choosePlaces, elementsFrom, overpassQuery } from '../src/map/osm.ts';
import { sayable } from '../src/engine/parser.ts';
import { sv } from '../src/i18n/sv.ts';
import type { OsmElement } from '../src/map/osm.ts';
import { buildMap } from '../src/map/build.ts';
import { metresBetween } from '../src/map/links.ts';

const fixture = JSON.parse(
  await readFile(join(import.meta.dirname, 'fixtures', 'osm-haga.json'), 'utf8'),
) as { elements: OsmElement[] };
const HAGA = { lat: 57.6985, lon: 11.9545 };

let nextId = 1;
const node = (tags: Record<string, string>, east = 0, north = 0): OsmElement => ({
  type: 'node',
  id: nextId++,
  lat: HAGA.lat + north / 111_320,
  lon: HAGA.lon + east / (111_320 * Math.cos((HAGA.lat * Math.PI) / 180)),
  tags,
});
const names = (list: { name: { sv?: string; en?: string } }[]) => list.map((item) => item.name.sv ?? item.name.en);

// ---------- Which features can be places ----------

test('landmarks become candidates; businesses, ordinary streets and nameless things do not', () => {
  const found = candidates([
    node({ name: 'Stora torget', place: 'square' }),
    node({ name: 'Gamla fästningen', historic: 'fort' }),
    node({ name: 'Pizzeria Napoli', amenity: 'restaurant', wikidata: 'Q1' }),
    node({ name: 'Skor & Sånt', shop: 'shoes' }),
    node({ name: 'Hotell Utsikten', tourism: 'hotel' }),
    node({ name: 'Storgatan', highway: 'residential' }),
    node({ name: 'Torget', railway: 'tram_stop', wikidata: 'Q2' }),
    node({ leisure: 'park' }),
    node({ name: 'Hemliga trädgården', leisure: 'garden', access: 'private' }),
    { type: 'way', id: 99, tags: { name: 'Utan plats', place: 'square' } },
  ]);
  assert.deepEqual(names(found).sort(), ['Gamla fästningen', 'Stora torget']);
  assert.deepEqual(found.map((c) => c.kind).sort(), ['fort', 'square']);
});

test('a way or relation is placed at its centre', () => {
  const [park] = candidates([{ type: 'way', id: 1, center: { lat: 57.7, lon: 11.9 }, tags: { name: 'Parken', leisure: 'park' } }]);
  assert.deepEqual([park.lat, park.lon], [57.7, 11.9]);
});

test('names and aliases come from the tags people actually use', () => {
  const [church] = candidates([
    node({ name: "Saint Andrew's Church", 'name:sv': 'Engelska kyrkan', 'name:en': "Saint Andrew's Church", amenity: 'place_of_worship' }),
  ]);
  assert.deepEqual(church.name, { sv: 'Engelska kyrkan', en: "Saint Andrew's Church" });

  const [market] = candidates([
    node({ name: 'Feskekörka', alt_name: 'Fiskekyrkan;Fiskkyrkan', loc_name: 'Feskekôrka', old_name: 'Feskekörka', amenity: 'marketplace' }),
  ]);
  assert.deepEqual(market.name, { sv: 'Feskekörka' });
  assert.deepEqual(market.aliases, ['Fiskekyrkan', 'Fiskkyrkan'], 'spellings that fold to the name itself add nothing');
});

test('a name used by several features gives one candidate, the most notable', () => {
  const found = candidates([
    node({ name: 'Hagakyrkan', highway: 'pedestrian' }, 300, 0),
    node({ name: 'Hagakyrkan', amenity: 'place_of_worship', wikidata: 'Q3' }, 10, 0),
    node({ name: 'hagakyrkan', tourism: 'artwork' }, -300, 0),
  ]);
  assert.equal(found.length, 1);
  assert.equal(found[0].kind, 'church');
});

test('a feature known to Wikipedia or Wikidata outranks an unknown one of the same kind', () => {
  const [first, second, third] = candidates([
    node({ name: 'Lilla parken', leisure: 'park' }),
    node({ name: 'Kända parken', leisure: 'park', wikidata: 'Q4', wikipedia: 'sv:Kända parken' }),
    node({ name: 'Halvkända parken', leisure: 'park', wikidata: 'Q5' }),
  ]).sort((a, b) => b.score - a.score);
  assert.deepEqual(names([first, second, third]), ['Kända parken', 'Halvkända parken', 'Lilla parken']);
});

test('a place takes its kind from the tag that counts most', () => {
  const [both] = candidates([node({ name: 'Brunnen', tourism: 'artwork', amenity: 'fountain' })]);
  assert.equal(both.kind, 'fountain');
  const [sight] = candidates([node({ name: 'Gågatan', tourism: 'attraction', highway: 'pedestrian' })]);
  assert.equal(sight.kind, 'street', 'a sight that is also a street is called a street');
});

test('a place needs a name the player can type or say', () => {
  const found = candidates([
    node({ name: '上野公園', 'name:en': 'Ueno Park', leisure: 'park' }),
    node({ name: '東京タワー', historic: 'tower' }),
    node({ name: 'Храм', amenity: 'place_of_worship' }),
    node({ name: '42', place: 'square' }),
    node({ name: 'Ö', leisure: 'park' }),
    node({ name: 'Östra parken', leisure: 'park' }),
  ]);
  assert.deepEqual(found.map((c) => c.name), [{ en: 'Ueno Park' }, { sv: 'Östra parken' }]);
});

test('names that the game would take for a command are skipped, and reported', () => {
  const skipped: string[] = [];
  const found = candidates(
    [
      node({ name: 'Norr', leisure: 'park' }),
      node({ name: 'Titta', tourism: 'artwork' }),
      node({ name: 'Röst', tourism: 'museum' }),
      node({ name: 'Se & Hör-parken', leisure: 'park' }),
      node({ name: 'Norra parken', alt_name: 'Norr;Nordparken', leisure: 'park' }),
      node({ name: 'Storgatan', highway: 'residential' }),
    ],
    { sayable: (name) => sayable(name, sv.vocab), skipped },
  );
  assert.deepEqual(names(found), ['Norra parken']);
  assert.deepEqual(found[0].aliases, ['Nordparken'], 'an alias that is a command is dropped on its own');
  assert.deepEqual(skipped.sort(), ['Norr', 'Röst', 'Se & Hör-parken', 'Titta'], 'only features that would have been places');
});

// ---------- Which candidates are chosen ----------

test('the most notable places are chosen, but not two on top of each other', () => {
  const found = candidates([
    node({ name: 'Torget', place: 'square', wikidata: 'Q1' }, 0, 0),
    node({ name: 'Statyn på torget', historic: 'monument', wikidata: 'Q2' }, 15, 5),
    node({ name: 'Parken', leisure: 'park' }, 300, 0),
    node({ name: 'Bron', man_made: 'bridge' }, 0, 300),
    node({ name: 'Trappan', highway: 'steps' }, -300, 0),
  ]);
  const chosen = choosePlaces(found, { count: 3, spacing: 100, center: HAGA });
  assert.deepEqual(names(chosen), ['Torget', 'Parken', 'Bron']);
  for (const a of chosen) for (const b of chosen) if (a !== b) assert.ok(metresBetween(a, b) >= 100);
});

test('no kind of place takes over the map while others are on offer', () => {
  const churches = Array.from({ length: 6 }, (_, i) =>
    node({ name: `Kyrka ${i + 1}`, amenity: 'place_of_worship', wikidata: `Q${i}` }, i * 200, 0));
  const others = [
    node({ name: 'Parken', leisure: 'park' }, 0, 200),
    node({ name: 'Trappan', highway: 'steps' }, 200, 200),
    node({ name: 'Bron', man_made: 'bridge' }, 400, 200),
  ];
  const chosen = choosePlaces(candidates([...churches, ...others]), { count: 4, spacing: 50, center: HAGA });
  assert.equal(chosen.filter((c) => c.kind === 'church').length, 1);
  assert.equal(chosen.length, 4);

  const onlyChurches = choosePlaces(candidates(churches), { count: 4, spacing: 50, center: HAGA });
  assert.equal(onlyChurches.length, 4, 'with nothing else on offer, the map is still filled');
});

test('equally notable places are chosen nearest the centre first', () => {
  const found = candidates([
    node({ name: 'Bortre parken', leisure: 'park' }, 500, 0),
    node({ name: 'Närmaste parken', leisure: 'park' }, 50, 0),
    node({ name: 'Mellanparken', leisure: 'park' }, 250, 0),
  ]);
  assert.deepEqual(names(choosePlaces(found, { count: 2, spacing: 50, center: HAGA })), ['Närmaste parken', 'Mellanparken']);
});

// ---------- The whole build, on real data ----------

const build = (count = 8, elements = fixture.elements) =>
  buildMap({ id: 'haga-test', name: 'Haga, Göteborg', center: HAGA, radius: 700, count, elements });

test('real data from Haga becomes a consistent, walkable map', () => {
  const { map, left } = build();
  assert.deepEqual(validateMap(map), []);
  assert.equal(Object.keys(map.places).length + left.length, 8);
  assert.ok(Object.keys(map.places).length >= 6, `kept ${Object.keys(map.places)}`);

  assert.equal(map.id, 'haga-test');
  assert.deepEqual(map.name, { sv: 'Haga, Göteborg' });
  assert.match(map.attribution ?? '', /OpenStreetMap/);

  for (const [id, place] of Object.entries(map.places)) {
    assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/, 'ids are plain slugs');
    assert.ok(place.name.sv && place.kind && typeof place.lat === 'number' && typeof place.lon === 'number');
    assert.ok(exitsFrom(map, id).length >= 1);
    assert.ok(metresBetween({ id, lat: place.lat!, lon: place.lon! }, { id: 'c', ...HAGA }) <= 700);
  }
});

test('the places everyone knows in Haga are on the map', () => {
  const { map } = build(10);
  const ids = Object.keys(map.places);
  for (const expected of ['jarntorget', 'skansen-kronan', 'haga-nygata', 'feskekorka']) {
    assert.ok(ids.includes(expected), `${expected} in ${ids}`);
  }
  assert.ok(map.places.feskekorka.aliases?.sv?.includes('Fiskekyrkan'));
  assert.ok(!ids.some((id) => /pizz|restaurang|hotel/.test(id)));
});

test('a far-away feature cannot take the place of one with the same name nearby', () => {
  const near = node({ name: 'Kyrkan', amenity: 'place_of_worship' }, 100, 0);
  const famousButFar = node({ name: 'Kyrkan', amenity: 'place_of_worship', wikidata: 'Q1', wikipedia: 'sv:Kyrkan' }, 5000, 0);
  const { map } = build(8, [famousButFar, near, node({ name: 'Parken', leisure: 'park' }, 0, 200)]);
  assert.deepEqual(Object.keys(map.places).sort(), ['kyrkan', 'parken']);
  assert.ok(metresBetween({ id: '', lat: map.places.kyrkan.lat!, lon: map.places.kyrkan.lon! }, { id: '', ...HAGA }) < 200);
});

test('no other name for a place may also mean another place on the map', () => {
  const { map } = build(8, [
    node({ name: 'Stadsteatern', short_name: 'Teatern', amenity: 'theatre' }, 0, 0),
    node({ name: 'Folkteatern', short_name: 'Teatern', alt_name: 'Folkan', amenity: 'theatre' }, 300, 0),
    node({ name: 'Slottsparken', alt_name: 'Parken', leisure: 'park' }, 0, 300),
    node({ name: 'Parken', leisure: 'garden' }, 300, 300),
  ]);
  assert.equal(map.places.stadsteatern.aliases, undefined, '"Teatern" could be either theatre');
  assert.deepEqual(map.places.folkteatern.aliases, { sv: ['Folkan'] });
  assert.equal(map.places.slottsparken.aliases, undefined, '"Parken" is the name of another place');
  assert.deepEqual(validateMap(map), []);
});

test('the build passes on which names were skipped as commands', () => {
  const { map, skipped } = buildMap({
    id: 'x', name: 'X', center: HAGA, radius: 700, count: 8, sayable: (name) => sayable(name, sv.vocab),
    elements: [node({ name: 'Norr', leisure: 'park' }, 0, 0), node({ name: 'Torget', place: 'square' }, 200, 0), node({ name: 'Bron', man_made: 'bridge' }, 0, 200)],
  });
  assert.deepEqual(Object.keys(map.places).sort(), ['bron', 'torget']);
  assert.deepEqual(skipped, ['Norr']);
  assert.deepEqual(build().skipped, []);
});

test('the map starts at the place nearest the centre', () => {
  const { map } = build();
  const [first, ...rest] = Object.entries(map.places);
  const far = (place: { lat?: number; lon?: number }) => metresBetween({ id: 'p', lat: place.lat!, lon: place.lon! }, { id: 'c', ...HAGA });
  for (const [, place] of rest) assert.ok(far(first[1]) <= far(place));
});

test('the same data always gives the same map, whatever order it arrives in', () => {
  const again = build(8, [...fixture.elements].reverse());
  assert.deepEqual(again, build());
});

test('more places can be asked for, as harder levels will', () => {
  const { map } = build(16);
  assert.deepEqual(validateMap(map), []);
  assert.ok(Object.keys(map.places).length > 10);
});

test('an area with nothing notable is refused with a clear message', () => {
  assert.throws(() => build(8, [node({ name: 'Storgatan', highway: 'residential' })]), /no places/i);
  assert.throws(() => build(8, [node({ name: 'Ensam staty', historic: 'monument' })]), /at least two/i);
});

// ---------- The answer from OpenStreetMap ----------

test('an answer that is not a finished search is refused, never built into a map', () => {
  assert.deepEqual(elementsFrom({ elements: fixture.elements }), fixture.elements);
  assert.throws(
    () => elementsFrom({ elements: [], remark: 'runtime error: Query timed out in "query" at line 3 after 61 seconds.' }),
    /could not finish.*timed out/is,
  );
  assert.throws(() => elementsFrom({ elements: fixture.elements.slice(0, 5), remark: 'runtime error: out of memory' }), /could not finish/i);
  for (const junk of [{ name: 'kvarteret', scripts: {} }, [], null, 'text', { elements: 'many' }]) {
    assert.throws(() => elementsFrom(junk), /not an Overpass answer/i);
  }
});

// ---------- The question put to OpenStreetMap ----------

test('the query asks for named landmarks around the centre, and not for businesses', () => {
  const query = overpassQuery(HAGA, 700);
  assert.match(query, /around:700,57\.6985,11\.9545/);
  assert.match(query, /\[name\]/);
  assert.match(query, /out center tags/);
  assert.match(query, /square/);
  assert.doesNotMatch(query, /restaurant|shop|hotel/);
});
