/** Chapter names for the UI: the level catalogue's WORLDS first, the dictionary as a fallback. */
import { WORLDS } from '../levels';
import { strings, type Lang } from './i18n';

export function chapterName(world: number, lang: Lang): string {
  const w = WORLDS.find((x) => x.id === world);
  return w ? w.name[lang] : `${strings(lang).chapterWord} ${world}`;
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];

/** "I", "II"... for chapters 1+; the introduction has no numeral. */
export function chapterNumeral(world: number): string {
  return ROMAN[world] ?? String(world);
}
