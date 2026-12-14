import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Game } from '../src/engine/engine.ts';
import { Session } from '../src/engine/session.ts';
import { loadAdventure } from '../src/engine/content.ts';
import { sv } from '../src/i18n/sv.ts';
import { distance } from '../src/engine/text.ts';
import type { Line } from '../src/engine/types.ts';

const read = async (path: string) =>
  JSON.parse(await readFile(join(import.meta.dirname, '..', 'content', path), 'utf8'));

const { map, adventure } = await loadAdventure(read, 'kanonens-hicka');
const newSession = () => new Session(new Game(map, adventure, sv));
const text = (lines: Line[]) => lines.map((line) => line.text).join('\n');

test('begin opens a new game with the intro and a saved one with a welcome back', async () => {
  const first = newSession();
  assert.equal(first.begin()[0].kind, 'title');

  await first.input('nordost');
  const saved = JSON.parse(JSON.stringify(first.game.state));
  const second = new Session(new Game(map, adventure, sv, saved));
  assert.equal(second.begin()[0].text, sv.m.resumed);
});

test('repeat says the last thing again, as often as asked, without costing a move', async () => {
  const session = newSession();
  const opening = session.begin();
  assert.deepEqual(await session.input('upprepa'), opening);

  const arrived = await session.input('nordost');
  assert.deepEqual(await session.input('En gång till!'), arrived);
  assert.deepEqual(await session.input('vad sa du'), arrived);
  assert.equal(session.game.state.moves, 1);
});

test('repeat before anything was said has a plain answer', async () => {
  assert.equal(text(await newSession().input('upprepa')), sv.m.nothingToRepeat);
});

test('the player can switch between voice and text at any time', async () => {
  const session = newSession();
  session.begin();
  assert.equal(session.mode, 'text');

  assert.equal(text(await session.input('röstläge')), sv.m.voiceOn);
  assert.equal(session.mode, 'voice');

  const arrived = await session.input('nordost');
  assert.equal(text(await session.input('Textläge.')), sv.m.voiceOff);
  assert.equal(session.mode, 'text');

  assert.equal(session.game.state.place, 'feskekorka', 'switching does not disturb the game');
  assert.equal(session.game.state.moves, 1, 'switching is not a move');
  assert.deepEqual(await session.input('upprepa'), arrived, 'the switch itself is not what gets repeated');
});

test('the mode can still be switched when the adventure is over', async () => {
  const session = newSession();
  session.begin();
  for (const command of ['nordost', 'ta makrillen', 'söder', 'söder', 'mata kanonen med makrillen']) {
    await session.input(command);
  }
  assert.equal(session.game.state.ended, 'won');
  assert.equal(text(await session.input('röstläge')), sv.m.voiceOn);
  assert.equal(session.mode, 'voice');
});

test('the recogniser\'s best guess stands unless a near-identical one is possible right now', () => {
  const session = newSession();
  session.begin();

  assert.equal(session.pick(['nord ost', 'nordost', 'nordhorst']), 'nordost', 'the same words, spelt so they work');
  assert.equal(session.pick(['röst lägg', 'röstläge']), 'röstläge', 'a control one letter away');
  assert.equal(session.pick(['gå till hagen', 'gå till Haga']), 'gå till Haga', 'a place one ending away');
  assert.equal(session.pick(['titta', 'saker']), 'titta', 'a best guess that works is kept');
  assert.equal(session.pick(['blä', 'blö']), 'blä', 'with nothing understood, the best guess stands');
  assert.equal(session.pick([]), '');
});

test('a guess that sounds different never replaces what the player most likely said', () => {
  const session = newSession();
  session.begin();

  assert.equal(session.pick(['nej', 'nä', 'nö']), 'nej', '"nö" is a direction, but nobody said it');
  assert.equal(session.pick(['hoppa', 'å', 'ö']), 'hoppa');
  assert.equal(session.pick(['hej', 'i dag']), 'hej');
  assert.equal(session.pick(['ta makrillen', 'ta spårvagnen']), 'ta makrillen');
  assert.equal(session.pick(['väst', 'öst']), 'väst', 'no way west here, but east was not said');
});

test('a later guess is never used to restart, or to try something impossible', () => {
  const session = newSession();
  session.begin();

  assert.equal(session.pick(['börja', 'börja om']), 'börja', 'restarting wipes the game');
  assert.equal(session.pick(['gå till Skansen', 'gå till Skansin']), 'gå till Skansen');
  assert.equal(session.pick(['söder ut', 'söderut']), 'söderut', 'possible here');
  assert.equal(session.pick(['väster ut', 'västerut']), 'väster ut', 'there is no way west');
});

test('an answer to something not understood does not replace what repeat says', async () => {
  const session = newSession();
  session.begin();
  const arrived = await session.input('nordost');

  for (const noise of ['blä blä', '', 'gå', 'ta', 'ta kanonen', 'gå till Slottsskogen']) {
    await session.input(noise);
    assert.deepEqual(await session.input('upprepa'), arrived, `after "${noise}"`);
  }

  const looked = await session.input('titta på makrillen');
  assert.deepEqual(await session.input('upprepa'), looked, 'a real answer does replace it');
});

test('help tells the player how to switch mode and how to hear things again', async () => {
  const help = text(await newSession().input('hjälp'));
  assert.match(help, /röstläge/);
  assert.match(help, /textläge/);
  assert.match(help, /upprepa/);
});

test('the page can switch mode directly, as its buttons do', () => {
  const session = newSession();
  const opening = session.begin();
  assert.equal(text(session.switchTo('voice')), sv.m.voiceOn);
  assert.equal(session.mode, 'voice');
  assert.equal(text(session.switchTo('text')), sv.m.voiceOff);
  assert.equal(session.mode, 'text');
  assert.equal(session.game.state.moves, 0);
  assert.deepEqual(opening, session.begin());
});

test('where nothing can be read aloud, asking for voice says so and text mode stays', async () => {
  const session = newSession();
  session.begin();
  session.canSpeak = false;

  assert.equal(text(await session.input('röstläge')), sv.m.voiceUnavailable);
  assert.equal(session.mode, 'text');
  assert.equal(text(session.switchTo('voice')), sv.m.voiceUnavailable);
  assert.equal(session.mode, 'text');
  assert.equal(text(await session.input('textläge')), sv.m.voiceOff, 'asking for text is always fine');
});

test('distance counts the letters that differ between two words', () => {
  assert.equal(distance('nordost', 'nordost'), 0);
  assert.equal(distance('rostlagg', 'rostlage'), 1);
  assert.equal(distance('nej', 'no'), 2);
  assert.equal(distance('', 'tre'), 3);
  assert.equal(distance('haga', 'hagen'), 2);
});
