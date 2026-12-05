/**
 * Said once in place of the controls of a surface that is the owner's alone, on a page that only looks at the server
 * shown (`useWatching`): one sentence, and nothing to press. It is for the page's clarity; the server is what refuses.
 */
export function WatchingNote({ what, testid = 'watching-note' }: { /** What is left out, as the end of the sentence: "deciding on what waits here". */ what: string; testid?: string }) {
  return (
    <p className="sheet-note" role="note" data-testid={testid}>
      Watching: {what} is the owner’s.
    </p>
  );
}
