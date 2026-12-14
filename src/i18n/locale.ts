import type { Dir, Lang } from '../engine/types.ts';

export type VerbKey =
  | 'look' | 'inventory' | 'score' | 'help' | 'restart'
  | 'take' | 'drop' | 'examine' | 'talk' | 'use';

/** Words that steer the session itself and never touch the game. */
export type ControlKey = 'repeat' | 'voice' | 'text';

/** The words the parser listens for. Accents are optional when typed. */
export interface Vocab {
  dirs: Record<Dir, string[]>;
  /** Verbs of movement: "gå norr". */
  goVerbs: string[];
  /** Words that may follow a movement verb: "gå till Haga". */
  goPreps: string[];
  /** Polite or filler openings that are ignored: "jag vill ta makrillen". */
  leadIns: string[];
  verbs: Record<VerbKey, string[]>;
  /** Matched only when they are the whole input. */
  controls: Record<ControlKey, string[]>;
}

/** Everything the engine says that is not adventure content. */
export interface Messages {
  unknown: string;
  empty: string;
  noExit: string;
  tooFar: string;
  alreadyHere: string;
  where: string;
  noNoun: Record<'take' | 'drop' | 'examine' | 'talk' | 'use', string>;
  notHere: string;
  taken(the: string): string;
  alreadyHave(the: string): string;
  cantTake(the: string): string;
  dropped(the: string): string;
  notCarrying(the: string): string;
  mustTake(the: string): string;
  nothingSpecial(the: string): string;
  noAnswer(the: string): string;
  nothingHappens: string;
  inventory(items: string[]): string;
  thingHere(a: string): string;
  exits(list: { dir: string; name: string }[]): string;
  score(score: number, max: number): string;
  help: string;
  won(title: string, moves: number, score: number, max: number): string;
  lost: string;
  over: string;
  resumed: string;
  voiceOn: string;
  voiceOff: string;
  voiceUnavailable: string;
  nothingToRepeat: string;
  /** Labels for the list of currently possible actions. */
  option: {
    go(dir: string, name: string): string;
    take(the: string): string;
    drop(the: string): string;
    examine(the: string): string;
    talk(the: string): string;
    use(the: string): string;
    useOn(the: string, target: string): string;
  };
}

export interface UiStrings {
  prompt: string;
  send: string;
  look: string;
  inventory: string;
  help: string;
  restart: string;
  level(n: number): string;
  points(score: number, max: number): string;
  loadFailed: string;
  /** The switch for reading answers aloud. */
  voice: string;
  mic: string;
  micStop: string;
  listening: string;
  repeat: string;
  /** Said after "voice mode" when there is a microphone button to press. */
  micHint: string;
  /** Said after "voice mode" when this browser can speak but not listen. */
  noMicHint: string;
  /** Shown on returning in voice mode, when a browser needs a tap before it may speak. */
  tapToHear: string;
  /** What to say when listening did not give any words. */
  hearing: Record<'nothing' | 'denied' | 'unavailable' | 'failed', string>;
}

/** Wording for walking a map that has no story yet. */
export interface StrollStrings {
  title(area: string): string;
  intro: string;
  /** One short description per kind of place, read aloud on arrival. */
  kinds: Record<string, string>;
  /** For a kind without a description of its own. */
  other: string;
}

export interface Locale {
  lang: Lang;
  /** The language tag for speech, such as "sv-SE". */
  speech: string;
  dirName: Record<Dir, string>;
  vocab: Vocab;
  m: Messages;
  ui: UiStrings;
  stroll: StrollStrings;
}
