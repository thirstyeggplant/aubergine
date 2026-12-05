import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { stayUp } from './stay-up';

describe('an error that nothing caught', () => {
  it('is said in full, with what kind it was', () => {
    const target = new EventEmitter();
    const lines: string[] = [];
    stayUp((line) => lines.push(line), target);
    target.emit('uncaughtException', new Error('thrown in a callback'));
    target.emit('unhandledRejection', new Error('nobody waited'));
    target.emit('unhandledRejection', { code: 'made-up' });
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('An error was not caught');
    expect(lines[0]).toContain('thrown in a callback');
    expect(lines[0]).toContain('stay-up.test.ts');
    expect(lines[1]).toContain('A promise failed');
    expect(lines[1]).toContain('nobody waited');
    expect(lines[2]).toContain('{"code":"made-up"}');
  });

  it('does not stop the server when it cannot be said', () => {
    const target = new EventEmitter();
    stayUp(() => {
      throw new Error('nowhere to write');
    }, target);
    expect(() => target.emit('uncaughtException', new Error('one'))).not.toThrow();
  });

  it('is no longer listened for once switched off', () => {
    const target = new EventEmitter();
    const stop = stayUp(() => {}, target);
    stop();
    expect(target.listenerCount('uncaughtException')).toBe(0);
    expect(target.listenerCount('unhandledRejection')).toBe(0);
  });

  it('leaves a real process running, where without it the process ends', async () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const tsx = createRequire(import.meta.url).resolve('tsx/cli');
    // A promise nobody waits for fails, and something is thrown in a timer; a moment later the process says it is still there.
    const run = (guarded: boolean): Promise<{ code: number | null; out: string }> =>
      new Promise((resolve) => {
        const script = `
          import { stayUp } from ${JSON.stringify(path.join(here, 'stay-up.ts'))};
          if (${String(guarded)}) stayUp(() => {});
          void Promise.reject(new Error('nobody waited'));
          setTimeout(() => { throw new Error('thrown in a timer'); }, 20);
          setTimeout(() => { console.log('still here'); process.exit(0); }, 300);
        `;
        const child = spawn(process.execPath, [tsx, '--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'ignore'] });
        let out = '';
        child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
        child.once('exit', (code) => resolve({ code, out }));
      });
    const [without, withIt] = await Promise.all([run(false), run(true)]);
    expect(without.out).not.toContain('still here');
    expect(without.code).not.toBe(0);
    expect(withIt.out).toContain('still here');
    expect(withIt.code).toBe(0);
  }, 30_000);
});
