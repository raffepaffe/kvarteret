// A stroll: any map walked on its own, with nothing to solve. It lets a newly
// built map be tried in the game, by text or voice, before it has a story.

import type { Adventure, MapPack } from './types.ts';
import type { Locale } from '../i18n/locale.ts';
import { pick } from './text.ts';

export function stroll(map: MapPack, loc: Locale): Adventure {
  const said = (text: string) => ({ [loc.lang]: text });
  return {
    // A colon cannot be part of a file name's id, so a stroll never shares a save with an adventure.
    id: `promenad:${map.id}`,
    map: map.id,
    level: 0,
    title: said(loc.stroll.title(pick(map.name, loc.lang))),
    intro: said(loc.stroll.intro),
    start: Object.keys(map.places)[0],
    places: Object.fromEntries(
      Object.entries(map.places).map(([id, place]) => [
        id,
        { description: said(Object.hasOwn(loc.stroll.kinds, place.kind ?? '') ? loc.stroll.kinds[place.kind!] : loc.stroll.other) },
      ]),
    ),
    things: {},
    rules: [],
  };
}
