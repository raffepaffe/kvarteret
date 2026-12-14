// Shared data shapes. Maps and adventures are plain JSON files in /content that
// match MapPack and Adventure below. Nothing here is language specific.

export type Lang = 'sv' | 'en';

/** A string in one or more languages. Missing languages fall back, see pick(). */
export type Text = Partial<Record<Lang, string>>;

export const DIRS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;
export type Dir = (typeof DIRS)[number];

/** Where a thing is when the player carries it. Never a valid place id. */
export const INVENTORY = '@inv';

// ---------- Map pack: real places and how they connect ----------

export interface MapPlace {
  name: Text;
  /** Other names people say, including likely speech-recognition spellings. */
  aliases?: Partial<Record<Lang, string[]>>;
  kind?: string;
  lat?: number;
  lon?: number;
}

/** A walkable connection. Two-way unless oneWay; the way back uses the opposite direction. */
export interface MapLink {
  from: string;
  to: string;
  dir: Dir;
  oneWay?: boolean;
}

export interface MapPack {
  id: string;
  name: Text;
  attribution?: string;
  places: Record<string, MapPlace>;
  links: MapLink[];
}

// ---------- Adventure: the story laid on top of a map pack ----------

/** How a thing is named: "en makrill", "makrillen", and the words a player may use for it. */
export interface Noun {
  a: string;
  the: string;
  words: string[];
}

export interface Thing {
  noun: Partial<Record<Lang, Noun>>;
  /** Starting location: a place id, INVENTORY, or null for nowhere yet. */
  place: string | null;
  portable?: boolean;
  /** Already mentioned in the place description, so it gets no line of its own. */
  scenery?: boolean;
  /** Line shown in the place while the thing is untouched. */
  here?: Text;
  examine?: Text;
  /** What it says when spoken to. */
  talk?: Text;
  /** Reply when the player tries to take something that is not portable. */
  refuse?: Text;
}

export type Verb = 'use' | 'talk' | 'take' | 'examine';

export type Condition =
  | { flag: string; is?: boolean }
  | { has: string }
  | { at: string };

export type Effect =
  | { say: Text }
  | { set: string; to?: boolean }
  | { score: number }
  | { remove: string }
  | { move: string; to: string }
  | { end: 'won' | 'lost' };

/** "When the player does this, and these conditions hold, do that." Fires once unless repeat. */
export interface Rule {
  when: { verb: Verb; thing: string; target?: string };
  if?: Condition[];
  then: Effect[];
  repeat?: boolean;
}

/** Closes the way from one place to a neighbour until a flag is set. */
export interface Block {
  from: string;
  to: string;
  unless: string;
  message: Text;
}

export interface Adventure {
  id: string;
  /** Id of the map pack this adventure is played on. */
  map: string;
  level: number;
  title: Text;
  intro: Text;
  start: string;
  places: Record<string, { description: Text }>;
  things: Record<string, Thing>;
  rules: Rule[];
  blocks?: Block[];
}

// ---------- Play ----------

/** What the player can do, independent of language and of how it was entered. */
export type Action =
  | { type: 'go'; dir: Dir }
  | { type: 'look' }
  | { type: 'inventory' }
  | { type: 'score' }
  | { type: 'help' }
  | { type: 'restart' }
  | { type: 'take'; thing: string }
  | { type: 'drop'; thing: string }
  | { type: 'examine'; thing: string }
  | { type: 'talk'; thing: string }
  | { type: 'use'; thing: string; target?: string };

/** Everything that changes during play. Plain JSON, so it can be saved as is. */
export interface GameState {
  place: string;
  /** Thing id to place id, INVENTORY or null. */
  where: Record<string, string | null>;
  /** Things the player has picked up at least once. */
  touched: string[];
  flags: Record<string, boolean>;
  /** Indexes of one-time rules that have fired. */
  fired: number[];
  visited: string[];
  score: number;
  moves: number;
  ended: 'won' | 'lost' | null;
}

/** One piece of output. Every line is both printable and speakable. */
export interface Line {
  text: string;
  kind?: 'title' | 'place' | 'won' | 'lost';
}
