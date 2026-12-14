// The page: a thin shell around a Session. It prints lines and reads them aloud
// in voice mode, offers the exits as buttons, takes typed or spoken commands,
// and keeps the game saved in the browser.

import { Game } from '../engine/engine.ts';
import { Session } from '../engine/session.ts';
import { loadAdventure, loadIndex } from '../engine/content.ts';
import { locale } from '../i18n/index.ts';
import { Voice } from '../voice/voice.ts';
import type { VoiceState } from '../voice/voice.ts';
import { browserSpeech } from '../voice/browser.ts';
import type { Adventure, Dir, GameState, Lang, Line, MapPack } from '../engine/types.ts';

const ARROW: Record<Dir, string> = {
  n: '↑', ne: '↗', e: '→', se: '↘', s: '↓', sw: '↙', w: '←', nw: '↖',
};

const lang: Lang = 'sv';
const loc = locale(lang);

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const log = byId('log');
const chips = byId('chips');
const meta = byId('meta');
const form = byId<HTMLFormElement>('form');
const field = byId<HTMLInputElement>('cmd');
const send = byId<HTMLButtonElement>('send');
const voiceSwitch = byId<HTMLButtonElement>('voice');
const mic = byId<HTMLButtonElement>('mic');

// ---------- Output ----------

function node(tag: string, className: string, text: string): HTMLElement {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.textContent = text;
  return element;
}

function print(lines: Line[]): void {
  for (const line of lines) {
    if (line.kind === 'title') log.append(node('h2', 'chapter', line.text));
    else if (line.kind === 'place') {
      const heading = node('h3', 'place', '');
      heading.append(node('span', 'sign', line.text));
      log.append(heading);
    } else log.append(node('p', line.kind ? 'end' : '', line.text));
  }
  log.scrollTop = log.scrollHeight;
}

// ---------- Saving ----------

const saveKey = (adventureId: string) => `kvarteret:save:${adventureId}`;

/** A saved state is only used if it still fits the adventure as it is now. */
function usable(state: any, map: MapPack, adventure: Adventure): state is GameState {
  return (
    !!state &&
    typeof state.place === 'string' &&
    Object.hasOwn(map.places, state.place) &&
    !!state.where &&
    Object.keys(adventure.things).every((id) => id in state.where) &&
    [state.touched, state.fired, state.visited].every(Array.isArray) &&
    !!state.flags &&
    typeof state.score === 'number' &&
    typeof state.moves === 'number'
  );
}

function loadSave(adventureId: string): unknown {
  try {
    const saved = JSON.parse(localStorage.getItem(saveKey(adventureId)) ?? 'null');
    return saved?.v === 1 ? saved.state : undefined;
  } catch {
    return undefined; // Storage can be unavailable; the game then starts fresh.
  }
}

function store(adventureId: string, state: GameState): void {
  try {
    localStorage.setItem(saveKey(adventureId), JSON.stringify({ v: 1, state }));
  } catch {
    // Playing without saving is fine.
  }
}

/** The mode is remembered apart from the game, so it carries over to the next adventure. */
const MODE_KEY = 'kvarteret:mode';

function recall(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembering is fine.
  }
}

// ---------- The game ----------

async function start(): Promise<void> {
  document.documentElement.lang = lang;
  byId('cmd-label').textContent = loc.ui.prompt;
  field.placeholder = loc.ui.prompt;
  send.textContent = loc.ui.send;
  voiceSwitch.textContent = loc.ui.voice;
  mic.setAttribute('aria-label', loc.ui.mic);

  let map: MapPack;
  let adventure: Adventure;
  try {
    const read = async (path: string) => {
      const response = await fetch(new URL(`content/${path}`, document.baseURI));
      if (!response.ok) throw new Error(`${path}: ${response.status}`);
      return response.json();
    };
    const index = await loadIndex(read);
    ({ map, adventure } = await loadAdventure(read, index.adventures[0]));
  } catch (error) {
    console.error(error);
    print([{ text: loc.ui.loadFailed }]);
    return;
  }

  const earlier = loadSave(adventure.id);
  const saved = usable(earlier, map, adventure) ? earlier : undefined;
  const game = new Game(map, adventure, loc, saved);
  const session = new Session(game);
  /** Commands are answered one at a time, in the order they came. Nothing is dropped. */
  let queue: Promise<void> = Promise.resolve();

  // ---------- Voice ----------

  const { speaker, ear } = browserSpeech(window);
  const voice = new Voice({
    speaker,
    ear,
    lang: loc.speech,
    onState: showVoiceState,
    onPartial: (text) => { field.value = text; },
  });
  session.canSpeak = voice.canSpeak;
  voiceSwitch.hidden = !voice.canSpeak;
  mic.hidden = !voice.canListen;

  function showVoiceState(state: VoiceState): void {
    const listening = state === 'listening';
    document.body.dataset.voice = state; // The style sheet lights the microphone from this.
    mic.setAttribute('aria-label', listening ? loc.ui.micStop : loc.ui.mic);
    field.placeholder = listening ? loc.ui.listening : loc.ui.prompt;
  }

  function showMode(): void {
    const aloud = session.mode === 'voice';
    voiceSwitch.setAttribute('aria-pressed', String(aloud));
    document.body.dataset.mode = session.mode;
    // A screen reader would otherwise announce every answer on top of the spoken one.
    log.setAttribute('aria-live', aloud ? 'off' : 'polite');
    remember(MODE_KEY, session.mode);
  }

  /** Shows the lines, and in voice mode reads them aloud. */
  function emit(lines: Line[]): void {
    print(lines);
    if (session.mode === 'voice') void voice.say(lines);
  }

  // Browsers only speak after the player has tapped or pressed something. The
  // first such event unlocks the speaker. If the game was reopened in voice
  // mode, the first tap also reads the opening lines that could not be spoken.
  let unlocked = false;
  let unread: Line[] = [];
  let tapHint: HTMLElement | null = null;

  function forgetUnread(): void {
    unread = [];
    tapHint?.remove();
    tapHint = null;
  }

  function unlock(event: Event): void {
    const opening = unread;
    if (event.type === 'click' && opening.length) {
      forgetUnread();
      unlocked = true;
      if (session.mode === 'voice') return void voice.say(opening);
    }
    if (unlocked) return;
    unlocked = true;
    speaker?.prime();
  }
  document.addEventListener('click', unlock, { capture: true });
  document.addEventListener('keydown', unlock, { capture: true });

  /** One spoken command. The microphone works in both modes; the mode decides only the answer. */
  async function hear(): Promise<void> {
    const typed = field.value;
    const result = await voice.listen();
    field.value = typed; // Words shown while listening give way to what was being typed.
    if ('heard' in result) return turn(session.pick(result.heard));
    if (result.problem !== 'stopped') emit([{ text: loc.ui.hearing[result.problem] }]);
  }

  mic.addEventListener('click', () => {
    // A second tap means "I am done talking": what was heard so far is used.
    if (voice.state === 'listening') voice.finish();
    else void hear();
  });

  voiceSwitch.addEventListener('click', () => {
    const { controls } = loc.vocab;
    void turn(session.mode === 'voice' ? controls.text[0] : controls.voice[0]);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') voice.hush();
  });
  window.addEventListener('pagehide', () => voice.hush());

  function chip(label: string, command: string, hint = '', exit = false): void {
    const button = node('button', exit ? 'chip exit' : 'chip', label) as HTMLButtonElement;
    button.type = 'button';
    if (hint) button.setAttribute('aria-label', hint);
    button.addEventListener('click', () => void turn(command));
    chips.append(button);
  }

  function refresh(): void {
    const { state } = game;
    const { ui, vocab, dirName, m } = loc;
    meta.replaceChildren(
      node('span', '', game.title),
      node('span', '', ui.level(adventure.level)),
      node('span', 'points', ui.points(state.score, game.maxScore)),
    );

    chips.replaceChildren();
    if (state.ended) chip(ui.restart, vocab.verbs.restart[0]);
    else {
      for (const exit of game.exits()) {
        const name = game.placeName(exit.to);
        chip(`${ARROW[exit.dir]} ${name}`, dirName[exit.dir], m.option.go(dirName[exit.dir], name), true);
      }
      chip(ui.look, vocab.verbs.look[0]);
      chip(ui.inventory, vocab.verbs.inventory[0]);
    }
    if (session.mode === 'voice') chip(ui.repeat, vocab.controls.repeat[0]);
    chip(ui.help, vocab.verbs.help[0]);
  }

  function turn(command: string): Promise<void> {
    queue = queue.then(() => answer(command)).catch((error) => console.error(error));
    return queue;
  }

  async function answer(command: string): Promise<void> {
    send.disabled = true;
    forgetUnread();
    log.append(node('p', 'you', command));
    try {
      const before = session.mode;
      const lines = await session.input(command);
      const switched = session.mode !== before;
      if (switched) showMode();
      if (session.mode === 'text') voice.hush();
      emit(switched && session.mode === 'voice'
        ? [...lines, { text: voice.canListen ? loc.ui.micHint : loc.ui.noMicHint }]
        : lines);
      store(adventure.id, game.state);
    } finally {
      send.disabled = false;
      refresh();
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const command = field.value.trim();
    field.value = '';
    if (command) void turn(command);
  });

  if (recall(MODE_KEY) === 'voice') session.switchTo('voice');
  showMode();
  showVoiceState(voice.state);

  const opening = session.begin();
  print(opening);
  if (session.mode === 'voice') {
    unread = opening;
    tapHint = node('p', 'hint', loc.ui.tapToHear);
    log.append(tapHint);
  }
  refresh();
}

void start();
