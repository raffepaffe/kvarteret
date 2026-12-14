// Turns what the player typed or said into an Action, using only word lists.
// No language model is involved here. Text this parser cannot place is handed
// to an Interpreter by the Session, see interpreter.ts.

import type { Action, Dir } from './types.ts';
import { DIRS } from './types.ts';
import type { ControlKey, VerbKey, Vocab } from '../i18n/locale.ts';
import { fold } from './text.ts';

export interface ParseThing {
  id: string;
  words: string[];
  held: boolean;
}

export interface ParsePlace {
  id: string;
  names: string[];
  /** Set when the place is one step away. */
  dir?: Dir;
  /** Set for the place the player is standing on. */
  here?: boolean;
}

/** What the player can currently see, carry and walk to. */
export interface ParseContext {
  things: ParseThing[];
  places: ParsePlace[];
}

export type ParseError = 'empty' | 'unknown' | 'no_noun' | 'not_here' | 'too_far' | 'here' | 'where';

export type ParseResult =
  | { action: Action }
  | { control: ControlKey }
  | { error: ParseError; verb?: VerbKey };

const longestFirst = (a: string, b: string) => b.length - a.length;

/** Removes one of the phrases from the start of text, or returns null. */
function stripPrefix(text: string, phrases: string[]): string | null {
  for (const phrase of phrases.map(fold).filter(Boolean).sort(longestFirst)) {
    if (text === phrase) return '';
    if (text.startsWith(phrase + ' ')) return text.slice(phrase.length + 1);
  }
  return null;
}

function findDir(text: string, vocab: Vocab): Dir | undefined {
  return DIRS.find((dir) => vocab.dirs[dir].some((word) => fold(word) === text));
}

/** A place whose name is the text, or contains every word of it ("haga" for "Haga Nygata"). */
function findPlace(text: string, places: ParsePlace[]): ParsePlace | undefined {
  const names = (p: ParsePlace) => p.names.map(fold);
  const exact = places.filter((p) => names(p).includes(text));
  if (exact.length === 1) return exact[0];

  const words = text.split(' ');
  const partial = places.filter((p) =>
    names(p).some((name) => words.every((w) => name.split(' ').includes(w))),
  );
  const near = partial.filter((p) => p.dir);
  if (near.length === 1) return near[0];
  return partial.length === 1 ? partial[0] : undefined;
}

/** Things mentioned in the text, in the order they are mentioned. */
function findThings(text: string, things: ParseThing[]): ParseThing[] {
  const padded = ` ${text} `;
  return things
    .map((thing) => {
      const at = thing.words
        .map((word) => padded.indexOf(` ${fold(word)} `))
        .filter((i) => i >= 0);
      return { thing, at: at.length ? Math.min(...at) : -1 };
    })
    .filter((hit) => hit.at >= 0)
    .sort((a, b) => a.at - b.at)
    .map((hit) => hit.thing);
}

/** Going to a named place: a step if it is next door, otherwise why not. */
function goTo(place: ParsePlace): ParseResult {
  if (place.dir) return { action: { type: 'go', dir: place.dir } };
  return { error: place.here ? 'here' : 'too_far' };
}

/**
 * Whether a place may carry this name: saying just the name, standing next to
 * the place, must take the player there. A name that is also a direction, a
 * verb or a control ("Norr", "Titta", "Röst") fails, and so does one with no
 * letters the parser can read.
 */
export function sayable(name: string, vocab: Vocab): boolean {
  if (fold(name).replace(/[^a-z]/g, '').length < 2) return false;
  // Two directions, so a name that happens to mean one of them is still caught.
  return (['n', 's'] as const).every((dir) => {
    const result = parse(name, { things: [], places: [{ id: 'there', names: [name], dir }] }, vocab);
    return 'action' in result && result.action.type === 'go' && result.action.dir === dir;
  });
}

export function parse(input: string, ctx: ParseContext, vocab: Vocab): ParseResult {
  let text = fold(input);
  for (let rest = stripPrefix(text, vocab.leadIns); rest; rest = stripPrefix(text, vocab.leadIns)) {
    text = rest;
  }
  if (!text) return { error: 'empty' };

  // Controls steer the session, not the game: "upprepa", "röstläge", "textläge".
  for (const [control, phrases] of Object.entries(vocab.controls) as [ControlKey, string[]][]) {
    if (phrases.some((phrase) => fold(phrase) === text)) return { control };
  }

  // Movement: "norr", "gå norrut", "gå till Haga", "åt söder".
  const afterGo = stripPrefix(text, vocab.goVerbs);
  const asked = afterGo !== null;
  const afterPrep = stripPrefix(afterGo ?? text, vocab.goPreps);
  const target = afterPrep ?? afterGo ?? text;
  if (asked || afterPrep !== null) {
    const dir = findDir(target, vocab);
    if (dir) return { action: { type: 'go', dir } };
    const place = target ? findPlace(target, ctx.places) : undefined;
    if (place) return goTo(place);
    if (asked) return { error: 'where' };
  }
  const dir = findDir(text, vocab);
  if (dir) return { action: { type: 'go', dir } };

  // Verbs, longest phrase first so "titta på" wins over "titta".
  const table = (Object.entries(vocab.verbs) as [VerbKey, string[]][])
    .flatMap(([key, words]) => words.map((word) => ({ key, word: fold(word) })))
    .filter((entry) => entry.word)
    .sort((a, b) => longestFirst(a.word, b.word));
  const hit = table.find((entry) => text === entry.word || text.startsWith(entry.word + ' '));

  if (hit) {
    const rest = text.slice(hit.word.length).trim();
    const found = findThings(rest, ctx.things);
    const verb = hit.key === 'look' && found.length ? 'examine' : hit.key;

    switch (verb) {
      case 'look':
      case 'inventory':
      case 'score':
      case 'help':
      case 'restart':
        return { action: { type: verb } };
      case 'take':
      case 'drop':
      case 'examine':
      case 'talk':
      case 'use': {
        if (!found.length) return { error: rest ? 'not_here' : 'no_noun', verb };
        if (verb !== 'use') return { action: { type: verb, thing: found[0].id } };
        // "ge makrillen till kanonen" and "mata kanonen med makrill" mean the same:
        // the thing being used is the one the player carries.
        const thing = found.find((t) => t.held) ?? found[0];
        const other = found.find((t) => t.id !== thing.id);
        return { action: { type: 'use', thing: thing.id, ...(other && { target: other.id }) } };
      }
    }
  }

  // A bare name: a place means go there, a thing means look at it.
  const place = findPlace(text, ctx.places);
  if (place) return goTo(place);
  const [thing] = findThings(text, ctx.things);
  if (thing) return { action: { type: 'examine', thing: thing.id } };

  return { error: 'unknown' };
}
