// One player's game: text in, lines out. Typed and spoken input both go
// through here, so the two modes can never behave differently.

import type { Action, Line } from './types.ts';
import type { Game } from './engine.ts';
import type { Interpreter, InterpreterReply, InterpreterRequest } from './interpreter.ts';
import { noInterpreter } from './interpreter.ts';
import { parse } from './parser.ts';
import { distance, fold } from './text.ts';
import type { ParseResult } from './parser.ts';

/** How the game answers: on screen only, or on screen and aloud. */
export type Mode = 'text' | 'voice';

const sameAction = (a: Action, b: Action) =>
  JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

/** Actions that change nothing, so they are always safe to carry out. */
const HARMLESS = new Set<Action['type']>(['look', 'inventory', 'score', 'help']);

/**
 * True when two guesses are the same words give or take spacing and a slip of
 * spelling: fewer than a quarter of the letters differ. Short words must match.
 */
function soundsLike(a: string, b: string): boolean {
  const [x, y] = [a, b].map((text) => fold(text).replaceAll(' ', ''));
  return distance(x, y) * 4 < Math.max(x.length, y.length);
}

export class Session {
  readonly game: Game;
  private readonly interpreter: Interpreter;
  private readonly timeoutMs: number;
  private currentMode: Mode = 'text';
  /** Set to false where nothing can read text aloud; voice mode is then refused. */
  canSpeak = true;
  /** What "repeat" says again: the latest answer that was not itself a control. */
  private last: Line[] = [];

  constructor(game: Game, interpreter: Interpreter = noInterpreter, timeoutMs = 3000) {
    this.game = game;
    this.interpreter = interpreter;
    this.timeoutMs = timeoutMs;
  }

  get mode(): Mode {
    return this.currentMode;
  }

  /** Changes mode and returns what to tell the player. Never a move in the game. */
  switchTo(mode: Mode): Line[] {
    const m = this.game.loc.m;
    if (mode === 'voice' && !this.canSpeak) return [{ text: m.voiceUnavailable }];
    this.currentMode = mode;
    return [{ text: mode === 'voice' ? m.voiceOn : m.voiceOff }];
  }

  /** The opening lines: the intro for a new game, a welcome back for a saved one. */
  begin(): Line[] {
    this.last = this.game.state.moves > 0 ? this.game.resume() : this.game.start();
    return this.last;
  }

  /**
   * A speech recogniser offers several guesses at what was said, best first.
   * Its best guess stands, with one exception: if that guess cannot be done
   * here, a later guess that is nearly the same words and can be done is used.
   * A guess that merely happens to be a command is never chosen, and neither
   * is a restart; the game must not do what the player did not say.
   */
  pick(alternatives: string[]): string {
    const [best = '', ...others] = alternatives;
    if (this.doable(best)) return best;
    return others.find((guess) => soundsLike(best, guess) && this.doable(guess)) ?? best;
  }

  /** Whether the text is a control or something that can be done right now. */
  private doable(text: string): boolean {
    const result = parse(text, this.game.parseContext(), this.game.loc.vocab);
    if ('control' in result) return true;
    if (!('action' in result)) return false;
    const { action } = result;
    if (action.type === 'restart') return false;
    return HARMLESS.has(action.type) || this.game.options().some((option) => sameAction(option.action, action));
  }

  async input(text: string): Promise<Line[]> {
    const m = this.game.loc.m;
    const result = parse(text, this.game.parseContext(), this.game.loc.vocab);

    if ('control' in result) {
      switch (result.control) {
        case 'repeat':
          return this.last.length ? this.last : [{ text: m.nothingToRepeat }];
        case 'voice':
          return this.switchTo('voice');
        case 'text':
          return this.switchTo('text');
      }
    }

    if ('action' in result) return this.remember(this.game.act(result.action));
    return this.misunderstood(text, result);
  }

  /** Keeps an answer from the game as the thing "repeat" says again. */
  private remember(lines: Line[]): Line[] {
    this.last = lines;
    return lines;
  }

  /**
   * Answers input the parser could not turn into an action. Only what an
   * interpreter makes of it is remembered: "I did not understand" must not
   * push the last real answer out of reach of "repeat".
   */
  private async misunderstood(
    text: string,
    result: Exclude<ParseResult, { control: unknown } | { action: unknown }>,
  ): Promise<Line[]> {
    const game = this.game;
    const m = game.loc.m;

    switch (result.error) {
      case 'empty': return [{ text: m.empty }];
      case 'where': return [{ text: m.where }];
      case 'too_far': return [{ text: m.tooFar }];
      case 'here': return [{ text: m.alreadyHere }];
      case 'not_here': return [{ text: m.notHere }];
      case 'no_noun': {
        const verb = result.verb;
        const known = verb === 'take' || verb === 'drop' || verb === 'examine' || verb === 'talk' || verb === 'use';
        return [{ text: known ? m.noNoun[verb] : m.unknown }];
      }
      case 'unknown': {
        if (game.state.ended) return [{ text: m.over }];
        const options = game.options();
        const reply = await this.ask({
          text,
          lang: game.loc.lang,
          place: game.placeName(game.state.place),
          options,
        });
        if (reply && 'action' in reply) {
          const allowed = options.find((option) => sameAction(option.action, reply.action));
          if (allowed) return this.remember(game.act(allowed.action));
        } else if (reply && reply.say.trim()) {
          return this.remember([{ text: reply.say.trim() }]);
        }
        return [{ text: m.unknown }];
      }
    }
  }

  /** Asks the interpreter, but never waits long and never lets it break the game. */
  private async ask(request: InterpreterRequest): Promise<InterpreterReply> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), this.timeoutMs);
    });
    try {
      return await Promise.race([this.interpreter.interpret(request), timeout]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
