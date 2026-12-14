// Checks that a map and an adventure fit together, and that the adventure can
// be won. Hand-written and generated content go through the same checks.

import type { Action, Adventure, GameState, MapPack } from './types.ts';
import { INVENTORY } from './types.ts';
import { Game, exitsFrom } from './engine.ts';

/** Problems found, as readable sentences. Empty means the content is consistent. */
export function validate(map: MapPack, adv: Adventure): string[] {
  const errors: string[] = [];
  const isPlace = (id: string) => Object.hasOwn(map.places, id);
  const isThing = (id: string) => Object.hasOwn(adv.things, id);

  if (adv.map !== map.id) errors.push(`adventure is for map "${adv.map}", not "${map.id}"`);

  for (const id of Object.keys(map.places)) {
    if (id.startsWith('@')) errors.push(`place id "${id}" may not start with @`);
    if (!Object.keys(map.places[id].name).length) errors.push(`place "${id}" has no name`);
    if (!adv.places[id]?.description) errors.push(`place "${id}" has no description in the adventure`);
    const dirs = exitsFrom(map, id).map((exit) => exit.dir);
    const twice = dirs.find((dir, i) => dirs.indexOf(dir) !== i);
    if (twice) errors.push(`place "${id}" has two exits going ${twice}`);
  }
  for (const link of map.links) {
    for (const end of [link.from, link.to]) {
      if (!isPlace(end)) errors.push(`link ${link.from} -> ${link.to} uses unknown place "${end}"`);
    }
  }
  for (const id of Object.keys(adv.places)) {
    if (!isPlace(id)) errors.push(`adventure describes unknown place "${id}"`);
  }

  if (!isPlace(adv.start)) errors.push(`start place "${adv.start}" is not on the map`);
  else {
    const reached = new Set([adv.start]);
    for (const id of reached) for (const exit of exitsFrom(map, id)) reached.add(exit.to);
    for (const id of Object.keys(map.places)) {
      if (!reached.has(id)) errors.push(`place "${id}" cannot be reached from the start`);
    }
  }

  for (const [id, thing] of Object.entries(adv.things)) {
    const nouns = Object.values(thing.noun);
    if (!nouns.length) errors.push(`thing "${id}" has no noun`);
    for (const noun of nouns) {
      if (!noun.a || !noun.the || !noun.words?.length) errors.push(`thing "${id}" has an incomplete noun`);
    }
    if (thing.place !== null && thing.place !== INVENTORY && !isPlace(thing.place)) {
      errors.push(`thing "${id}" starts in unknown place "${thing.place}"`);
    }
  }

  adv.rules.forEach((rule, i) => {
    const at = `rule ${i + 1}`;
    for (const id of [rule.when.thing, rule.when.target]) {
      if (id !== undefined && !isThing(id)) errors.push(`${at} is about unknown thing "${id}"`);
    }
    for (const condition of rule.if ?? []) {
      if ('has' in condition && !isThing(condition.has)) errors.push(`${at} checks unknown thing "${condition.has}"`);
      if ('at' in condition && !isPlace(condition.at)) errors.push(`${at} checks unknown place "${condition.at}"`);
    }
    for (const effect of rule.then) {
      if ('remove' in effect && !isThing(effect.remove)) errors.push(`${at} removes unknown thing "${effect.remove}"`);
      if ('move' in effect) {
        if (!isThing(effect.move)) errors.push(`${at} moves unknown thing "${effect.move}"`);
        if (effect.to !== INVENTORY && !isPlace(effect.to)) errors.push(`${at} moves to unknown place "${effect.to}"`);
      }
    }
  });

  for (const block of adv.blocks ?? []) {
    const linked = isPlace(block.from) && exitsFrom(map, block.from).some((exit) => exit.to === block.to);
    if (!linked) errors.push(`block ${block.from} -> ${block.to} is not a link on the map`);
  }

  return errors;
}

/**
 * The shortest way to win from the game's current state, or null if there is
 * none within the search limit. Tries every possible action, breadth first.
 */
export function solve(game: Game, limit = 20000): Action[] | null {
  const key = (s: GameState) =>
    JSON.stringify([s.place, s.where, Object.entries(s.flags).sort(), [...s.fired].sort(), s.ended]);
  const at = (state: GameState) => new Game(game.map, game.adv, game.loc, state);

  const first = structuredClone(game.state);
  if (first.ended) return first.ended === 'won' ? [] : null;
  const seen = new Set([key(first)]);
  let frontier = [{ state: first, path: [] as Action[] }];

  while (frontier.length && seen.size < limit) {
    const next: typeof frontier = [];
    for (const node of frontier) {
      for (const { action } of at(node.state).options()) {
        const child = at(structuredClone(node.state));
        child.act(action);
        const path = [...node.path, action];
        if (child.state.ended === 'won') return path;
        const k = key(child.state);
        if (child.state.ended || seen.has(k)) continue;
        seen.add(k);
        next.push({ state: child.state, path });
      }
    }
    frontier = next;
  }
  return null;
}
