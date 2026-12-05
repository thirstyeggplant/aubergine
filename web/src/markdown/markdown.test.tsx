import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Markdown } from './Markdown';
import { DEPTH_MAX, parseInline, parseMarkdown, type Block, type Inline } from './parse';

/** The Markdown the page reads and draws: what agents write is drawn, and everything else stays the text it was. */

const draw = (text: string): string => renderToStaticMarkup(<Markdown text={text} />);
/** What a reading says, without marks: for comparing words. */
const wordsOf = (parts: readonly Inline[]): string => parts.map((part) => ('text' in part ? part.text : wordsOf(part.parts))).join('');
const kinds = (blocks: readonly Block[]): string[] => blocks.map((block) => block.kind);

describe('blocks', () => {
  it('reads headings, paragraphs, a rule and code in a fence', () => {
    const read = parseMarkdown('# Findings\n\nThe parser is called\ntwice.\n\n## Next ##\n#not a heading\n\n---\n\n```ts\nconst a = 1;\n\n# not a heading\n```\nAfter.');
    expect(read).toEqual([
      { kind: 'heading', level: 1, parts: [{ kind: 'text', text: 'Findings' }] },
      { kind: 'paragraph', parts: [{ kind: 'text', text: 'The parser is called\ntwice.' }] },
      { kind: 'heading', level: 2, parts: [{ kind: 'text', text: 'Next' }] },
      { kind: 'paragraph', parts: [{ kind: 'text', text: '#not a heading' }] },
      { kind: 'rule' },
      { kind: 'code', language: 'ts', text: 'const a = 1;\n\n# not a heading' },
      { kind: 'paragraph', parts: [{ kind: 'text', text: 'After.' }] },
    ]);
  });

  it('a fence that is never closed holds the rest, and a heading may be empty or end in a mark that is its own', () => {
    expect(parseMarkdown('~~~\n<b>in code</b>\n**not strong**')).toEqual([{ kind: 'code', language: '', text: '<b>in code</b>\n**not strong**' }]);
    expect(parseMarkdown('#\n### C#')).toEqual([
      { kind: 'heading', level: 1, parts: [] },
      { kind: 'heading', level: 3, parts: [{ kind: 'text', text: 'C#' }] },
    ]);
  });

  it('reads lists, with lists inside them and several paragraphs in an item', () => {
    const read = parseMarkdown('Steps:\n- one\n- two\n  goes on\n  - inside\n  - inside too\n\n- three\n\n  with a second paragraph\n\n1. first\n2. second\n   1. deeper\n3) other list');
    expect(kinds(read)).toEqual(['paragraph', 'list', 'list', 'list']);
    const [, bullets, numbered, other] = read;
    if (bullets?.kind !== 'list' || numbered?.kind !== 'list' || other?.kind !== 'list') throw new Error('not lists');
    expect(bullets.ordered).toBe(false);
    expect(bullets.items).toHaveLength(3);
    expect(kinds(bullets.items[1] ?? [])).toEqual(['paragraph', 'list']);
    expect(kinds(bullets.items[2] ?? [])).toEqual(['paragraph', 'paragraph']);
    expect(numbered).toMatchObject({ ordered: true, start: 1 });
    expect(numbered.items).toHaveLength(2);
    expect(kinds(numbered.items[1] ?? [])).toEqual(['paragraph', 'list']);
    expect(other.start).toBe(3);
  });

  it('a list under a number takes a list set in by two spaces, and a list of another kind is another list', () => {
    const read = parseMarkdown('1. first\n  - under it\n2. second\n- a bullet');
    expect(kinds(read)).toEqual(['list', 'list']);
    const [numbered] = read;
    if (numbered?.kind !== 'list') throw new Error('not a list');
    expect(kinds(numbered.items[0] ?? [])).toEqual(['paragraph', 'list']);
  });

  it('reads block quotes, with what is inside them', () => {
    const read = parseMarkdown('> A note.\n> - with a list\n>\n> > and a quote inside\n\nAfter.');
    expect(kinds(read)).toEqual(['quote', 'paragraph']);
    const [quote] = read;
    if (quote?.kind !== 'quote') throw new Error('not a quote');
    expect(kinds(quote.blocks)).toEqual(['paragraph', 'list', 'quote']);
  });

  it('reads a table, its alignment and rows of any length', () => {
    const read = parseMarkdown('Results:\n| Name | Time | Note |\n|:-----|-----:|:----:|\n| parse | 12 ms | a \\| b |\n| draw | 3 ms |\n| one | two | three | four |\n\nAfter.');
    expect(kinds(read)).toEqual(['paragraph', 'table', 'paragraph']);
    const [, table] = read;
    if (table?.kind !== 'table') throw new Error('not a table');
    expect(table.align).toEqual(['left', 'right', 'center']);
    expect(table.head.map(wordsOf)).toEqual(['Name', 'Time', 'Note']);
    expect(table.rows.map((row) => row.map(wordsOf))).toEqual([
      ['parse', '12 ms', 'a | b'],
      ['draw', '3 ms', ''],
      ['one', 'two', 'three'],
    ]);
  });

  it('a line with a bar is not a table without the line that rules its head off', () => {
    expect(kinds(parseMarkdown('a | b\nc | d'))).toEqual(['paragraph']);
    expect(kinds(parseMarkdown('a | b\n---'))).toEqual(['paragraph', 'rule']);
    expect(kinds(parseMarkdown('a | b\n--- | --- | ---'))).toEqual(['paragraph']);
  });

  it('what is nested deeper than the limit is read as text', () => {
    const deep = `${'> '.repeat(DEPTH_MAX + 3)}words`;
    let read = parseMarkdown(deep);
    let depth = 0;
    while (read[0]?.kind === 'quote') {
      read = read[0].blocks;
      depth += 1;
    }
    expect(depth).toBe(DEPTH_MAX);
    expect(read[0]?.kind).toBe('paragraph');
    // Thousands deep is read without running out of anything.
    expect(() => parseMarkdown(`${'> '.repeat(5000)}x\n${'  '.repeat(5000)}- y`)).not.toThrow();
  });
});

describe('in a line', () => {
  it('reads emphasis, strong, struck text and code', () => {
    expect(parseInline('a *b* **c** ***d*** ~~e~~ `f*g*` _h_')).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'emphasis', parts: [{ kind: 'text', text: 'b' }] },
      { kind: 'text', text: ' ' },
      { kind: 'strong', parts: [{ kind: 'text', text: 'c' }] },
      { kind: 'text', text: ' ' },
      { kind: 'strong', parts: [{ kind: 'emphasis', parts: [{ kind: 'text', text: 'd' }] }] },
      { kind: 'text', text: ' ' },
      { kind: 'struck', parts: [{ kind: 'text', text: 'e' }] },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: 'f*g*' },
      { kind: 'text', text: ' ' },
      { kind: 'emphasis', parts: [{ kind: 'text', text: 'h' }] },
    ]);
  });

  it('leaves alone what is not a mark', () => {
    for (const text of ['2 * 3 * 4', 'snake_case_name and a_b', 'a ** b', 'one * star', '`unclosed', 'a ~ b ~ c', '5 < 6 > 4', '[not a link]', '[x] done', 'f(a)[0](b)']) {
      expect(wordsOf(parseInline(text)), text).toBe(text);
      expect(parseInline(text).every((part) => part.kind === 'text'), text).toBe(true);
    }
    expect(parseInline('\\*not emphasis\\* and \\[not a link\\](x)')).toEqual([{ kind: 'text', text: '*not emphasis* and [not a link](x)' }]);
  });

  it('a link is its words and an address that can be one', () => {
    expect(parseInline('See [the **report**](https://example.com/a_(b) "A title") now.')).toEqual([
      { kind: 'text', text: 'See ' },
      { kind: 'link', address: 'https://example.com/a_(b)', parts: [{ kind: 'text', text: 'the ' }, { kind: 'strong', parts: [{ kind: 'text', text: 'report' }] }] },
      { kind: 'text', text: ' now.' },
    ]);
    // A picture is the same: its words and where it is.
    expect(parseInline('![a chart](https://example.com/chart.png)')).toEqual([{ kind: 'link', address: 'https://example.com/chart.png', parts: [{ kind: 'text', text: 'a chart' }] }]);
  });

  it('a link to anything but an http or https address stays as it was written', () => {
    for (const text of [
      '[press](javascript:alert(1))',
      '[press](JaVaScRiPt:alert(1))',
      '[press](data:text/html,<script>alert(1)</script>)',
      '[press](vbscript:x)',
      '[press](file:///etc/passwd)',
      '[press](//example.com/x)',
      '[press](/local/path)',
      '[press](https://name:secret@example.com/)',
      '[press](https://exa mple.com/)',
      '[press]( https://example.com/)',
      '![x](javascript:alert(1))',
      `[press](https://example.com/${'a'.repeat(3000)})`,
    ]) {
      const read = parseInline(text);
      expect(read.some((part) => part.kind === 'link'), text.slice(0, 60)).toBe(false);
      expect(wordsOf(read), text.slice(0, 60)).toBe(text);
    }
  });

  it('an address written out is kept whole, whatever is in it', () => {
    expect(parseInline('at https://example.com/a_b_c/*d*/~~e~~ and *so on*')).toEqual([
      { kind: 'text', text: 'at https://example.com/a_b_c/*d*/~~e~~ and ' },
      { kind: 'emphasis', parts: [{ kind: 'text', text: 'so on' }] },
    ]);
  });
});

describe('drawn', () => {
  it('draws what was read as elements of its own', () => {
    const html = draw('# Findings\n\nThe **parser** is `slow`.\n\n- one\n- two\n\n> quoted\n\n```sh\npnpm check\n```\n\n| a | b |\n|---|--:|\n| 1 | 2 |\n\n---');
    expect(html).toContain('<h1>Findings</h1>');
    expect(html).toContain('<p>The <strong>parser</strong> is <code>slow</code>.</p>');
    expect(html).toContain('<ul><li><p>one</p></li><li><p>two</p></li></ul>');
    expect(html).toContain('<blockquote><p>quoted</p></blockquote>');
    expect(html).toContain('<pre data-language="sh"><code>pnpm check</code></pre>');
    expect(html).toContain('<th>a</th><th data-align="right">b</th>');
    expect(html).toContain('<td>1</td><td data-align="right">2</td>');
    expect(html).toContain('<hr/>');
  });

  it('HTML in the text is text, wherever it stands', () => {
    const hostile = '<script>alert(1)</script>\n\n<img src="https://example.com/x.png" onerror="alert(1)">\n\n# <b>bold</b>\n\n- <iframe src="https://example.com/"></iframe>\n\n| <a href="javascript:alert(1)">x</a> |\n|---|\n| <style>*{display:none}</style> |\n\n`<svg onload=alert(1)>` <!-- a comment --> &lt;b&gt; <details open ontoggle=alert(1)>';
    const html = draw(hostile);
    for (const tag of ['<script', '<img', '<b>', '<iframe', '<a href="javascript', '<style', '<svg', '<!--', '<details']) expect(html, tag).not.toContain(tag);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;b&gt;bold&lt;/b&gt;');
    // An entity is not turned into what it names.
    expect(html).toContain('&amp;lt;b&amp;gt;');
    // Nothing drawn has a handler, a style or a source of its own.
    expect(html).not.toMatch(/<[a-z0-9]+[^>]*\s(on[a-z]+|style|src|srcset)=/i);
  });

  it('an address is a chip, a link is its words and the chip of its address, and nothing else is pressed', () => {
    const html = draw('See https://example.com/report and [the repository](https://github.com/acme/widgets).\n\n[press](javascript:alert(1)) ![shot](https://example.com/shot.png)');
    const anchors = html.match(/<a [^>]*>/g) ?? [];
    expect(anchors).toHaveLength(3);
    for (const anchor of anchors) {
      expect(anchor).toMatch(/href="https:\/\/(example\.com|github\.com)\//);
      expect(anchor).toContain('rel="noopener noreferrer"');
      expect(anchor).toContain('class="ui-chip link-chip"');
    }
    expect(html).toContain('the repository <a ');
    // What a link is called is never what its chip says: that is told from the address.
    expect(html).not.toMatch(/<a [^>]*>(?:<[^>]*>)*the repository/);
    expect(html).toContain('[press](javascript:alert(1))');
    // A picture is never fetched: no element that loads anything is drawn.
    expect(html).not.toMatch(/<(img|picture|video|audio|source|object|embed|iframe|link)\b/);
  });

  it('a link that claims to be somewhere else is drawn with the address it has', () => {
    const html = draw('[https://bank.example/login](https://evil.example/login)');
    // Its words are an address, so they are a chip that goes where they say; the chip after it goes where the link does, and says so.
    expect(html.match(/href="[^"]*"/g)).toEqual(['href="https://bank.example/login"', 'href="https://evil.example/login"']);
    expect(html).toMatch(/href="https:\/\/evil\.example\/login"[^>]*title="[^"]*evil\.example/);
  });

  it('control characters and characters that reverse text are shown', () => {
    const html = draw('# A\u001b[31mtitle\n\nname\u202egnp.exe and a bell\u0007\n\n```\n\u001b]0;x\u0007\n```\n\n[x\u0000](https://example.com/\u0001)');
    expect(html.replace(/\n/g, ' ')).not.toMatch(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u);
    expect(html).toContain('A\u241b[31mtitle');
    expect(html).toContain('name&lt;U+202E&gt;gnp.exe and a bell\u2407');
    expect(html).toContain('\u241b]0;x\u2407');
  });

  it('very long lines are read in a time that grows with their length', () => {
    const n = 200_000;
    const samples = [
      'x'.repeat(n),
      '*'.repeat(n),
      '*a '.repeat(n / 3),
      '**a '.repeat(n / 4),
      '_a '.repeat(n / 3),
      '`'.repeat(n),
      '`a ``b '.repeat(n / 7),
      '['.repeat(n),
      '[a]('.repeat(n / 4),
      `[a](${'x'.repeat(n)}`,
      `${'[a]('.repeat(500)})`.repeat(n / 2001),
      `${'[a]('.repeat(500)} "t")`.repeat(n / 2005),
      `${'[a](http://b'.repeat(160)} "t")`.repeat(n / 1925),
      '[a](http://b '.repeat(n / 13),
      '[[a]]'.repeat(n / 5),
      '![a](b) '.repeat(n / 8),
      `# ${' '.repeat(n)}x #`,
      `${' '.repeat(n)}|-`,
      `a | b\n${' '.repeat(n)}- | -`,
      `\`\`\`${'x '.repeat(n / 2)}\``,
      `- a\n${'\n'.repeat(n)}  b`,
      '> '.repeat(n / 2),
      '- '.repeat(n / 2),
      '| a '.repeat(n / 4),
      `${'| a '.repeat(n / 8)}\n${'|---'.repeat(n / 8)}`,
      'https://example.com/'.repeat(n / 20),
      `https://example.com/${'.'.repeat(n)}x`,
      `https://example.com/${')'.repeat(n)}`,
      '\\'.repeat(n),
      '~~a '.repeat(n / 4),
      '<b>'.repeat(n / 3),
    ];
    for (const sample of samples) {
      const began = performance.now();
      const html = draw(sample);
      const took = performance.now() - began;
      expect(took, `${sample.slice(0, 24)}… took ${Math.round(took)} ms`).toBeLessThan(3000);
      expect(html.length).toBeGreaterThan(0);
    }
  });
});
