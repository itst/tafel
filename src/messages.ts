/**
 * Finds the English texts the source hands to `t` and `tn`, for the test that every language has them all. Both
 * functions take their texts as plain double-quoted literals, so a translator sees whole sentences and this reader
 * can find them; `unreadable` lists the calls that do not.
 */
const LITERAL = String.raw`"((?:[^"\\]|\\.)*)"`;
const T_CALL = new RegExp(String.raw`(?<![\w.])t\(\s*(?:${LITERAL})?`, "g");
const TN_CALL = new RegExp(String.raw`(?<![\w.])tn\(\s*[^,]+,\s*(?:${LITERAL},\s*${LITERAL})?`, "g");

const unquoted = (literal: string): string => JSON.parse(`"${literal}"`) as string;

export type SourceMessages = { texts: string[]; plurals: { one: string; other: string }[]; unreadable: string[] };

export function sourceMessages(source: string): SourceMessages {
  const found: SourceMessages = { texts: [], plurals: [], unreadable: [] };
  for (const match of source.matchAll(T_CALL)) {
    if (match[1] === undefined) found.unreadable.push(source.slice(match.index, match.index + 60));
    else found.texts.push(unquoted(match[1]));
  }
  for (const match of source.matchAll(TN_CALL)) {
    if (match[2] === undefined) found.unreadable.push(source.slice(match.index, match.index + 60));
    else found.plurals.push({ one: unquoted(match[1]), other: unquoted(match[2]) });
  }
  return found;
}
