import type { Lang, Text } from './types.ts';

/** The text in the wanted language, else Swedish, else English. */
export function pick(text: Text | undefined, lang: Lang): string {
  return text?.[lang] ?? text?.sv ?? text?.en ?? '';
}

/**
 * Lower-case, strip accents and punctuation: "Gå till Feskekôrka!" -> "ga till feskekorka".
 * Lets players type without å, ä and ö, and forgives speech-recognition spelling.
 */
export function fold(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** How many letters must be changed, added or removed to turn one word into the other. */
export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}
