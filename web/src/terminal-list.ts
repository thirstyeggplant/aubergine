import { nodesInside, type Frame, type Layout, type LayoutNode } from '@aubergine/shared';

/** A heading of the list with the terminals under it; `frame` is null for those outside any frame. */
export interface ListGroup {
  frame: Frame | null;
  nodes: LayoutNode[];
}

interface Placed {
  x: number;
  y: number;
  height: number;
}

/**
 * Reading order: top to bottom, then left to right. Things whose tops are
 * within half a height of each other count as one row, so a row that is not
 * perfectly level still reads from left to right.
 */
export function readingOrder<T extends Placed>(items: readonly T[]): T[] {
  const byTop = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: T[][] = [];
  for (const item of byTop) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && item.y < first.y + first.height / 2) row.push(item);
    else rows.push([item]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

/**
 * The terminals of a canvas as the list shows them: each frame that holds
 * terminals as a heading with those terminals under it, then the terminals
 * outside any frame, everything in reading order so that the list matches
 * the picture. A terminal counts as in a frame when it lies entirely inside
 * it; if frames overlap, the first in reading order has it. Under each
 * heading the terminals named in `order` (the canvas's order by hand) come
 * first, as it names them; the others follow in reading order.
 */
export function listGroups(layout: Layout, order: readonly string[] = []): ListGroup[] {
  const rank = new Map(order.map((id, index) => [id, index]));
  const arranged = (nodes: readonly LayoutNode[]): LayoutNode[] => {
    const read = readingOrder(nodes);
    if (rank.size === 0) return read;
    const place = new Map(read.map((node, index) => [node, rank.get(node.sessionId) ?? order.length + index]));
    return read.sort((a, b) => (place.get(a) ?? 0) - (place.get(b) ?? 0));
  };
  const groups: ListGroup[] = [];
  let rest = layout.nodes;
  for (const frame of readingOrder(layout.frames)) {
    const inside = nodesInside(frame, rest);
    if (inside.length === 0) continue;
    rest = rest.filter((node) => !inside.includes(node));
    groups.push({ frame, nodes: arranged(inside) });
  }
  if (rest.length > 0) groups.push({ frame: null, nodes: arranged(rest) });
  return groups;
}

/** The sessions of a canvas in the list's order. */
export function listOrder(layout: Layout, order: readonly string[] = []): string[] {
  return listGroups(layout, order).flatMap((group) => group.nodes.map((node) => node.sessionId));
}

/** The session after (or before) `from` in the list's order, wrapping at the ends; the first (or last) when there is no `from`. */
export function stepInList(order: readonly string[], from: string | null, by: 1 | -1): string | null {
  if (order.length === 0) return null;
  const index = from === null ? -1 : order.indexOf(from);
  if (index < 0) return (by === 1 ? order[0] : order.at(-1)) ?? null;
  return order[(index + by + order.length) % order.length] ?? null;
}

/**
 * The order of a canvas's terminals after one of them was dropped on another: `moved` taken out of `order` and put
 * back just before `target`, or just after it. `order` is every terminal of the canvas as the list shows them now.
 * Null where nothing would change, or where either is not among them.
 */
export function orderAfterDrop(order: readonly string[], moved: string, target: string, after: boolean): string[] | null {
  if (moved === target || !order.includes(moved)) return null;
  const rest = order.filter((id) => id !== moved);
  const at = rest.indexOf(target);
  if (at < 0) return null;
  const next = [...rest.slice(0, at + (after ? 1 : 0)), moved, ...rest.slice(at + (after ? 1 : 0))];
  return next.every((id, index) => id === order[index]) ? null : next;
}
