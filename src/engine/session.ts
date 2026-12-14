// One player's game: text in, lines out. Text and voice both go through here,
// so the two modes can never behave differently.

import type { Action, Line } from './types.ts';
import type { Game } from './engine.ts';
import type { Interpreter, InterpreterReply, InterpreterRequest } from './interpreter.ts';
import { noInterpreter } from './interpreter.ts';
import { parse } from './parser.ts';

const sameAction = (a: Action, b: Action) =>
  JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

export class Session {
  readonly game: Game;
  private readonly interpreter: Interpreter;
  private readonly timeoutMs: number;

  constructor(game: Game, interpreter: Interpreter = noInterpreter, timeoutMs = 3000) {
    this.game = game;
    this.interpreter = interpreter;
    this.timeoutMs = timeoutMs;
  }

  async input(text: string): Promise<Line[]> {
    const game = this.game;
    const m = game.loc.m;
    const result = parse(text, game.parseContext(), game.loc.vocab);
    if ('action' in result) return game.act(result.action);

    switch (result.error) {
      case 'empty': return [{ text: m.empty }];
      case 'where': return [{ text: m.where }];
      case 'too_far': return [{ text: m.tooFar }];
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
          if (allowed) return game.act(allowed.action);
        } else if (reply && reply.say.trim()) {
          return [{ text: reply.say.trim() }];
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
