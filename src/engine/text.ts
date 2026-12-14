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
