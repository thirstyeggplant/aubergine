import { showControl, tellLink } from '@aubergine/shared';
import { memo, useMemo, type ReactNode } from 'react';
import { LinkChip, WithLinks } from '../links/LinkChip';
import { parseMarkdown, type Block, type Inline } from './parse';

/**
 * Markdown, drawn: the one place in the page that draws it. Somebody else's text, so it is drawn as React elements
 * made here and never as markup of its own: HTML in it is text, a picture is its words and its address and is never
 * fetched, and every control character is shown (`showControl`) before anything is read.
 *
 * An address is a chip, as everywhere: one written out is drawn by `WithLinks`, and a link's words are drawn as
 * words with the chip of its address after them, since what an address is, is told from the address alone and
 * never from what the text calls it.
 */

/** A stretch without a space that is longer than any address can be is drawn as it is: it is not looked through for one. */
const LONG_STRETCH = /\S{2100,}/g;

function Words({ text }: { text: string }): ReactNode {
  if (!text.includes('http')) return text;
  const out: ReactNode[] = [];
  let from = 0;
  for (const long of text.matchAll(LONG_STRETCH)) {
    if (long.index > from) out.push(<WithLinks key={from} text={text.slice(from, long.index)} />);
    out.push(long[0]);
    from = long.index + long[0].length;
  }
  if (from === 0) return <WithLinks text={text} />;
  if (from < text.length) out.push(<WithLinks key={from} text={text.slice(from)} />);
  return out;
}

function inline(parts: readonly Inline[]): ReactNode[] {
  return parts.map((part, index) => {
    switch (part.kind) {
      case 'text':
        return <Words key={index} text={part.text} />;
      case 'code':
        return <code key={index}>{part.text}</code>;
      case 'strong':
        return <strong key={index}>{inline(part.parts)}</strong>;
      case 'emphasis':
        return <em key={index}>{inline(part.parts)}</em>;
      case 'struck':
        return <s key={index}>{inline(part.parts)}</s>;
      case 'link': {
        const told = tellLink(part.address);
        return (
          <span key={index} className="markdown-link">
            {inline(part.parts)} <LinkChip url={part.address} kind={told.kind} label={told.label} testid="inline-link" />
          </span>
        );
      }
    }
  });
}

const HEADINGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;

function blocks(all: readonly Block[]): ReactNode[] {
  return all.map((block, index) => {
    switch (block.kind) {
      case 'heading': {
        const Heading = HEADINGS[block.level - 1] ?? 'h6';
        return <Heading key={index}>{inline(block.parts)}</Heading>;
      }
      case 'paragraph':
        return <p key={index}>{inline(block.parts)}</p>;
      case 'code':
        return (
          <pre key={index} data-language={block.language || undefined}>
            <code>{block.text}</code>
          </pre>
        );
      case 'quote':
        return <blockquote key={index}>{blocks(block.blocks)}</blockquote>;
      case 'list': {
        const items = block.items.map((item, at) => <li key={at}>{blocks(item)}</li>);
        return block.ordered ? (
          <ol key={index} start={block.start}>
            {items}
          </ol>
        ) : (
          <ul key={index}>{items}</ul>
        );
      }
      case 'table':
        return (
          <div key={index} className="markdown-table">
            <table>
              <thead>
                <tr>
                  {block.head.map((cell, column) => (
                    <th key={column} data-align={block.align[column] ?? undefined}>
                      {inline(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, at) => (
                  <tr key={at}>
                    {row.map((cell, column) => (
                      <td key={column} data-align={block.align[column] ?? undefined}>
                        {inline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case 'rule':
        return <hr key={index} />;
    }
  });
}

/** A text read as Markdown and drawn. Read once per text. */
export const Markdown = memo(function Markdown({ text, testid }: { text: string; testid?: string }) {
  const read = useMemo(() => parseMarkdown(showControl(text)), [text]);
  return (
    <div className="markdown" data-testid={testid}>
      {blocks(read)}
    </div>
  );
});
