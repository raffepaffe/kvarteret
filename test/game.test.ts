import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Game } from '../src/engine/engine.ts';
import { Session } from '../src/engine/session.ts';
import { loadAdventure, loadIndex } from '../src/engine/content.ts';
import { parse } from '../src/engine/parser.ts';
import { solve, validate } from '../src/engine/validate.ts';
import { sv } from '../src/i18n/sv.ts';
import type { Interpreter } from '../src/engine/interpreter.ts';
import type { Adventure, Line, MapPack } from '../src/engine/types.ts';

const read = async (path: string) =>
  JSON.parse(await readFile(join(import.meta.dirname, '..', 'content', path), 'utf8'));

const { map, adventure } = await loadAdventure(read, 'kanonens-hicka');
const newGame = () => new Game(map, adventure, sv);
const text = (lines: Line[]) => lines.map((line) => line.text).join('\n');

test('every adventure in the index loads, fits its map and can be won', async () => {
  const index = await loadIndex(read);
  assert.ok(index.adventures.length > 0);
  for (const id of index.adventures) {
    const loaded = await loadAdventure(read, id); // throws if validation fails
    const game = new Game(loaded.map, loaded.adventure, sv);
    assert.notEqual(solve(game), null, `${id} has no solution`);
  }
});

test('level 1 is solved in five moves', () => {
  assert.equal(solve(newGame())?.length, 5);
});

test('a player can win by typing Swedish commands', async () => {
  const session = new Session(newGame());
  const { state } = session.game;

  assert.match(text(session.game.start()), /Järntorget/);
  assert.match(text(await session.input('nordost')), /makrill/);
  assert.equal(text(await session.input('Ta makrillen!')), 'Du tar makrillen.');
  assert.match(text(await session.input('gå till Haga')), /Haga Nygata/);
  assert.match(text(await session.input('söder')), /kanon/);
  const end = await session.input('ge makrillen till kanonen');

  assert.equal(end.at(-1)?.kind, 'won');
  assert.equal(state.ended, 'won');
  assert.equal(state.moves, 5);
  assert.equal(state.score, 65);
  assert.equal(text(await session.input('norr')), sv.m.over);
});

test('the whole map and the bun give the maximum score', async () => {
  const session = new Session(newGame());
  for (const command of ['öster', 'ta bullen', 'ät bullen', 'norr', 'ta fisk', 'sydväst', 'söder', 'norr', 'öster', 'söder', 'mata kanonen med makrill']) {
    await session.input(command);
  }
  assert.equal(session.game.state.ended, 'won');
  assert.equal(session.game.state.score, session.game.maxScore);
  assert.equal(session.game.maxScore, 75);
});

test('the parser understands the ways people phrase things', () => {
  const game = newGame();
  const at = (place: string, held: string[] = []) => {
    game.state.place = place;
    for (const id of held) game.state.where[id] = '@inv';
    return game.parseContext();
  };
  const p = (input: string, ctx = at('jarntorget')) => parse(input, ctx, sv.vocab);

  assert.deepEqual(p('norr'), { action: { type: 'go', dir: 'n' } });
  assert.deepEqual(p('Gå norrut.'), { action: { type: 'go', dir: 'n' } });
  assert.deepEqual(p('ö'), { action: { type: 'go', dir: 'e' } });
  assert.deepEqual(p('soder'), { action: { type: 'go', dir: 's' } }, 'works without å ä ö');
  assert.deepEqual(p('jag vill gå till fiskekyrkan'), { action: { type: 'go', dir: 'ne' } });
  assert.deepEqual(p('Slottsskogen'), { action: { type: 'go', dir: 's' } });
  assert.deepEqual(p('gå till skansen kronan'), { error: 'too_far' });
  assert.deepEqual(p('gå'), { error: 'where' });
  assert.deepEqual(p('titta'), { action: { type: 'look' } });
  assert.deepEqual(p('titta på spårvagnen'), { action: { type: 'examine', thing: 'sparvagn' } });
  assert.deepEqual(p('prata med spårvagnen'), { action: { type: 'talk', thing: 'sparvagn' } });
  assert.deepEqual(p('ta'), { error: 'no_noun', verb: 'take' });
  assert.deepEqual(p('ta makrillen'), { error: 'not_here', verb: 'take' });
  assert.deepEqual(p('dansa'), { error: 'unknown' });
  assert.deepEqual(p('   '), { error: 'empty' });

  const cannon = at('skansen-kronan', ['makrill', 'bulle']);
  const feed = { action: { type: 'use', thing: 'makrill', target: 'kanon' } };
  assert.deepEqual(p('ge makrillen till kanonen', cannon), feed);
  assert.deepEqual(p('mata kanonen med makrill', cannon), feed);
  assert.deepEqual(p('använd fisken på kanonen', cannon), feed);
  assert.deepEqual(p('ät bullen', cannon), { action: { type: 'use', thing: 'bulle' } });
  assert.deepEqual(p('kanonen', cannon), { action: { type: 'examine', thing: 'kanon' } });
});

test('things that cannot be taken refuse in character', async () => {
  const session = new Session(newGame());
  assert.equal(text(await session.input('ta spårvagnen')), 'Spårvagnen får inte plats i fickan.');
  assert.equal(text(await session.input('saker')), 'Du bär inte på någonting.');
});

test('a saved game continues where it stopped', async () => {
  const first = new Session(newGame());
  await first.input('nordost');
  await first.input('ta makrillen');
  const saved = JSON.parse(JSON.stringify(first.game.state));

  const second = new Game(map, adventure, sv, saved);
  assert.match(text(second.resume()), /Feskekôrka/);
  assert.deepEqual(second.held(), ['makrill']);
});

test('an interpreter can only pick an action that is possible right now', async () => {
  const picks = (reply: Awaited<ReturnType<Interpreter['interpret']>>): Interpreter => ({
    interpret: async () => reply,
  });

  const allowed = new Session(newGame(), picks({ action: { type: 'go', dir: 'e' } }));
  assert.match(text(await allowed.input('jag är sugen på bullar')), /Haga Nygata/);

  const invented = new Session(newGame(), picks({ action: { type: 'take', thing: 'kanon' } }));
  assert.equal(text(await invented.input('fixa allt åt mig')), sv.m.unknown);
  assert.equal(invented.game.state.moves, 0);

  const joke = new Session(newGame(), picks({ say: 'Du dansar. Spårvagnen ser besvärad ut.' }));
  assert.equal(text(await joke.input('dansa')), 'Du dansar. Spårvagnen ser besvärad ut.');

  const broken = new Session(newGame(), { interpret: async () => { throw new Error('offline'); } });
  assert.equal(text(await broken.input('dansa')), sv.m.unknown);

  const slow = new Session(newGame(), { interpret: () => new Promise(() => {}) }, 20);
  assert.equal(text(await slow.input('dansa')), sv.m.unknown);
});

test('a blocked way opens when its flag is set, and bad content is reported', () => {
  const tinyMap: MapPack = {
    id: 'tiny',
    name: { sv: 'Liten' },
    places: { a: { name: { sv: 'A' } }, b: { name: { sv: 'B' } } },
    links: [{ from: 'a', to: 'b', dir: 'n' }],
  };
  const tiny: Adventure = {
    id: 'tiny-adventure',
    map: 'tiny',
    level: 2,
    title: { sv: 'Liten' },
    intro: { sv: 'Start.' },
    start: 'a',
    places: { a: { description: { sv: 'Här.' } }, b: { description: { sv: 'Där.' } } },
    things: {
      spak: { noun: { sv: { a: 'en spak', the: 'spaken', words: ['spak', 'spaken'] } }, place: 'a' },
    },
    rules: [
      { when: { verb: 'use', thing: 'spak' }, then: [{ say: { sv: 'Bommen går upp.' } }, { set: 'open' }] },
    ],
    blocks: [{ from: 'a', to: 'b', unless: 'open', message: { sv: 'En bom är i vägen.' } }],
  };
  assert.deepEqual(validate(tinyMap, tiny), []);

  const game = new Game(tinyMap, tiny, sv);
  assert.equal(text(game.act({ type: 'go', dir: 'n' })), 'En bom är i vägen.');
  assert.equal(text(game.act({ type: 'use', thing: 'spak' })), 'Bommen går upp.');
  assert.match(text(game.act({ type: 'go', dir: 'n' })), /^B\n/);

  const broken: Adventure = { ...tiny, start: 'nowhere', rules: [{ when: { verb: 'use', thing: 'ghost' }, then: [] }] };
  const errors = validate(tinyMap, broken);
  assert.ok(errors.some((e) => e.includes('nowhere')));
  assert.ok(errors.some((e) => e.includes('ghost')));
});

test('trying a way that does not exist, or a thing that is not here, is not a move', async () => {
  const session = new Session(newGame());
  await session.input('väster');
  await session.input('ta makrillen');
  assert.equal(session.game.state.moves, 0);
  await session.input('nordost');
  assert.equal(session.game.state.moves, 1);
});
