import type { Canvas, Layout } from '@aubergine/shared';
import { api, isSuperseded } from './api';
import { useApp } from './store';
import { listGroups, listOrder, orderAfterDrop } from './terminal-list';

/**
 * Arranging by one step: what dragging a row of the list or a canvas tab does, for the keyboard. A terminal moves
 * one place up or down among the terminals under its heading on its canvas; a tab one place among the tabs of its
 * kind, pinned or not. The pure functions say what the new order is, or null where there is nowhere to go; the two
 * actions write it by the change a drop writes.
 */

/** The order of a canvas's terminals after one of them moved one place (`by`) under its heading, or null where it is first or last there, or not there. */
export function orderAfterStep(layout: Layout, terminalOrder: readonly string[], sessionId: string, by: 1 | -1): string[] | null {
  const group = listGroups(layout, terminalOrder).find((g) => g.nodes.some((node) => node.sessionId === sessionId));
  if (!group) return null;
  const at = group.nodes.findIndex((node) => node.sessionId === sessionId);
  const beside = group.nodes[at + by];
  if (!beside) return null;
  return orderAfterDrop(listOrder(layout, terminalOrder), sessionId, beside.sessionId, by === 1);
}

/**
 * The `order` a tab takes to move one place (`by`) among the tabs of its kind, or null where it is the first or the
 * last of them. `canvases` are the tabs as they stand. Between the tab passed and the one beyond it, so that no
 * other tab needs to change.
 */
export function tabOrderAfterStep(canvases: readonly Canvas[], canvasId: string, by: 1 | -1): number | null {
  const at = canvases.findIndex((canvas) => canvas.id === canvasId);
  const moved = canvases[at];
  const passed = canvases[at + by];
  if (!moved || !passed || passed.pinned !== moved.pinned) return null;
  const beyond = canvases[at + 2 * by];
  return beyond && beyond.pinned === moved.pinned ? (passed.order + beyond.order) / 2 : passed.order + by;
}

const said = (what: string) => (error: unknown) => {
  if (!isSuperseded(error)) useApp.getState().setNotice(`${what}: ${(error as Error).message}`);
};

/** Writes a canvas's terminals in the order given (empty: reading order again). A failure is said in the notice. */
export function arrangeTerminals(canvasId: string, terminalOrder: string[]): void {
  void api.updateCanvas(canvasId, { terminalOrder }).catch(said('Could not change the order of the terminals'));
}

/** Gives a canvas's tab another place among the tabs. */
export function placeTab(canvasId: string, order: number): void {
  void api.updateCanvas(canvasId, { order }).catch(said('Could not move the canvas'));
}
