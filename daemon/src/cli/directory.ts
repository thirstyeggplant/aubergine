import { JoinCode, PlainName, joinAddressProblem, joinAsk, joinedEntry, showControl } from '@aubergine/shared';
import type { DirectoryJoiner } from '../directory-join';
import { UsageError } from './commands';

/**
 * `aubergine directory join`: asks a directory to list this server, with a code someone who keeps that directory
 * gave. One request, made by this command when the owner runs it: the running server makes none, and nothing asks
 * again. It writes no file: what the directory answers with (what to write under `access.directories`, so that the
 * people it vouches for can link without a code) is printed for the owner to write by hand, or not.
 */

export interface DirectoryCommand {
  action: 'join';
  where: string;
  code: string;
  /** What the server is called in the directory; the computer's name where none is given. */
  name: string | null;
  /** Which of the server's outside addresses is listed, where it has several. */
  address: string | null;
}

export function parseDirectoryCommand(words: readonly string[]): DirectoryCommand {
  const [action, ...rest] = words;
  if (action !== 'join') throw new UsageError('Usage: aubergine directory join <address> --code <code> [--name <what it is called there>] [--address <outside address>]');
  let where: string | null = null;
  let code: string | null = null;
  let name: string | null = null;
  let address: string | null = null;
  for (let index = 0; index < rest.length; index += 1) {
    const word = rest[index] as string;
    const option = ['--code', '--name', '--address'].find((one) => word === one || word.startsWith(`${one}=`));
    if (option === undefined) {
      if (word.startsWith('--')) throw new UsageError(`directory join does not know ${word}`);
      if (where !== null) throw new UsageError('directory join takes one address');
      where = word;
      continue;
    }
    const value = word === option ? rest[(index += 1)] : word.slice(option.length + 1);
    if (value === undefined || value.trim() === '' || value.startsWith('--')) throw new UsageError(`${option} needs a value`);
    if (option === '--code') code = value.trim();
    else if (option === '--name') name = value.trim();
    else address = value.trim();
  }
  if (where === null) throw new UsageError('directory join needs the address the directory gave for joining');
  const checked = joinAddressProblem(where);
  if (!checked.ok) throw new UsageError(checked.problem);
  if (code === null) throw new UsageError('directory join needs --code <code>: the code made in the directory for this server');
  if (!JoinCode.safeParse(code).success) throw new UsageError('That is not a code a directory gives: 20 to 128 letters, digits, - and _.');
  if (name !== null && !PlainName.max(80).safeParse(name).success) throw new UsageError('--name needs one line of plain text, at most 80 characters.');
  return { action: 'join', where: checked.address, code, name, address };
}

export interface DirectoryCommandDependencies {
  joiner: DirectoryJoiner;
  /** The outside addresses in the settings file, as the server takes them when it starts. */
  addresses: () => Promise<string[]>;
  /** What the server is called where no name is given. */
  computerName: () => string;
  print: (text: string) => void;
}

/** Runs it; answers the exit code: 0 listed, 1 not listed. */
export async function runDirectoryCommand(command: DirectoryCommand, deps: DirectoryCommandDependencies): Promise<number> {
  const addresses = await deps.addresses();
  if (addresses.length === 0) {
    deps.print('This server has no outside address, so there is nothing a directory could list. Write one under access.addresses in config.json first (aubergine settings path says where the file is), and start the server again.');
    return 1;
  }
  if (command.address !== null && !addresses.includes(command.address)) {
    deps.print(`${showControl(command.address)} is not one of this server’s outside addresses. They are: ${addresses.join(', ')}.`);
    return 1;
  }
  if (command.address === null && addresses.length > 1) {
    deps.print(`This server has several outside addresses. Say which one is listed with --address: ${addresses.join(', ')}.`);
    return 1;
  }
  const address = command.address ?? (addresses[0] as string);
  const label = command.name ?? deps.computerName();
  const ask = joinAsk(command.code, { label, address });
  if (ask === null) {
    deps.print(`“${showControl(label)}” cannot be what the server is called there. Give one line of plain text with --name.`);
    return 1;
  }
  const host = new URL(command.where).host;
  const result = await deps.joiner.join(command.where, ask);
  if (result.kind !== 'joined') {
    const why: Record<Exclude<typeof result.kind, 'joined'>, string> = {
      'not-taken': `${host} did not take that code. A code works once and for a short time: ask for a new one where the directory is kept.`,
      'not-allowed': `${host} will not list ${address} with that code. The code is not used up: ask whoever keeps the directory.`,
      'listed-already': `${host} lists a server at ${address} already. Nothing was changed.`,
      limited: `${host} is asked too often just now.${result.kind === 'limited' && result.retryAfterSeconds !== null ? ` Try again in ${result.retryAfterSeconds} s.` : ' Try again later.'}`,
      refused: 'That is not an address a request is made to.',
      'timed-out': `${host} did not answer in time. Nothing is known of whether it listed this server: look in the directory before trying again.`,
      failed: `${host} could not be reached.`,
      'not-understood': `${host} answered something this version does not understand${result.kind === 'not-understood' ? ` (${result.status})` : ''}. Is that the address for joining?`,
    };
    deps.print(why[result.kind]);
    return 1;
  }
  const { organization, directory } = result.joined;
  deps.print(`Listed: “${showControl(label)}” at ${address}, under “${showControl(organization)}” in the directory at ${host}.`);
  deps.print('Being listed lets nobody in. The people who read that directory now see this server’s name and address; each still needs a code made here.');
  deps.print('');
  deps.print('To let the people that directory vouches for link without a code, add this to access.directories in config.json, by hand, and start the server again:');
  deps.print('');
  deps.print(`  ${joinedEntry(directory)}`);
  deps.print('');
  deps.print('Whoever holds that directory’s key can then let anyone in here, to look and change nothing. With "owner" in place of "watcher" they could do everything, with a shell on this computer. The page they link from must be under access.pages too.');
  deps.print('Taking this server out of the directory is done where the directory is kept.');
  return 0;
}
