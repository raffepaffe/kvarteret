// The one place where a language model can be plugged in.
//
// The game never depends on a model. When the word-list parser cannot place
// what the player said, the Session asks an Interpreter, which may:
//   - choose one of the actions that are possible right now,
//   - answer with a short line of its own (a joke, a nudge), or
//   - return null, and the player gets the standard "I don't understand".
// It cannot invent actions or change the game state: the Session only accepts
// an action that is in the list it handed over, and gives up after a timeout.
//
// An Interpreter can be backed by a model on the device, a model behind a
// server, or nothing at all. See README.md for the options.

import type { Action, Lang } from './types.ts';
import type { ActionOption } from './engine.ts';

export interface InterpreterRequest {
  /** What the player typed or said, unchanged. */
  text: string;
  lang: Lang;
  /** Name of the place the player is in. */
  place: string;
  /** Everything that is possible right now, each with a readable label. */
  options: ActionOption[];
}

export type InterpreterReply = { action: Action } | { say: string } | null;

export interface Interpreter {
  interpret(request: InterpreterRequest): Promise<InterpreterReply>;
}

/** The default: no model. */
export const noInterpreter: Interpreter = {
  interpret: async () => null,
};

/** Tries each interpreter in turn, for example on-device first and a server second. */
export function chain(...interpreters: Interpreter[]): Interpreter {
  return {
    async interpret(request) {
      for (const interpreter of interpreters) {
        try {
          const reply = await interpreter.interpret(request);
          if (reply) return reply;
        } catch {
          // An interpreter that fails is skipped; the game goes on without it.
        }
      }
      return null;
    },
  };
}
