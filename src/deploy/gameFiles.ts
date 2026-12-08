import { type FileHandle, open, readFile, stat } from "node:fs/promises";
import * as path from "node:path";

import type { IArchiveKeys } from "../rpf/crypto";
import { extractFile, findEntry, type IRpfArchive, openNested, readArchive } from "../rpf/reader";
import { ifExists } from "../shared/errors";
import { isArchiveName, segmentsOf } from "../shared/paths";
import type { IPlanSources } from "./planner";

/** Loads the archive keys the first time an encrypted archive is read. */
export type KeysProvider = () => Promise<IArchiveKeys | undefined>;

/** Whether the game folder has an archive at a game-relative path. */
export function archiveExistsIn(gamePath: string): (archivePath: string) => Promise<boolean> {
  return async (archivePath) => (await ifExists(stat(path.join(gamePath, ...segmentsOf(archivePath)))))?.isFile() === true;
}

/**
 * Plan sources backed by the game folder and the merged content folder. Archives, nested ones included, stay open
 * until `close`, so a deployment reads each table of contents once.
 */
export async function openGameFiles(
  gamePath: string,
  contentDir: string,
  keys: KeysProvider,
): Promise<IPlanSources & { close(): Promise<void> }> {
  const handles: FileHandle[] = [];
  /** keyed by lower-case game-relative path of the archive, nested ones joined with `/`; undefined when missing */
  const archives = new Map<string, Promise<{ file: FileHandle; archive: IRpfArchive } | undefined>>();

  const rootArchive = (archivePath: string) => {
    const key = archivePath.toLowerCase();
    if (!archives.has(key)) {
      archives.set(
        key,
        (async () => {
          const segments = segmentsOf(archivePath);
          const file = await ifExists(open(path.join(gamePath, ...segments), "r"));
          if (file === undefined) return undefined;
          handles.push(file);
          return { file, archive: await readArchive(file, { name: segments.at(-1), keys: await keys() }) };
        })(),
      );
    }
    return archives.get(key);
  };

  const nestedArchive = (parentKey: string, parent: { file: FileHandle; archive: IRpfArchive }, innerPath: string) => {
    const key = `${parentKey}/${innerPath}`.toLowerCase();
    if (!archives.has(key)) {
      const entry = findEntry(parent.archive, innerPath);
      archives.set(
        key,
        entry?.kind === "binary"
          ? openNested(parent.file, parent.archive, entry).then((archive) => ({ file: parent.file, archive }))
          : Promise.resolve(undefined),
      );
    }
    return archives.get(key);
  };

  return {
    readSource: async (source) => new Uint8Array(await readFile(path.join(contentDir, ...segmentsOf(source)))),
    readOriginal: async (archivePath, innerPath) => {
      if (archivePath === undefined) {
        const content = await ifExists(readFile(path.join(gamePath, ...segmentsOf(innerPath))));
        return content === undefined ? undefined : new Uint8Array(content);
      }
      let current = await rootArchive(archivePath);
      let currentKey = archivePath;
      const segments = segmentsOf(innerPath);
      let start = 0;
      for (let i = 0; i < segments.length - 1 && current !== undefined; i++) {
        if (isArchiveName(segments[i])) {
          const nestedPath = segments.slice(start, i + 1).join("/");
          current = await nestedArchive(currentKey, current, nestedPath);
          currentKey = `${currentKey}/${nestedPath}`;
          start = i + 1;
        }
      }
      const entry = current === undefined ? undefined : findEntry(current.archive, segments.slice(start).join("/"));
      return entry?.kind === "binary" ? extractFile(current.file, current.archive, entry) : undefined;
    },
    close: async () => {
      await Promise.all(handles.splice(0).map((handle) => handle.close()));
      archives.clear();
    },
  };
}
