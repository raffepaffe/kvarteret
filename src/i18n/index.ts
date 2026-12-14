import type { Lang } from '../engine/types.ts';
import type { Locale } from './locale.ts';
import { sv } from './sv.ts';

/** Add a language by writing en.ts next to sv.ts and listing it here. */
export const locales: Partial<Record<Lang, Locale>> = { sv };

export function locale(lang: Lang): Locale {
  return locales[lang] ?? sv;
}
