import { reviewText, versionOfProposal } from './drafts';
import { registerLibraryKind } from './library';
import { readProjectFile, type ProjectFile } from './project-file';
import { importWorkflow, needsOf, validateContent } from './workflows';

/*
 * A whole project as an item of the library: the same file a project is exported to and a template is. In a module
 * of its own, since a project file knows the entities and the entities know the library.
 */

/**
 * Everything a reviewer of a project in the library reads, as one text: what it would make, in sentences, and then
 * every word an agent would be told by it (each workflow, each step, the task of each schedule), in full.
 */
export function projectFileText(file: ProjectFile): string {
  const terminals = file.canvases.flatMap((canvas) => canvas.nodes.map((node) => node.terminal));
  const agents = terminals.filter((terminal) => terminal.agent !== null).length;
  const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
  const parts = [
    [
      `Project: ${file.name}`,
      ...(file.description.trim() ? [file.description.trim()] : []),
      '',
      'Installing it makes nothing but a template among your project templates. A project is made from it when you choose it under New project, where you read it again and say where its folders are.',
      `Such a project has ${count(file.canvases.length, 'canvas', 'canvases')} and ${count(terminals.length, 'terminal', 'terminals')}${agents > 0 ? `, ${agents} of them meant for an agent (made as plain shells: no agent is started)` : ''}; ${count(file.workflows.length, 'workflow', 'workflows')}, ${count(file.elements.length, 'saved step', 'saved steps')}, ${count(file.schedules.length, 'schedule', 'schedules')} and ${count(file.rules.length, 'rule', 'rules')}. Schedules and rules arrive switched off.`,
    ].join('\n'),
    ...file.workflows.map(({ file: workflow }) => {
      const { content } = importWorkflow(workflow);
      return `=== The workflow “${content.name}” ===\n${reviewText({ workflow: content, element: null })}`;
    }),
    ...file.elements.map(({ element }) => `=== The step “${element.name}” ===\n${reviewText({ workflow: null, element })}`),
    ...file.schedules.filter((schedule) => schedule.task.trim() !== '').map((schedule) => `=== The task of the schedule “${schedule.name}” ===\n${schedule.task}`),
  ];
  return parts.join('\n\n');
}

/** A whole project, as a project file: the same file a project is exported to and a template is. */
registerLibraryKind({
  kind: 'project',
  title: 'A project',
  lands: 'among your project templates',
  read(json, limits) {
    const read = readProjectFile(JSON.stringify(json));
    if (!read.ok) throw new Error(read.problem);
    const file = read.file;
    const elements = [...file.workflows.flatMap(({ file: workflow }) => importWorkflow(workflow).content.elements), ...file.elements.map(({ element }) => element)];
    const problems = [...file.workflows.flatMap(({ file: workflow }) => validateContent(importWorkflow(workflow).content, limits)), ...file.elements.flatMap(({ element }) => validateContent({ ...(versionOfProposal({ workflow: null, element }) ?? { name: element.name, description: '', standing: '', inputs: [], elements: [element], extra: {} }) }, limits))];
    if (problems.length > 0) throw new Error(problems.join(' '));
    return { name: file.name, text: projectFileText(file), needs: needsOf(elements), content: json };
  },
  textOf(content) {
    const read = readProjectFile(JSON.stringify(content));
    if (!read.ok) throw new Error(read.problem);
    return projectFileText(read.file);
  },
});
