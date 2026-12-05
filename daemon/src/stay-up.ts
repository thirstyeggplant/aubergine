/** The two events of a process that end it when nobody listens: only what `stayUp` needs of one. */
export interface Faulting {
  on(event: 'uncaughtException', listener: (error: unknown) => void): unknown;
  on(event: 'unhandledRejection', listener: (reason: unknown) => void): unknown;
  off(event: 'uncaughtException' | 'unhandledRejection', listener: (error: unknown) => void): unknown;
}

/** What is said of an error that nothing caught, in full, so that it can be found and fixed. */
function wordsOf(error: unknown): string {
  if (error instanceof Error) return error.stack ?? `${error.name}: ${error.message}`;
  try {
    return typeof error === 'string' ? error : JSON.stringify(error);
  } catch {
    return String(error);
  }
}

/**
 * Keeps the server running when an error reaches the top that nothing caught: a promise nobody waited for that
 * failed, or something thrown inside a timer or a socket's callback. By itself Node ends the process on either, and
 * with it every viewer, stream and timer, until someone starts the server again, for the sake of one request or one
 * terminal that went wrong. The error is said in full instead, and the server goes on: the shells are tmux's, and
 * the state changes only through whole events, so there is nothing half done to protect by stopping.
 *
 * Switched on once the server listens: a failure to start still ends the process, as it should. Returns what
 * switches it off again.
 */
export function stayUp(say: (line: string) => void = (line) => console.error(line), target: Faulting = process): () => void {
  const said = (what: string) => (error: unknown) => {
    try {
      say(`${new Date().toISOString()} ${what}; the server goes on.\n${wordsOf(error)}`);
    } catch {
      // Not being able to say it is no reason to stop either.
    }
  };
  const thrown = said('An error was not caught');
  const rejected = said('A promise failed and nothing was waiting for it');
  target.on('uncaughtException', thrown);
  target.on('unhandledRejection', rejected);
  return () => {
    target.off('uncaughtException', thrown);
    target.off('unhandledRejection', rejected);
  };
}
