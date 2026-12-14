// Checks that a map and an adventure fit together, and that the adventure can
// be won. Hand-written and generated content go through the same checks.

import type { Action, Adventure, GameState, MapPack } from './types.ts';
import { DIRS, INVENTORY } from './types.ts';
import { fold } from './text.ts';
import { Game, exitsFrom } from './engine.ts';

/** Problems in a map on its own, as readable sentences. Empty means it is consistent. */
export function validateMap(map: MapPack): string[] {
  const errors: string[] = [];
  const ids = Object.keys(map.places);
  const isPlace = (id: string) => Object.hasOwn(map.places, id);
  if (!ids.length) errors.push('the map has no places');

  for (const link of map.links) {
    for (const end of [link.from, link.to]) {
      if (!isPlace(end)) errors.push(`link ${link.from} -> ${link.to} uses unknown place "${end}"`);
    }
    if (link.from === link.to) errors.push(`link ${link.from} -> ${link.to} leads back to itself`);
    if (!DIRS.includes(link.dir)) errors.push(`link ${link.from} -> ${link.to} has unknown direction "${link.dir}"`);
  }

  const usedFor = new Map<string, string>();
  for (const id of ids) {
    const place = map.places[id];
    if (id.startsWith('@')) errors.push(`place id "${id}" may not start with @`);
    // Number-like keys are moved to the front of an object, which would change where the map starts.
    if (/^\d+$/.test(id)) errors.push(`place id "${id}" may not be a number`);
    if (!Object.keys(place.name).length) errors.push(`place "${id}" has no name`);
    const dirs = exitsFrom(map, id).map((exit) => exit.dir);
    const twice = dirs.find((dir, i) => dirs.indexOf(dir) !== i);
    if (twice) errors.push(`place "${id}" has two exits going ${twice}`);

    // The player goes to a place by saying its name, so a name can mean only one place.
    const spoken = [...Object.values(place.name), ...Object.values(place.aliases ?? {}).flat()];
    for (const name of new Set(spoken.map((text) => fold(text ?? '')).filter(Boolean))) {
      const other = usedFor.get(name);
      if (other) errors.push(`the name "${name}" is used for both "${other}" and "${id}"`);
      else usedFor.set(name, id);
    }
  }

  // Wherever the player walks, there must be a way on and a way back.
  const walk = (next: (id: string) => string[]) => {
    const reached = new Set(ids.slice(0, 1));
    for (const id of reached) for (const to of next(id)) reached.add(to);
    return reached;
  };
  const out = walk((id) => exitsFrom(map, id).map((exit) => exit.to));
  const back = walk((id) => ids.filter((from) => exitsFrom(map, from).some((exit) => exit.to === id)));
  for (const id of ids) {
    if (!out.has(id)) errors.push(`place "${id}" cannot be reached from "${ids[0]}"`);
    else if (!back.has(id)) errors.push(`place "${id}" has no way back to "${ids[0]}"`);
  }
  return errors;
}

/** Problems found, as readable sentences. Empty means the content is consistent. */
export function validate(map: MapPack, adv: Adventure): string[] {
  const errors = validateMap(map);
  const isPlace = (id: string) => Object.hasOwn(map.places, id);
  const isThing = (id: string) => Object.hasOwn(adv.things, id);

  if (adv.map !== map.id) errors.push(`adventure is for map "${adv.map}", not "${map.id}"`);

  for (const id of Object.keys(map.places)) {
    if (!adv.places[id]?.description) errors.push(`place "${id}" has no description in the adventure`);
  }
  for (const id of Object.keys(adv.places)) {
    if (!isPlace(id)) errors.push(`adventure describes unknown place "${id}"`);
  }

  // validateMap has made sure every place can be walked to from every other.
  if (!isPlace(adv.start)) errors.push(`start place "${adv.start}" is not on the map`);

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
