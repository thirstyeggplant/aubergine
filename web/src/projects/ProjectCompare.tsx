import { useState } from 'react';
import { countLine, differenceName, differencesByHeading, fieldWords, showControl, unifiedDifference, type DifferenceKind, type ProjectComparison, type ProjectDifference } from '@aubergine/shared';
import { Badge, SectionTitle } from '../ui';

/** A project file compared with a project: which file, which project, and what the server answered. */
export interface Compared {
  projectId: string;
  projectName: string;
  fileName: string;
  comparison: ProjectComparison;
}

const KIND_WORDS: Record<DifferenceKind, string> = { 'only-in-file': 'Only in the file', 'only-here': 'Only here', differs: 'Differs', 'cannot-tell': 'Cannot be told apart' };

/** What is said after the name of a thing that is on one side only, or that could not be matched. */
function beside(difference: ProjectDifference): string | null {
  if (difference.kind === 'cannot-tell') return `${difference.inFile} in the file, ${difference.here} here`;
  return difference.count > 1 ? `${difference.count} of them` : null;
}

function Difference({ difference }: { difference: ProjectDifference }) {
  /** The texts whose difference is shown, by their titles. */
  const [shown, setShown] = useState<readonly string[]>([]);
  const said = beside(difference);
  return (
    <li className="compare-item" data-testid="compare-item" data-kind={difference.kind}>
      <Badge className="compare-kind">{KIND_WORDS[difference.kind]}</Badge>
      <span className="compare-what">
        <span className="compare-name">{differenceName(difference)}</span>
        {said !== null && <span className="ui-meta"> {said}</span>}
        {difference.what.length > 0 && (
          <ul className="compare-fields">
            {difference.what.map((what) => (
              <li key={what.field}>{fieldWords(what)}</li>
            ))}
          </ul>
        )}
        {difference.texts.map((text) => {
          const open = shown.includes(text.title);
          return (
            <span key={text.title} className="compare-text">
              <button type="button" className="ui-link" aria-expanded={open} title={showControl(text.title)} onClick={() => setShown(open ? shown.filter((title) => title !== text.title) : [...shown, text.title])} data-testid="compare-text-toggle">
                {open ? 'Hide' : 'Show'} the lines that differ{difference.texts.length > 1 ? `: ${showControl(text.title)}` : ''}
              </button>
              {open && (
                <pre className="difference-text" data-testid="compare-text">
                  {showControl(unifiedDifference(text.here, text.file))
                    .split('\n')
                    .map((line, index) => (
                      <span key={index} className={line.startsWith('+') ? 'is-added' : line.startsWith('-') ? 'is-removed' : line.startsWith('@@') ? 'is-place' : undefined}>
                        {line}
                        {'\n'}
                      </span>
                    ))}
                </pre>
              )}
            </span>
          );
        })}
      </span>
    </li>
  );
}

/**
 * What a project file and a project have differently, as the server found it. It only shows: nothing here changes
 * the project or the file, and nothing applies one to the other. Names and texts came from a file, so they are
 * drawn as text, through the functions that make them safe for a line.
 */
export function ProjectCompare({ compared }: { compared: Compared }) {
  const { comparison } = compared;
  return (
    <div className="compare" data-testid="project-compare">
      <p className="compare-count" role="status" data-testid="compare-count">
        {comparison.matches ? `“${compared.projectName}” matches ${compared.fileName}.` : countLine(comparison)}
      </p>
      {differencesByHeading(comparison).map(({ heading, differences }) => (
        <section key={heading} data-testid="compare-group">
          <SectionTitle>{heading}</SectionTitle>
          <ul className="compare-list">
            {differences.map((difference, index) => (
              <Difference key={`${difference.kind} ${difference.name} ${index}`} difference={difference} />
            ))}
          </ul>
        </section>
      ))}
      <p className="sheet-note compare-foot">
        Nothing was changed, and a file is never applied to a project. Things are matched by name.
        {comparison.summaries ? '' : ' The file is a template without summaries, so summaries were not compared.'} {comparison.notCompared}
      </p>
    </div>
  );
}
