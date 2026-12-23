/** Whole-word checks, to drop meta that a row's title already says: "Kylee" does not mention "Kyle". */
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const WORD_CHAR = "[\\p{L}\\p{N}]";

export function titleStartsWith(title: string, name: string | null | undefined): boolean {
  const needle = name?.trim();
  if (!needle) return false;
  return new RegExp(`^${escapeRegExp(needle)}(?!${WORD_CHAR})`, "iu").test(title.trim());
}

export function titleMentions(title: string, name: string | null | undefined): boolean {
  const needle = name?.trim();
  if (!needle) return false;
  return new RegExp(`(?<!${WORD_CHAR})${escapeRegExp(needle)}(?!${WORD_CHAR})`, "iu").test(title);
}
