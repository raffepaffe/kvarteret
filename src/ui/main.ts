// The page: a thin shell around a Session. It prints lines, offers the exits as
// buttons, and keeps the game saved in the browser.

import { Game } from '../engine/engine.ts';
import { Session } from '../engine/session.ts';
import { loadAdventure, loadIndex } from '../engine/content.ts';
import { locale } from '../i18n/index.ts';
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

// ---------- Output ----------

/** Everything the game says goes to every sink. Voice becomes a second sink. */
type Sink = (lines: Line[]) => void;
const sinks: Sink[] = [print];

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

// ---------- The game ----------

async function start(carried: { state?: unknown }): Promise<void> {
  document.documentElement.lang = lang;
  byId('cmd-label').textContent = loc.ui.prompt;
  field.placeholder = loc.ui.prompt;
  send.textContent = loc.ui.send;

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

  const earlier = carried.state ?? loadSave(adventure.id);
  const saved = usable(earlier, map, adventure) ? earlier : undefined;
  const game = new Game(map, adventure, loc, saved);
  const session = new Session(game);
  let busy = false;

  // Keeps the game in place when the page is republished while open on claude.ai.
  (window as any).claude?.hot?.snapshot?.(() => ({ state: game.state }));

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
    chip(ui.help, vocab.verbs.help[0]);
  }

  async function turn(command: string): Promise<void> {
    if (busy) return;
    busy = true;
    send.disabled = true;
    log.append(node('p', 'you', command));
    try {
      const lines = await session.input(command);
      for (const sink of sinks) sink(lines);
      store(adventure.id, game.state);
    } finally {
      busy = false;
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

  for (const sink of sinks) sink(saved && saved.moves > 0 ? game.resume() : game.start());
  refresh();
}

const hot = (window as any).claude?.hot;
if (hot?.ready) hot.ready(start);
else void start(hot?.data ?? {});
