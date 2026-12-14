// The rules of the game. Deterministic, no input or output of its own, and no
// text in any language: all wording comes from the Locale and the adventure.

import type {
  Action, Adventure, Condition, Dir, GameState, Line, MapPack, Rule, Thing, Verb,
} from './types.ts';
import { DIRS, INVENTORY } from './types.ts';
import type { Locale } from '../i18n/locale.ts';
import type { ParseContext } from './parser.ts';
import { pick } from './text.ts';

const VISIT_POINTS = 5;

const OPPOSITE: Record<Dir, Dir> = {
  n: 's', ne: 'sw', e: 'w', se: 'nw', s: 'n', sw: 'ne', w: 'e', nw: 'se',
};

export interface Exit {
  dir: Dir;
  to: string;
}

/** A currently possible action with a label in the player's language. */
export interface ActionOption {
  action: Action;
  label: string;
}

/** The ways out of a place, in compass order. */
export function exitsFrom(map: MapPack, place: string): Exit[] {
  const exits: Exit[] = [];
  for (const link of map.links) {
    if (link.from === place) exits.push({ dir: link.dir, to: link.to });
    else if (link.to === place && !link.oneWay) exits.push({ dir: OPPOSITE[link.dir], to: link.from });
  }
  return exits.sort((a, b) => DIRS.indexOf(a.dir) - DIRS.indexOf(b.dir));
}

/** The most points an adventure can give: every place visited and every one-time reward. */
export function highestScore(map: MapPack, adv: Adventure): number {
  const fromRules = adv.rules
    .filter((rule) => !rule.repeat)
    .flatMap((rule) => rule.then)
    .reduce((sum, effect) => sum + ('score' in effect ? Math.max(effect.score, 0) : 0), 0);
  return (Object.keys(map.places).length - 1) * VISIT_POINTS + fromRules;
}

export class Game {
  readonly map: MapPack;
  readonly adv: Adventure;
  readonly loc: Locale;
  readonly maxScore: number;
  state: GameState;

  constructor(map: MapPack, adv: Adventure, loc: Locale, saved?: GameState) {
    this.map = map;
    this.adv = adv;
    this.loc = loc;
    this.state = saved ?? Game.initialState(adv);
    this.maxScore = highestScore(map, adv);
  }

  static initialState(adv: Adventure): GameState {
    return {
      place: adv.start,
      where: Object.fromEntries(Object.entries(adv.things).map(([id, thing]) => [id, thing.place])),
      touched: [],
      flags: {},
      fired: [],
      visited: [adv.start],
      score: 0,
      moves: 0,
      ended: null,
    };
  }

  // ---------- Reading the world ----------

  get title(): string {
    return pick(this.adv.title, this.loc.lang);
  }

  placeName(id: string): string {
    return pick(this.map.places[id]?.name, this.loc.lang) || id;
  }

  exits(): Exit[] {
    return exitsFrom(this.map, this.state.place);
  }

  /** Ids of things lying in the current place. */
  here(): string[] {
    return Object.keys(this.adv.things).filter((id) => this.state.where[id] === this.state.place);
  }

  /** Ids of things the player carries. */
  held(): string[] {
    return Object.keys(this.adv.things).filter((id) => this.state.where[id] === INVENTORY);
  }

  private inScope(id: string): boolean {
    const at = this.state.where[id];
    return at === INVENTORY || at === this.state.place;
  }

  private noun(id: string) {
    const noun = this.adv.things[id].noun;
    return noun[this.loc.lang] ?? noun.sv ?? noun.en ?? { a: id, the: id, words: [id] };
  }

  private say(text: string): Line[] {
    return [{ text }];
  }

  /** What the parser needs to know about the player's surroundings. */
  parseContext(): ParseContext {
    const exits = this.exits();
    return {
      things: [...this.held(), ...this.here()].map((id) => ({
        id,
        words: this.noun(id).words,
        held: this.state.where[id] === INVENTORY,
      })),
      places: Object.entries(this.map.places).map(([id, place]) => ({
        id,
        names: [this.placeName(id), ...(place.aliases?.[this.loc.lang] ?? [])],
        dir: exits.find((exit) => exit.to === id)?.dir,
        here: id === this.state.place,
      })),
    };
  }

  /** Every action that makes sense right now. Used by the solver and by interpreters. */
  options(): ActionOption[] {
    if (this.state.ended) return [];
    const label = this.loc.m.option;
    const the = (id: string) => this.noun(id).the;
    const things = this.adv.things;
    const held = this.held();
    const here = this.here();
    const scope = [...held, ...here];
    const talks = (id: string) =>
      !!things[id].talk || this.adv.rules.some((r) => r.when.verb === 'talk' && r.when.thing === id);

    const options: ActionOption[] = this.exits().map((exit) => ({
      action: { type: 'go', dir: exit.dir },
      label: label.go(this.loc.dirName[exit.dir], this.placeName(exit.to)),
    }));
    for (const id of here.filter((id) => things[id].portable)) {
      options.push({ action: { type: 'take', thing: id }, label: label.take(the(id)) });
    }
    for (const id of scope) {
      options.push({ action: { type: 'examine', thing: id }, label: label.examine(the(id)) });
      if (talks(id)) options.push({ action: { type: 'talk', thing: id }, label: label.talk(the(id)) });
    }
    for (const id of scope.filter((id) => held.includes(id) || !things[id].portable)) {
      options.push({ action: { type: 'use', thing: id }, label: label.use(the(id)) });
    }
    for (const id of held) {
      for (const target of scope.filter((other) => other !== id)) {
        options.push({
          action: { type: 'use', thing: id, target },
          label: label.useOn(the(id), the(target)),
        });
      }
      options.push({ action: { type: 'drop', thing: id }, label: label.drop(the(id)) });
    }
    return options;
  }

  // ---------- Telling the story ----------

  start(): Line[] {
    return [
      { kind: 'title', text: this.title },
      { text: pick(this.adv.intro, this.loc.lang) },
      ...this.describe(true),
    ];
  }

  /** Shown when a saved game is picked up again. */
  resume(): Line[] {
    return [...this.say(this.loc.m.resumed), ...this.describe(true)];
  }

  /** The current place. The long description is left out on return visits. */
  describe(full: boolean): Line[] {
    const { lang, m, dirName } = this.loc;
    const place = this.state.place;
    const lines: Line[] = [{ kind: 'place', text: this.placeName(place) }];

    const description = pick(this.adv.places[place]?.description, lang);
    if (full && description) lines.push({ text: description });

    for (const id of this.here()) {
      const thing = this.adv.things[id];
      if (thing.scenery) continue;
      const untouched = thing.place === place && !this.state.touched.includes(id);
      lines.push({ text: (untouched && pick(thing.here, lang)) || m.thingHere(this.noun(id).a) });
    }

    lines.push({
      text: m.exits(this.exits().map((e) => ({ dir: dirName[e.dir], name: this.placeName(e.to) }))),
    });
    return lines;
  }

  // ---------- Doing things ----------

  act(action: Action): Line[] {
    const m = this.loc.m;
    const s = this.state;

    switch (action.type) {
      case 'restart':
        this.state = Game.initialState(this.adv);
        return this.start();
      case 'score':
        return this.say(m.score(s.score, this.maxScore));
      case 'help':
        return this.say(m.help);
    }
    if (s.ended) return this.say(m.over);

    switch (action.type) {
      case 'look':
        return this.describe(true);
      case 'inventory':
        return this.say(m.inventory(this.held().map((id) => this.noun(id).a)));
    }

    // Only something that could be tried counts as a move.
    if (action.type === 'go') return this.go(action.dir);

    const thing: Thing | undefined = this.adv.things[action.thing];
    if (!thing || !this.inScope(action.thing)) return this.say(m.notHere);
    s.moves++;
    const id = action.thing;
    const the = this.noun(id).the;
    const carried = s.where[id] === INVENTORY;

    switch (action.type) {
      case 'take': {
        if (carried) return this.say(m.alreadyHave(the));
        const rule = this.findRule('take', id);
        if (rule !== undefined) return this.run(rule);
        if (!thing.portable) return this.say(pick(thing.refuse, this.loc.lang) || m.cantTake(the));
        s.where[id] = INVENTORY;
        if (!s.touched.includes(id)) s.touched.push(id);
        return this.say(m.taken(the));
      }
      case 'drop':
        if (!carried) return this.say(m.notCarrying(the));
        s.where[id] = s.place;
        return this.say(m.dropped(the));
      case 'examine': {
        const rule = this.findRule('examine', id);
        if (rule !== undefined) return this.run(rule);
        const text = pick(thing.examine, this.loc.lang) || pick(thing.here, this.loc.lang);
        return this.say(text || m.nothingSpecial(the));
      }
      case 'talk': {
        const rule = this.findRule('talk', id);
        if (rule !== undefined) return this.run(rule);
        return this.say(pick(thing.talk, this.loc.lang) || m.noAnswer(the));
      }
      case 'use': {
        if (action.target && !this.inScope(action.target)) return this.say(m.notHere);
        if (thing.portable && !carried) return this.say(m.mustTake(the));
        const rule = this.findRule('use', id, action.target);
        return rule !== undefined ? this.run(rule) : this.say(m.nothingHappens);
      }
    }
  }

  private go(dir: Dir): Line[] {
    const s = this.state;
    const exit = this.exits().find((e) => e.dir === dir);
    if (!exit) return this.say(this.loc.m.noExit);
    s.moves++;

    const block = this.adv.blocks?.find(
      (b) => b.from === s.place && b.to === exit.to && !s.flags[b.unless],
    );
    if (block) return this.say(pick(block.message, this.loc.lang));

    s.place = exit.to;
    const first = !s.visited.includes(exit.to);
    if (first) {
      s.visited.push(exit.to);
      s.score += VISIT_POINTS;
    }
    return this.describe(first);
  }

  private holds(condition: Condition): boolean {
    const s = this.state;
    if ('flag' in condition) return !!s.flags[condition.flag] === (condition.is ?? true);
    if ('has' in condition) return s.where[condition.has] === INVENTORY;
    return s.place === condition.at;
  }

  /**
   * The first rule that applies. With no target named, a rule without a target
   * wins; otherwise a rule whose target is within reach, so "använd makrillen"
   * next to the cannon does the obvious thing.
   */
  private findRule(verb: Verb, thing: string, target?: string): number | undefined {
    const live = this.adv.rules
      .map((rule, index) => ({ rule, index }))
      .filter(({ rule, index }) =>
        rule.when.verb === verb &&
        rule.when.thing === thing &&
        (rule.repeat || !this.state.fired.includes(index)) &&
        (rule.if ?? []).every((condition) => this.holds(condition)),
      );
    const match = target
      ? live.find(({ rule }) => rule.when.target === target)
      : live.find(({ rule }) => !rule.when.target) ??
        live.find(({ rule }) => rule.when.target && this.inScope(rule.when.target));
    return match?.index;
  }

  private run(index: number): Line[] {
    const rule: Rule = this.adv.rules[index];
    const s = this.state;
    const lines: Line[] = [];
    if (!rule.repeat) s.fired.push(index);

    for (const effect of rule.then) {
      if ('say' in effect) lines.push({ text: pick(effect.say, this.loc.lang) });
      else if ('set' in effect) s.flags[effect.set] = effect.to ?? true;
      else if ('score' in effect) s.score += effect.score;
      else if ('remove' in effect) s.where[effect.remove] = null;
      else if ('move' in effect) s.where[effect.move] = effect.to;
      else if ('end' in effect) {
        s.ended = effect.end;
        lines.push(
          effect.end === 'won'
            ? { kind: 'won', text: this.loc.m.won(this.title, s.moves, s.score, this.maxScore) }
            : { kind: 'lost', text: this.loc.m.lost },
        );
      }
    }
    return lines;
  }
}
