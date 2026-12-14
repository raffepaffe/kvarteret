import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { Game, exitsFrom } from '../src/engine/engine.ts';
import { Session } from '../src/engine/session.ts';
import { stroll } from '../src/engine/stroll.ts';
import { loadStroll } from '../src/engine/content.ts';
import { validate } from '../src/engine/validate.ts';
import { PLACE_KINDS } from '../src/map/osm.ts';
import { buildMap } from '../src/map/build.ts';
import { readOptions } from '../tools/map.ts';
import { sayable } from '../src/engine/parser.ts';
import { usableSave } from '../src/engine/save.ts';
import { sv } from '../src/i18n/sv.ts';
import type { MapPack } from '../src/engine/types.ts';

const root = join(import.meta.dirname, '..');
const json = async (path: string) => JSON.parse(await readFile(join(root, path), 'utf8'));
const fixture = await json('test/fixtures/osm-haga.json');
const { map: haga } = buildMap({
  id: 'haga-test', name: 'Haga, Göteborg', center: { lat: 57.6985, lon: 11.9545 }, radius: 700, count: 8, elements: fixture.elements,
});

// ---------- A stroll: a map walked without a story ----------

test('a stroll fits its map, starts at the first place and has nothing to solve', () => {
  const adventure = stroll(haga, sv);
  assert.deepEqual(validate(haga, adventure), []);
  assert.equal(adventure.map, haga.id);
  assert.equal(adventure.start, Object.keys(haga.places)[0]);
  assert.match(adventure.title.sv ?? '', /Haga, Göteborg/);
  assert.deepEqual([adventure.things, adventure.rules], [{}, []]);
  assert.equal(adventure.id, 'promenad:haga-test', 'an id no adventure file can have, so their saves never mix');
});

test('every place on a stroll is described according to what kind of place it is', () => {
  const adventure = stroll(haga, sv);
  for (const [id, place] of Object.entries(haga.places)) {
    assert.equal(adventure.places[id].description.sv, sv.stroll.kinds[place.kind!], id);
  }
  const odd: MapPack = { id: 'odd', name: { sv: 'Udda' }, places: { a: { name: { sv: 'A' }, kind: 'volcano' }, b: { name: { sv: 'B' } } }, links: [{ from: 'a', to: 'b', dir: 'n' }] };
  const described = stroll(odd, sv).places;
  assert.equal(described.a.description.sv, sv.stroll.other);
  assert.equal(described.b.description.sv, sv.stroll.other);

  odd.places.a.kind = 'constructor';
  assert.equal(stroll(odd, sv).places.a.description.sv, sv.stroll.other, 'a kind is looked up, never run');
});

test('the Swedish wording covers every kind of place the map builder can produce', () => {
  for (const kind of PLACE_KINDS) assert.ok(sv.stroll.kinds[kind], `no description for "${kind}"`);
});

test('a player can walk a stroll by direction and by place name, and it never ends', async () => {
  const session = new Session(new Game(haga, stroll(haga, sv), sv));
  const opening = session.begin().map((line) => line.text).join('\n');
  assert.match(opening, /Haga Nygata/);

  const start = session.game.state.place;
  const exit = exitsFrom(haga, start)[0];
  await session.input(sv.dirName[exit.dir]);
  assert.equal(session.game.state.place, exit.to);

  await session.input(`gå till ${haga.places[start].name.sv}`);
  assert.equal(session.game.state.place, start);

  for (let i = 0; i < 30; i++) await session.input(sv.dirName[exitsFrom(haga, session.game.state.place)[0].dir]);
  assert.equal(session.game.state.ended, null);
  assert.ok(session.game.state.score > 0, 'new places still give points');
});

test('every map in the content folder can be strolled, and every place reached by saying its name', async () => {
  for (const file of (await readdir(join(root, 'content/maps'))).filter((name) => name.endsWith('.json'))) {
    const map = (await json(`content/maps/${file}`)) as MapPack;
    assert.deepEqual(validate(map, stroll(map, sv)), [], file);
    for (const [id, place] of Object.entries(map.places)) {
      for (const name of [place.name.sv ?? place.name.en ?? '', ...(place.aliases?.sv ?? [])]) {
        assert.ok(sayable(name, sv.vocab), `${file}: "${name}" (${id}) would be taken for a command`);
      }
    }
  }
});

test('naming the place you are standing on gets a plain answer and is not a move', async () => {
  const session = new Session(new Game(haga, stroll(haga, sv), sv));
  session.begin();
  const here = haga.places[session.game.state.place].name.sv!;
  for (const said of [here, `gå till ${here}`]) {
    assert.equal((await session.input(said)).map((line) => line.text).join(' '), sv.m.alreadyHere, said);
  }
  assert.equal(session.game.state.moves, 0);
});

// ---------- Names and commands ----------

test('a name is sayable when saying it next door takes you there', () => {
  for (const name of ['Haga Nygata', 'Feskekörka', 'Norra Älvstranden', 'Västra Hamngatan', 'Östra Hamngatan', 'Södra Vägen', 'Skansen Kronan', 'Gå-gatan']) {
    assert.ok(sayable(name, sv.vocab), name);
  }
  for (const name of ['Norr', 'Syd', 'Öster', 'Ö', 'Titta', 'Hjälp', 'Saker', 'Röst', 'Text', 'Tyst', 'Se & Hör-parken', 'I Love Parken', '東京', '42', '', '  ']) {
    assert.ok(!sayable(name, sv.vocab), name);
  }
});

// ---------- Saved games ----------

test('a saved game is only used if it still fits the map and the adventure', () => {
  const adventure = stroll(haga, sv);
  const game = new Game(haga, adventure, sv);
  game.start();
  game.act({ type: 'go', dir: exitsFrom(haga, game.state.place)[0].dir });
  const good = JSON.parse(JSON.stringify(game.state));
  assert.ok(usableSave(good, haga, adventure));

  const bad = (change: (state: any) => void) => {
    const state = structuredClone(good);
    change(state);
    return usableSave(state, haga, adventure);
  };
  assert.ok(!bad((s) => { s.place = 'riven-kyrka'; }), 'standing on a place that is gone');
  assert.ok(!bad((s) => { s.visited.push('riven-kyrka'); }), 'having visited a place that is gone');
  assert.ok(!bad((s) => { s.score = 9999; }), 'more points than the adventure has');
  assert.ok(!bad((s) => { s.score = -1; }));
  assert.ok(!bad((s) => { s.moves = 'many'; }));
  assert.ok(!bad((s) => { delete s.flags; }));
  assert.ok(!bad((s) => { s.visited = 'all'; }));
  for (const junk of [null, undefined, 'x', 7, [], {}]) assert.ok(!usableSave(junk, haga, adventure));
});

test('a stroll is loaded by map id, and only a plain id is ever read from disk', async () => {
  const asked: string[] = [];
  const read = async (path: string) => {
    asked.push(path);
    return json(`content/${path}`);
  };

  const { map, adventure } = await loadStroll(read, 'goteborg-haga-osm', sv);
  assert.equal(map.id, 'goteborg-haga-osm');
  assert.equal(adventure.map, map.id);
  assert.deepEqual(asked, ['maps/goteborg-haga-osm.json']);

  for (const id of ['../index', 'maps/../../x', 'Haga', '', 'a/b', 'a.json', '%2e%2e']) {
    await assert.rejects(loadStroll(read, id, sv), /map id/i, id);
  }
  assert.equal(asked.length, 1, 'nothing was read for the bad ids');
});

test('a stroll on a broken map is refused', async () => {
  const broken = async () => ({ id: 'broken', name: { sv: 'Trasig' }, places: { a: { name: { sv: 'A' } }, b: { name: { sv: 'B' } } }, links: [] });
  await assert.rejects(loadStroll(broken, 'broken', sv), /cannot be reached/);
  const misfiled = async () => ({ id: 'other', name: { sv: 'Annan' }, places: { a: { name: { sv: 'A' } } }, links: [] });
  await assert.rejects(loadStroll(misfiled, 'wanted', sv), /not "wanted"/);
});

// ---------- The command that makes a map ----------

test('the map command reads its options and fills in defaults', () => {
  assert.deepEqual(readOptions(['--id', 'haga', '--name', 'Haga, Göteborg', '--at', '57.6985,11.9545']), {
    id: 'haga', name: 'Haga, Göteborg', center: { lat: 57.6985, lon: 11.9545 }, radius: 700, count: 8, from: undefined, force: false, dryRun: false,
  });
  const all = readOptions(['--id', 'x-1', '--name', 'X', '--at', '-33.9, 18.4', '--radius', '1200', '--places', '14', '--from', 'saved.json', '--force', '--dry-run']);
  assert.deepEqual(all, { id: 'x-1', name: 'X', center: { lat: -33.9, lon: 18.4 }, radius: 1200, count: 14, from: 'saved.json', force: true, dryRun: true });
});

test('the map command refuses options that would give a bad map or write to a bad place', () => {
  const base = ['--id', 'haga', '--name', 'Haga', '--at', '57.7,11.95'];
  const without = (flag: string) => base.filter((_, i) => base[i] !== flag && base[i - 1] !== flag);
  assert.throws(() => readOptions(without('--id')), /--id/);
  assert.throws(() => readOptions(without('--name')), /--name/);
  assert.throws(() => readOptions(without('--at')), /--at/);
  for (const id of ['../secrets', 'Haga', 'a b', '', 'x/y', '.hidden']) {
    assert.throws(() => readOptions(['--id', id, '--name', 'Haga', '--at', '57.7,11.95']), /--id/, id);
  }
  for (const at of ['57.7', 'north,east', '91,10', '10,181', '57.7,11.95,3']) {
    assert.throws(() => readOptions(['--id', 'haga', '--name', 'Haga', '--at', at]), /--at/, at);
  }
  assert.throws(() => readOptions([...base, '--radius', '20']), /--radius/);
  assert.throws(() => readOptions([...base, '--radius', '90000']), /--radius/);
  assert.throws(() => readOptions([...base, '--radius', 'big']), /--radius/);
  assert.throws(() => readOptions([...base, '--places', '1']), /--places/);
  assert.throws(() => readOptions([...base, '--places', '200']), /--places/);
  assert.throws(() => readOptions([...base, '--surprise']), /surprise/);
  assert.throws(() => readOptions([...base, '--from', '']), /--from/);
  assert.throws(() => readOptions([...base, '--from', '  ']), /--from/);
});
