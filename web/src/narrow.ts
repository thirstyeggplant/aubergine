import { useSyncExternalStore } from 'react';

/**
 * A phone's width: a window narrower than this is laid out as one column. The side panel, the details and the
 * columns of the focus view each take the whole width when open, one over the other, and a page's columns stand one
 * under another. The stylesheets say the same number in the one media query they have for it, `(width < 640px)`
 * (a test holds the two together); the little that cannot be said there asks `narrowPage`. It is about the window,
 * not the canvas: the bar over the canvas has its own measure of the room it has.
 */
export const NARROW_PAGE = 640;

/** The media query the stylesheets use for a phone's width, and the one that is listened to here. */
export const NARROW_PAGE_QUERY = `(width < ${NARROW_PAGE}px)`;

/** Whether the window is a phone's width now. Where that cannot be asked, it is not. */
export function narrowPage(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW_PAGE_QUERY).matches;
}

function subscribe(listener: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(NARROW_PAGE_QUERY);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}

/** The same, kept up to date while the window is resized or a phone is turned. */
export function useNarrowPage(): boolean {
  return useSyncExternalStore(subscribe, narrowPage, () => false);
}
