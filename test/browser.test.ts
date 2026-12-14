import { test } from 'node:test';
import assert from 'node:assert/strict';

import { recognitionEar, synthSpeaker } from '../src/voice/browser.ts';

// ---------- Stand-ins for the browser's speech objects ----------

class FakeUtterance {
  text: string;
  lang = '';
  voice: unknown = null;
  volume = 1;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

function fakeSynth(voices: { name: string; lang: string; localService: boolean }[] = []) {
  return {
    queue: [] as FakeUtterance[],
    cancelled: 0,
    getVoices: () => voices,
    speak(utterance: FakeUtterance) {
      this.queue.push(utterance);
    },
    cancel() {
      this.cancelled++;
    },
  };
}

class FakeRecognition {
  static last: FakeRecognition;
  static refuseToStart = false;
  lang = '';
  interimResults = false;
  maxAlternatives = 1;
  continuous = true;
  onresult: ((event: unknown) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  started = false;
  aborted = false;

  constructor() {
    FakeRecognition.last = this;
  }
  start() {
    if (FakeRecognition.refuseToStart) throw new Error('InvalidStateError');
    this.started = true;
  }
  stopped = false;
  abort() {
    this.aborted = true;
    this.onerror?.({ error: 'aborted' });
    this.onend?.();
  }
  /** Like a real recogniser, this only asks for an end; the test decides what follows. */
  stop() {
    this.stopped = true;
  }
  /** The recogniser reports its guesses for the utterance so far. */
  hears(guesses: string[], isFinal: boolean) {
    const result = Object.assign(guesses.map((transcript) => ({ transcript })), { isFinal });
    this.onresult?.({ results: [result] });
  }
  fails(error: string) {
    this.onerror?.({ error });
    this.onend?.();
  }
  ends() {
    this.onend?.();
  }
}

// ---------- Speaker ----------

test('there is no speaker or ear in a browser without speech support', () => {
  assert.equal(synthSpeaker(undefined, undefined), null);
  assert.equal(recognitionEar(undefined), null);
});

test('the speaker says the text in the right language with the best voice', async () => {
  const alva = { name: 'Alva', lang: 'sv-SE', localService: true };
  const synth = fakeSynth([{ name: 'Samantha', lang: 'en-US', localService: true }, alva]);
  const speaker = synthSpeaker(synth, FakeUtterance)!;

  const speaking = speaker.speak('Hej Göteborg.', 'sv-SE');
  const [utterance] = synth.queue;
  assert.equal(utterance.text, 'Hej Göteborg.');
  assert.equal(utterance.lang, 'sv-SE');
  assert.equal(utterance.voice, alva);

  utterance.onend?.();
  await speaking;
});

test('with no voice for the language, the browser is left to choose by language tag', () => {
  const synth = fakeSynth([{ name: 'Samantha', lang: 'en-US', localService: true }]);
  void synthSpeaker(synth, FakeUtterance)!.speak('Hej.', 'sv-SE');
  assert.equal(synth.queue[0].voice, null);
  assert.equal(synth.queue[0].lang, 'sv-SE');
});

test('an utterance also ends when it fails or is cancelled', async () => {
  const synth = fakeSynth();
  const speaker = synthSpeaker(synth, FakeUtterance)!;

  const failing = speaker.speak('Ett.', 'sv-SE');
  synth.queue[0].onerror?.();
  await failing;

  const cancelled = speaker.speak('Två.', 'sv-SE');
  speaker.cancel();
  await cancelled;
  assert.equal(synth.cancelled, 1);
});

test('the speaker stops waiting for an utterance that never reports its end', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const synth = fakeSynth();
  const speaking = synthSpeaker(synth, FakeUtterance)!.speak('Ett ganska kort stycke.', 'sv-SE');

  let ended = false;
  void speaking.then(() => { ended = true; });
  t.mock.timers.tick(1000);
  await Promise.resolve();
  assert.equal(ended, false, 'a short wait is not enough');

  t.mock.timers.tick(60_000);
  await speaking;
});

test('priming says something silent, so a later answer is allowed to be spoken', () => {
  const synth = fakeSynth();
  synthSpeaker(synth, FakeUtterance)!.prime?.();
  assert.equal(synth.queue.length, 1);
  assert.equal(synth.queue[0].volume, 0);
});

// ---------- Ear ----------

test('the ear is set up for one short utterance with several guesses', (t) => {
  const ear = recognitionEar(FakeRecognition)!;
  void ear.listen('sv-SE', () => {});
  t.after(() => ear.stop());
  const recognition = FakeRecognition.last;
  assert.equal(recognition.started, true);
  assert.equal(recognition.lang, 'sv-SE');
  assert.equal(recognition.continuous, false);
  assert.equal(recognition.interimResults, true);
  assert.ok(recognition.maxAlternatives > 1);
});

test('the final guesses are returned best first, and earlier ones are passed on as partial', async () => {
  const partials: string[] = [];
  const listening = recognitionEar(FakeRecognition)!.listen('sv-SE', (text) => partials.push(text));
  const recognition = FakeRecognition.last;

  recognition.hears(['gå'], false);
  recognition.hears(['gå till'], false);
  recognition.hears(['gå till Haga', 'gå till haka'], true);

  assert.deepEqual(await listening, { heard: ['gå till Haga', 'gå till haka'] }, 'without waiting for the end');
  assert.deepEqual(partials, ['gå', 'gå till']);

  // A recogniser that is slow to let go must not write into the next turn.
  recognition.hears(['något helt annat'], false);
  assert.deepEqual(partials, ['gå', 'gå till']);
});

test('if the recogniser ends without a final result, its last guesses are used', async () => {
  const listening = recognitionEar(FakeRecognition)!.listen('sv-SE', () => {});
  FakeRecognition.last.hears(['nordost'], false);
  FakeRecognition.last.ends();
  assert.deepEqual(await listening, { heard: ['nordost'] });
});

test('silence and recogniser errors come back as problems', async () => {
  const ear = recognitionEar(FakeRecognition)!;

  const silence = ear.listen('sv-SE', () => {});
  FakeRecognition.last.ends();
  assert.deepEqual(await silence, { heard: [] });

  const noSpeech = ear.listen('sv-SE', () => {});
  FakeRecognition.last.fails('no-speech');
  assert.deepEqual(await noSpeech, { problem: 'nothing' });

  const denied = ear.listen('sv-SE', () => {});
  FakeRecognition.last.fails('not-allowed');
  assert.deepEqual(await denied, { problem: 'denied' });

  const offline = ear.listen('sv-SE', () => {});
  FakeRecognition.last.fails('network');
  assert.deepEqual(await offline, { problem: 'failed' });
});

test('an error after the words were already heard does not throw them away', async () => {
  const listening = recognitionEar(FakeRecognition)!.listen('sv-SE', () => {});
  FakeRecognition.last.hears(['titta'], true);
  FakeRecognition.last.fails('no-speech');
  assert.deepEqual(await listening, { heard: ['titta'] });
});

test('a recogniser that goes quiet without ending is not waited for forever', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ear = recognitionEar(FakeRecognition)!;

  const silent = ear.listen('sv-SE', () => {});
  const first = FakeRecognition.last;
  t.mock.timers.tick(60_000);
  assert.deepEqual(await silent, { heard: [] });
  assert.equal(first.aborted, true, 'and the microphone is let go');

  const halfHeard = ear.listen('sv-SE', () => {});
  FakeRecognition.last.hears(['ta makrillen'], false);
  t.mock.timers.tick(1000);
  FakeRecognition.last.hears(['ta makrillen nu'], false);
  t.mock.timers.tick(10_000);
  assert.deepEqual(await halfHeard, { heard: ['ta makrillen nu'] }, 'words that never became final still count');
});

test('finishing asks the recogniser to stop and returns what it heard', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ear = recognitionEar(FakeRecognition)!;
  ear.finish(); // nothing is listening; must not throw

  const polite = ear.listen('sv-SE', () => {});
  FakeRecognition.last.hears(['ta mak'], false);
  ear.finish();
  assert.equal(FakeRecognition.last.stopped, true);
  FakeRecognition.last.hears(['ta makrillen'], true);
  assert.deepEqual(await polite, { heard: ['ta makrillen'] });

  const stuck = ear.listen('sv-SE', () => {});
  FakeRecognition.last.hears(['titta'], false);
  ear.finish();
  t.mock.timers.tick(1500);
  FakeRecognition.last.hears(['titta på'], false); // more words must not buy more time
  t.mock.timers.tick(1500);
  assert.deepEqual(await stuck, { heard: ['titta på'] }, 'even if the recogniser never ends');
});

test('stopping calls the listening off, even if some words had been heard', async () => {
  const ear = recognitionEar(FakeRecognition)!;
  const listening = ear.listen('sv-SE', () => {});
  FakeRecognition.last.hears(['ta mak'], false);
  ear.stop();
  assert.equal(FakeRecognition.last.aborted, true);
  assert.deepEqual(await listening, { problem: 'stopped' });

  ear.stop(); // nothing is listening now; must not throw
});

test('a recogniser that refuses to start is a failure, not a crash', async () => {
  FakeRecognition.refuseToStart = true;
  try {
    assert.deepEqual(await recognitionEar(FakeRecognition)!.listen('sv-SE', () => {}), { problem: 'failed' });
  } finally {
    FakeRecognition.refuseToStart = false;
  }
});
