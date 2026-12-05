import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DocumentDetail, Id } from '@aubergine/shared';

/**
 * Where documents are kept. They are not state: the state holds nothing of them. Callers know only this interface,
 * so documents can move from files to a database without touching them.
 */
export interface DocumentStore {
  /** Every document kept, in no order. One that cannot be read is left out. */
  all(): Promise<DocumentDetail[]>;
  /** Keeps one. Rejects when it could not be written. */
  add(document: DocumentDetail): Promise<void>;
  /** Removes one. Nothing happens for one that is not there. */
  remove(id: string): Promise<void>;
}

/** Keeps documents in memory. For tests, and for a server started without a data folder. */
export class MemoryDocumentStore implements DocumentStore {
  readonly kept = new Map<string, DocumentDetail>();
  async all(): Promise<DocumentDetail[]> {
    return [...this.kept.values()];
  }
  async add(document: DocumentDetail): Promise<void> {
    this.kept.set(document.id, document);
  }
  async remove(id: string): Promise<void> {
    this.kept.delete(id);
  }
}

export const DOCUMENTS_FOLDER = 'documents';
/** A file larger than this is not one this server wrote: a document's text is bounded, and so is what is around it. */
const FILE_MAX_BYTES = 4 * 1024 * 1024;

/**
 * One JSON file for each document, `documents/<id>.json` in the data folder, which only its owner can read. The name
 * of a file is the document's ID, checked as an ID: nothing a caller wrote is part of a path. Only regular files
 * directly in the folder are read, and no link is followed.
 */
export class FolderDocumentStore implements DocumentStore {
  readonly folder: string;

  constructor(
    dir: string,
    private readonly onProblem: (message: string) => void = () => {},
  ) {
    this.folder = path.join(dir, DOCUMENTS_FOLDER);
  }

  private fileOf(id: string): string {
    return path.join(this.folder, `${Id.parse(id)}.json`);
  }

  async all(): Promise<DocumentDetail[]> {
    const names = await readdir(this.folder).catch(() => [] as string[]);
    const documents: DocumentDetail[] = [];
    for (const name of names.sort()) {
      if (!name.endsWith('.json') || !Id.safeParse(name.slice(0, -'.json'.length)).success) continue;
      const file = path.join(this.folder, name);
      try {
        const found = await lstat(file);
        if (!found.isFile() || found.size > FILE_MAX_BYTES) throw new Error('not a file this server wrote');
        const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
        try {
          const document = DocumentDetail.parse(JSON.parse(await handle.readFile('utf8')));
          if (`${document.id}.json` !== name) throw new Error('its name is not its ID');
          documents.push(document);
        } finally {
          await handle.close();
        }
      } catch {
        this.onProblem(`A file among the documents could not be read as one and is left out: ${name}`);
      }
    }
    return documents;
  }

  async add(document: DocumentDetail): Promise<void> {
    await mkdir(this.folder, { recursive: true, mode: 0o700 });
    const file = this.fileOf(document.id);
    // Written beside its place and moved there, so that a file is whole or not there.
    const beside = `${file}.writing`;
    await writeFile(beside, JSON.stringify(DocumentDetail.parse(document)), { mode: 0o600, flag: 'wx' });
    await rename(beside, file);
  }

  async remove(id: string): Promise<void> {
    await rm(this.fileOf(id), { force: true });
  }
}
