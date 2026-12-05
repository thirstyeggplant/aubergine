import { addressProblem } from '@aubergine/shared';

/**
 * Markdown, read into a tree of plain values: the one reader of Markdown in the page, drawn by `Markdown.tsx`.
 *
 * It reads what agents write: headings, paragraphs, lists (with lists inside), block quotes, fenced code, tables,
 * rules; and in a line: emphasis, strong, struck text, code, and links. Everything else stays the text it was. HTML
 * is text. A picture is its words and its address, never fetched. A link whose address is not one that can be a link
 * (`addressProblem`: http and https only) stays as it was written.
 *
 * It is a pure function of the text, it gives no markup, and its work grows with the length of the text, not faster:
 * nothing is searched for twice over the same stretch, and what is nested deeper than `DEPTH_MAX` is read as text.
 */

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'strong'; parts: Inline[] }
  | { kind: 'emphasis'; parts: Inline[] }
  | { kind: 'struck'; parts: Inline[] }
  /** Words with an address that passed `addressProblem`. A picture is one too: its words, and where it is. */
  | { kind: 'link'; parts: Inline[]; address: string };

export type Align = 'left' | 'center' | 'right' | null;

export type Block =
  | { kind: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; parts: Inline[] }
  | { kind: 'paragraph'; parts: Inline[] }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'quote'; blocks: Block[] }
  | { kind: 'list'; ordered: boolean; start: number; items: Block[][] }
  | { kind: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { kind: 'rule' };

/** How deep quotes, lists and marks in a line may be nested. Deeper is read as text. */
export const DEPTH_MAX = 6;
/** How many columns a table may have. One with more is read as paragraphs. */
export const TABLE_COLUMNS_MAX = 24;

/* ---------- In a line ---------- */

const PUNCTUATION = /[!-/:-@[-`{-~]/;
const WORD = /[\p{L}\p{N}]/u;
/** What an address written out in a text cannot hold: where it ends. */
const ENDS_ADDRESS = /[\s<>"'`\\^{}|]/;
/** How long an address in a link may be. One that is longer is no link. */
const ADDRESS_SEARCH_MAX = 2100;
const isSpace = (char: string | undefined): boolean => char === undefined || char === ' ' || char === '\n' || char === '\t' || (char > '\u007f' && /\s/.test(char));

/** Reads the marks in a stretch of text. `text` nodes are what was not a mark, exactly as written (less the backslash of an escape). */
export function parseInline(source: string, depth = 0): Inline[] {
  const out: Inline[] = [];
  let plain = '';
  const flush = (): void => {
    if (plain !== '') out.push({ kind: 'text', text: plain });
    plain = '';
  };
  if (depth >= DEPTH_MAX) return source === '' ? [] : [{ kind: 'text', text: source }];

  // Once a search to the end of the text found nothing, the same search from further on finds nothing either.
  const none = new Set<string>();
  let found: Brackets | null = null;
  const brackets = (): Brackets => (found ??= bracketsOf(source));
  /** Where the run of `mark` that closes one opened before `from` begins, or -1. A closer follows something that is not a space. */
  const closerOf = (mark: string, from: number): number => {
    if (none.has(mark)) return -1;
    const char = mark[0] as string;
    let at = from;
    while (at < source.length) {
      at = source.indexOf(char, at);
      if (at < 0) break;
      if (source[at - 1] === '\\') {
        at += 1;
        continue;
      }
      let run = 1;
      while (source[at + run] === char) run += 1;
      const fits = mark.length === 1 ? run === 1 : run >= mark.length;
      // With more of the mark than is needed, the last of them close.
      const begins = at + (fits ? run - mark.length : 0);
      if (fits && !isSpace(source[begins - 1]) && (char !== '_' || !WORD.test(source[begins + mark.length] ?? ''))) return begins;
      at += run;
    }
    none.add(mark);
    return -1;
  };

  let i = 0;
  while (i < source.length) {
    const char = source[i] as string;
    const next = source[i + 1];

    if (char === '\\' && next !== undefined && PUNCTUATION.test(next)) {
      plain += next;
      i += 2;
      continue;
    }

    // An address written out is kept whole: what is in it is no mark.
    if (char === 'h' && (source.startsWith('https://', i) || source.startsWith('http://', i)) && !WORD.test(source[i - 1] ?? '')) {
      let end = i;
      while (end < source.length && !ENDS_ADDRESS.test(source[end] as string)) end += 1;
      plain += source.slice(i, end);
      i = end;
      continue;
    }

    if (char === '`') {
      let run = 1;
      while (source[i + run] === '`') run += 1;
      const ticks = '`'.repeat(run);
      let close = -1;
      if (!none.has(ticks)) {
        let at = i + run;
        while (at < source.length) {
          at = source.indexOf(ticks, at);
          if (at < 0) break;
          let length = run;
          while (source[at + length] === '`') length += 1;
          if (length === run) {
            close = at;
            break;
          }
          at += length;
        }
        if (close < 0) none.add(ticks);
      }
      if (close >= 0) {
        let code = source.slice(i + run, close).replace(/\n/g, ' ');
        if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim() !== '') code = code.slice(1, -1);
        flush();
        out.push({ kind: 'code', text: code });
        i = close + run;
      } else {
        plain += ticks;
        i += run;
      }
      continue;
    }

    if (char === '[' || (char === '!' && next === '[')) {
      const open = char === '!' ? i + 1 : i;
      const link = linkAt(source, open, brackets);
      if (link) {
        flush();
        out.push({ kind: 'link', parts: parseInline(link.words, depth + 1), address: link.address });
        i = link.end;
        continue;
      }
      plain += char;
      i += 1;
      continue;
    }

    if (char === '*' || char === '_' || char === '~') {
      let run = 1;
      while (source[i + run] === char) run += 1;
      const before = source[i - 1];
      const opens = !isSpace(source[i + run]) && (char !== '_' || !WORD.test(before ?? ''));
      const mark = char === '~' ? (run >= 2 ? '~~' : '') : run >= 2 ? char + char : char;
      if (opens && mark !== '') {
        // Three of a mark are strong around emphasis: the outer two are read here, the third by the reading of what is inside.
        const from = i + mark.length;
        const close = closerOf(mark, from + 1);
        if (close > from) {
          flush();
          const parts = parseInline(source.slice(from, close), depth + 1);
          out.push(mark.length === 1 ? { kind: 'emphasis', parts } : mark === '~~' ? { kind: 'struck', parts } : { kind: 'strong', parts });
          i = close + mark.length;
          continue;
        }
        plain += mark;
        i += mark.length;
        continue;
      }
      plain += source.slice(i, i + run);
      i += run;
      continue;
    }

    plain += char;
    i += 1;
  }
  flush();
  return out;
}

/** Where the brackets and the spaces of a text are, worked out once for the text: so that no link looks through the text for itself. */
interface Brackets {
  /** For a `(`, where the `)` that closes it is, or -1 where none does before a space. */
  closes: Int32Array;
  /** For every place, where the next space is at or after it (the end of the text where there is none). */
  space: Int32Array;
}

function bracketsOf(source: string): Brackets {
  const closes = new Int32Array(source.length).fill(-1);
  const space = new Int32Array(source.length + 1);
  space[source.length] = source.length;
  for (let i = source.length - 1; i >= 0; i -= 1) space[i] = isSpace(source[i]) ? i : (space[i + 1] as number);
  const open: number[] = [];
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (char === '(') open.push(i);
    else if (char === ')') {
      const opened = open.pop();
      if (opened !== undefined) closes[opened] = i;
    } else if (isSpace(char)) open.length = 0;
  }
  return { closes, space };
}

/**
 * A link that begins at the `[` at `open`: `[words](address)` or `[words](address "a title")`. The words hold no
 * bracket (so a search never runs past the next one), and the address must be one that can be a link.
 */
function linkAt(source: string, open: number, brackets: () => Brackets): { words: string; address: string; end: number } | null {
  let close = open + 1;
  while (close < source.length && source[close] !== ']' && source[close] !== '[') close += 1;
  if (source[close] !== ']' || source[close + 1] !== '(' || close === open + 1) return null;
  const from = close + 2;
  // An address may hold brackets that close again; it ends at the bracket that closes the link's own, or at a space, after which only a title may follow.
  const { closes, space } = brackets();
  const closed = closes[from - 1] as number;
  const end = closed >= 0 ? closed : (space[from] as number);
  if (end - from > ADDRESS_SEARCH_MAX) return null;
  // Told at a glance, before anything longer is done: only an http or https address is one.
  if (!/^<?https?:\/\//i.test(source.slice(from, from + 9))) return null;
  let address = source.slice(from, end);
  if (address.startsWith('<') && address.endsWith('>')) address = address.slice(1, -1);
  let after = end;
  if (source[after] !== ')') {
    // A title in quotes may follow the address, on the same line. It is not drawn.
    const title = /^[ \t]+(?:"[^"\n]*"|'[^'\n]*')[ \t]*\)/.exec(source.slice(after, after + 400));
    if (!title) return null;
    after += title[0].length - 1;
  }
  if (addressProblem(address) !== null || address !== address.trim()) return null;
  return { words: source.slice(open + 1, close), address, end: after + 1 };
}

/* ---------- Blocks ---------- */

const FENCE = /^( {0,3})(`{3,}|~{3,})/;
/** The fence that opens code at this line, or null: how far it is set in, its marks, and the first word after them. */
function fenceAt(line: string): { indent: string; marks: string; language: string } | null {
  const fence = FENCE.exec(line);
  if (!fence) return null;
  const [whole, indent = '', marks = ''] = fence;
  const after = line.slice(whole.length);
  // What follows a fence of backticks holds none: otherwise it is code in a line.
  if (marks.startsWith('`') && after.includes('`')) return null;
  return { indent, marks, language: after.trim().split(/\s/, 1)[0] ?? '' };
}
const HEADING = /^ {0,3}(#{1,6})(?=[ \t]|$)/;
const RULE = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const QUOTE = /^ {0,3}>/;
const ITEM = /^( *)([-*+]|\d{1,9}[.)])(?:[ \t]+|$)/;
/** The line under a table's head, without the space around it. */
const TABLE_RULE = /^\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?$/;
const blank = (line: string | undefined): boolean => line === undefined || line.trim() === '';
const indentOf = (line: string): number => line.length - line.trimStart().length;

/** The cells of a table's row: split at each `|` that is not escaped, without the empty ones a leading and a trailing `|` make. */
function cellsOf(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '\\' && line[i + 1] === '|') {
      cell += '|';
      i += 1;
    } else if (line[i] === '|') {
      cells.push(cell);
      cell = '';
    } else cell += line[i];
  }
  cells.push(cell);
  if (cells[0]?.trim() === '') cells.shift();
  if (cells.length > 0 && cells[cells.length - 1]?.trim() === '') cells.pop();
  return cells.map((text) => text.trim());
}

/** Whether a table begins at this line: a line with cells, and under it the line that rules its head off. */
function tableAt(lines: readonly string[], at: number): boolean {
  const under = lines[at + 1];
  return (lines[at] ?? '').includes('|') && under !== undefined && under.includes('-') && TABLE_RULE.test(under.trim());
}

/** What a heading says: the words after its marks, without marks that close it. */
function headingWords(line: string, marks: string): string {
  const words = line.slice(marks.length).trim();
  let end = words.length;
  while (end > 0 && words[end - 1] === '#') end -= 1;
  // Marks at the end close the heading only where a space stands before them.
  return end === words.length || (end > 0 && !isSpace(words[end - 1])) ? words : words.slice(0, end).trimEnd();
}

/** Whether a line begins something that ends the paragraph before it. */
function beginsBlock(line: string, deep: boolean): boolean {
  return fenceAt(line) !== null || HEADING.test(line) || RULE.test(line) || (!deep && (QUOTE.test(line) || (ITEM.test(line) && indentOf(line) <= 3)));
}

function parseLines(lines: string[], depth: number): Block[] {
  const blocks: Block[] = [];
  const deep = depth >= DEPTH_MAX;
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] as string;
    if (blank(line)) {
      i += 1;
      continue;
    }

    const fence = fenceAt(line);
    if (fence) {
      const { indent, marks, language } = fence;
      const closes = new RegExp(`^ {0,3}${marks[0] === '`' ? '`' : '~'}{${marks.length},}[ \\t]*$`);
      const text: string[] = [];
      i += 1;
      while (i < lines.length && !closes.test(lines[i] as string)) {
        const inside = lines[i] as string;
        text.push(inside.slice(Math.min(indent.length, indentOf(inside))));
        i += 1;
      }
      i += 1;
      blocks.push({ kind: 'code', language, text: text.join('\n') });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({ kind: 'heading', level: (heading[1] ?? '#').length as 1 | 2 | 3 | 4 | 5 | 6, parts: parseInline(headingWords(line, heading[0])) });
      i += 1;
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ kind: 'rule' });
      i += 1;
      continue;
    }

    if (!deep && QUOTE.test(line)) {
      const inside: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i] as string)) {
        inside.push((lines[i] as string).replace(/^ {0,3}> ?/, ''));
        i += 1;
      }
      blocks.push({ kind: 'quote', blocks: parseLines(inside, depth + 1) });
      continue;
    }

    const first = ITEM.exec(line);
    if (!deep && first && (first[1] ?? '').length <= 3) {
      const ordered = /\d/.test(first[2] ?? '');
      // A list is of one mark: another bullet, or a number closed another way, begins another list.
      const markOf = (found: RegExpExecArray): string => (found[2] ?? '').slice(-1);
      const items: Block[][] = [];
      while (i < lines.length) {
        const item = ITEM.exec(lines[i] as string);
        if (!item || (item[1] ?? '').length > 3 || /\d/.test(item[2] ?? '') !== ordered || markOf(item) !== markOf(first) || RULE.test(lines[i] as string)) break;
        const markAt = (item[1] ?? '').length;
        // What belongs to the item stands further in than its mark: under its words, or a list of its own a little less far in.
        const wordsAt = Math.min(item[0].length, markAt + (item[2] ?? '').length + 4);
        const inside: string[] = [(lines[i] as string).slice(item[0].length)];
        i += 1;
        while (i < lines.length) {
          const here = lines[i] as string;
          if (blank(here)) {
            // An empty line stays in the item only when what follows it still belongs to the item.
            let after = i + 1;
            while (after < lines.length && blank(lines[after])) after += 1;
            if (after >= lines.length || indentOf(lines[after] as string) <= markAt) break;
            inside.push('');
            i = after;
            continue;
          }
          const indent = indentOf(here);
          if (indent > markAt && (indent >= wordsAt || ITEM.test(here))) inside.push(here.slice(Math.min(indent, wordsAt)));
          // A line that goes on with the paragraph above it, though it is not set in.
          else if (!blank(lines[i - 1]) && !beginsBlock(here, false)) inside.push(here.trimStart());
          else break;
          i += 1;
        }
        items.push(parseLines(inside, depth + 1));
        // Items may be parted by empty lines.
        let after = i;
        while (after < lines.length && blank(lines[after])) after += 1;
        if (after < lines.length && ITEM.test(lines[after] as string)) i = after;
      }
      blocks.push({ kind: 'list', ordered, start: ordered ? Number.parseInt(first[2] ?? '1', 10) : 1, items });
      continue;
    }

    if (tableAt(lines, i)) {
      const under = lines[i + 1] as string;
      const head = cellsOf(line);
      const marks = cellsOf(under);
      if (head.length === marks.length && head.length > 0 && head.length <= TABLE_COLUMNS_MAX && (head.length > 1 || under.includes('|'))) {
        const align = marks.map((mark): Align => (mark.startsWith(':') && mark.endsWith(':') ? 'center' : mark.endsWith(':') ? 'right' : mark.startsWith(':') ? 'left' : null));
        const rows: Inline[][][] = [];
        i += 2;
        while (i < lines.length && !blank(lines[i]) && (lines[i] as string).includes('|')) {
          const cells = cellsOf(lines[i] as string);
          // Every row has as many cells as the head: too few are filled with empty ones, too many are left out.
          rows.push(head.map((_, column) => parseInline(cells[column] ?? '')));
          i += 1;
        }
        blocks.push({ kind: 'table', align, head: head.map((cell) => parseInline(cell)), rows });
        continue;
      }
    }

    const text: string[] = [line.trimStart()];
    i += 1;
    while (i < lines.length && !blank(lines[i]) && !beginsBlock(lines[i] as string, deep) && !tableAt(lines, i)) {
      text.push((lines[i] as string).trimStart());
      i += 1;
    }
    blocks.push({ kind: 'paragraph', parts: parseInline(text.join('\n')) });
  }
  return blocks;
}

/** Reads a whole text as Markdown. */
export function parseMarkdown(text: string): Block[] {
  return parseLines(text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'), 0);
}
