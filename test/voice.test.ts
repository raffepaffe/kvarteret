import { test } from 'node:test';
import assert from 'node:assert/strict';

import { Voice, pickVoice, problemFor, spoken } from '../src/voice/voice.ts';
import type { Ear, Heard, Speaker, VoiceState } from '../src/voice/voice.ts';

/** A speaker that records what it is asked to say and finishes each line on demand. */
function fakeSpeaker() {
  const said: string[] = [];
  const langs: string[] = [];
  let finish: (() => void) | null = null;
  const counts = { cancelled: 0 };
  const speaker: Speaker = {
    speak(text, lang) {
      said.push(text);
      langs.push(lang);
      return new Promise<void>((resolve) => { finish = resolve; });
    },
    cancel() {
      counts.cancelled++;
      finish?.();
      finish = null;
    },
  };
  /** Lets the line being spoken come to its natural end. */
  const done = async () => {
    finish?.();
    finish = null;
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { speaker, said, langs, done, counts };
}

/** A microphone that hears whatever the test tells it to. */
function fakeEar() {
  const calls: string[] = [];
  let settle: ((result: Heard) => void) | null = null;
  let partial: (text: string) => void = () => {};
  const ear: Ear = {
    listen(lang, onPartial) {
      calls.push(lang);
      partial = onPartial;
      return new Promise<Heard>((resolve) => { settle = resolve; });
    },
    stop() {
      calls.push('stop');
      settle?.({ problem: 'stopped' });
      settle = null;
    },
    finish() {
      calls.push('finish');
    },
  };
  return {
    ear,
    calls,
    hears: (result: Heard) => settle?.(result),
    partially: (text: string) => partial(text),
  };
}

test('spoken text is one utterance per line, each ending in a pause', () => {
  assert.deepEqual(
    spoken([{ kind: 'place', text: 'Järntorget' }, { text: ' En spårvagn står på tvären. ' }, { text: '' }, { text: 'Vart nu?' }]),
    ['Järntorget.', 'En spårvagn står på tvären.', 'Vart nu?'],
  );
});

test('lines are spoken in order, in the language asked for', async () => {
  const { speaker, said, langs, done } = fakeSpeaker();
  const states: VoiceState[] = [];
  const voice = new Voice({ speaker, ear: null, lang: 'sv-SE', onState: (state) => states.push(state) });

  const finished = voice.say([{ text: 'Ett.' }, { text: 'Två.' }]);
  assert.deepEqual(said, ['Ett.']);
  assert.equal(voice.state, 'speaking');
  await done();
  assert.deepEqual(said, ['Ett.', 'Två.']);
  await done();
  await finished;

  assert.deepEqual(langs, ['sv-SE', 'sv-SE']);
  assert.equal(voice.state, 'idle');
  assert.deepEqual(states, ['speaking', 'idle']);
});

test('a new answer cuts off the one being spoken', async () => {
  const { speaker, said, done } = fakeSpeaker();
  const voice = new Voice({ speaker, ear: null, lang: 'sv-SE' });

  const first = voice.say([{ text: 'Gammalt ett.' }, { text: 'Gammalt två.' }]);
  const second = voice.say([{ text: 'Nytt.' }]);
  await done();
  await Promise.all([first, second]);

  assert.deepEqual(said, ['Gammalt ett.', 'Nytt.']);
  assert.equal(voice.state, 'idle');
});

test('listening starts at once, silences the speaker and returns what was heard', async () => {
  const { speaker, said } = fakeSpeaker();
  const { ear, calls, hears } = fakeEar();
  const voice = new Voice({ speaker, ear, lang: 'sv-SE' });

  const speaking = voice.say([{ text: 'En lång mening.' }, { text: 'Som aldrig sägs.' }]);
  const listening = voice.listen();
  assert.deepEqual(calls, ['sv-SE'], 'the microphone opens in the same tick as the tap');
  assert.equal(voice.state, 'listening');

  hears({ heard: ['nordost', 'nord ost'] });
  assert.deepEqual(await listening, { heard: ['nordost', 'nord ost'] });
  await speaking;
  assert.deepEqual(said, ['En lång mening.'], 'the rest of the old answer is dropped');
  assert.equal(voice.state, 'idle');
});

test('words are passed on while they are being recognised', async () => {
  const { ear, hears, partially } = fakeEar();
  const partials: string[] = [];
  const voice = new Voice({ speaker: null, ear, lang: 'sv-SE', onPartial: (text) => partials.push(text) });

  const listening = voice.listen();
  partially('gå');
  partially('gå till haga');
  hears({ heard: ['gå till Haga'] });
  await listening;

  assert.deepEqual(partials, ['gå', 'gå till haga']);
});

test('hearing nothing, and every way listening can fail, is reported as a problem', async () => {
  const silent = fakeEar();
  const quiet = new Voice({ speaker: null, ear: silent.ear, lang: 'sv-SE' });
  const listening = quiet.listen();
  silent.hears({ heard: ['', '  '] });
  assert.deepEqual(await listening, { problem: 'nothing' });

  const none = new Voice({ speaker: null, ear: null, lang: 'sv-SE' });
  assert.equal(none.canListen, false);
  assert.deepEqual(await none.listen(), { problem: 'unavailable' });

  const broken: Ear = { listen: () => Promise.reject(new Error('boom')), stop() {}, finish() {} };
  const failing = new Voice({ speaker: null, ear: broken, lang: 'sv-SE' });
  assert.deepEqual(await failing.listen(), { problem: 'failed' });
  assert.equal(failing.state, 'idle');

  const throwing: Ear = { listen: () => { throw new Error('not allowed to start'); }, stop() {}, finish() {} };
  assert.deepEqual(await new Voice({ speaker: null, ear: throwing, lang: 'sv-SE' }).listen(), { problem: 'failed' });
});

test('hush stops both speaking and listening', async () => {
  const { speaker, said } = fakeSpeaker();
  const { ear } = fakeEar();
  const voice = new Voice({ speaker, ear, lang: 'sv-SE' });

  const speaking = voice.say([{ text: 'Ett.' }, { text: 'Två.' }]);
  voice.hush();
  await speaking;
  assert.deepEqual(said, ['Ett.']);
  assert.equal(voice.state, 'idle');

  const listening = voice.listen();
  voice.hush();
  assert.deepEqual(await listening, { problem: 'stopped' });
  assert.equal(voice.state, 'idle');
});

test('without a speaker, saying something is a quiet no-op', async () => {
  const voice = new Voice({ speaker: null, ear: null, lang: 'sv-SE' });
  assert.equal(voice.canSpeak, false);
  await voice.say([{ text: 'Ingen hör detta.' }]);
  assert.equal(voice.state, 'idle');
});

test('a speaker that fails does not leave the voice stuck', async () => {
  const speaker: Speaker = { speak: () => Promise.reject(new Error('no audio')), cancel() {} };
  const voice = new Voice({ speaker, ear: null, lang: 'sv-SE' });
  await voice.say([{ text: 'Ett.' }, { text: 'Två.' }]);
  assert.equal(voice.state, 'idle');
});

test('recogniser error codes map to the problems the player is told about', () => {
  assert.equal(problemFor('no-speech'), 'nothing');
  assert.equal(problemFor('aborted'), 'stopped');
  assert.equal(problemFor('not-allowed'), 'denied');
  assert.equal(problemFor('service-not-allowed'), 'denied');
  assert.equal(problemFor('audio-capture'), 'unavailable');
  assert.equal(problemFor('language-not-supported'), 'unavailable');
  assert.equal(problemFor('network'), 'failed');
  assert.equal(problemFor('something-new'), 'failed');
});

test('the voice chosen speaks the right language, preferring an exact and a local one', () => {
  const voices = [
    { name: 'Samantha', lang: 'en-US', localService: true },
    { name: 'Finlandssvenska', lang: 'sv-FI', localService: true },
    { name: 'Moln-Svenska', lang: 'sv-SE', localService: false },
    { name: 'Alva', lang: 'sv_SE', localService: true },
  ];
  assert.equal(pickVoice(voices, 'sv-SE')?.name, 'Alva', 'exact language, on the device');
  assert.equal(pickVoice(voices.slice(0, 3), 'sv-SE')?.name, 'Moln-Svenska', 'exact language beats local');
  assert.equal(pickVoice(voices.slice(0, 2), 'sv-SE')?.name, 'Finlandssvenska', 'same language, other region');
  assert.equal(pickVoice(voices.slice(0, 1), 'sv-SE'), undefined, 'never a voice in another language');
  assert.equal(pickVoice([], 'sv-SE'), undefined);
});

test('nothing is cancelled or stopped when nothing is going on', async () => {
  const { speaker, done, counts } = fakeSpeaker();
  const { ear, calls, hears } = fakeEar();
  const voice = new Voice({ speaker, ear, lang: 'sv-SE' });

  // Some browsers drop an utterance that directly follows a cancel, so an idle
  // voice must start speaking and listening without one.
  const first = voice.say([{ text: 'Ett.' }]);
  await done();
  await first;
  const listening = voice.listen();
  hears({ heard: ['titta'] });
  await listening;
  voice.hush();

  assert.equal(counts.cancelled, 0);
  assert.deepEqual(calls, ['sv-SE']);
});

test('finishing ends the listening and keeps what was heard', async () => {
  const { ear, calls, hears } = fakeEar();
  const voice = new Voice({ speaker: null, ear, lang: 'sv-SE' });

  voice.finish(); // nothing is listening; must not reach the ear
  assert.deepEqual(calls, []);

  const listening = voice.listen();
  voice.finish();
  assert.deepEqual(calls, ['sv-SE', 'finish']);
  assert.equal(voice.state, 'listening', 'still waiting for the ear to hand over the words');

  hears({ heard: ['ta makrillen'] });
  assert.deepEqual(await listening, { heard: ['ta makrillen'] });
});
