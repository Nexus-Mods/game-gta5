import * as path from "node:path";

import { isDocument, runsThroughArchive, segmentsOf } from "./paths";

/** Game files a replacer can target, keyed by file name; a name can live in several archives. */
export type NameMap = Record<string, readonly string[]>;

export interface IReplacerTarget {
  readonly source: string;
  /** the archive paths the file could go to; more than one needs the user's choice */
  readonly destination: readonly string[];
}

const nativePath = (archivePath: string) => path.join(...segmentsOf(archivePath));

/** update.rpf and update2.rpf in the update folder, which hold the game folders the base archives hold */
export const isUpdateArchive = (archiveName: string) => /^update\d*\.rpf$/i.test(archiveName);

/** The game folder a base archive holds: x64?.rpf holds x64, common.rpf holds common. */
export function baseArchiveFolder(archiveName: string): string | undefined {
  if (/^x64[a-z]\.rpf$/i.test(archiveName)) return "x64";
  return /^common\.rpf$/i.test(archiveName) ? "common" : undefined;
}

/** Where the game loads a file of an update or base archive from, lower-case; undefined for other archives. */
function loadedPathOf(archivePath: string): { readonly fromUpdate: boolean; readonly gamePath: string } | undefined {
  const [first = "", second = "", ...rest] = segmentsOf(archivePath.toLowerCase());
  if (first === "update" && isUpdateArchive(second)) return { fromUpdate: true, gamePath: rest.join("/") };
  const folder = baseArchiveFolder(first);
  return folder === undefined ? undefined : { fromUpdate: false, gamePath: [folder, second, ...rest].join("/") };
}

/** A file name's archive paths, without the base archive copies an update archive overrides. */
export function withoutOverriddenCopies(archivePaths: readonly string[]): string[] {
  const loaded = archivePaths.map(loadedPathOf);
  const updated = new Set(loaded.filter((loadedPath) => loadedPath?.fromUpdate).map((loadedPath) => loadedPath.gamePath));
  return archivePaths.filter((_, i) => loaded[i] === undefined || loaded[i].fromUpdate || !updated.has(loaded[i].gamePath));
}

/**
 * Where a replacer's files go: known game file names to the archive paths they live at, and files whose own path
 * already runs through a game archive to that path. Other game files are unplaced; documentation is ignored.
 */
export function replacerTargets(files: readonly string[], nameMap: NameMap): { targets: IReplacerTarget[]; unplaced: string[] } {
  const targets: IReplacerTarget[] = [];
  const unplaced: string[] = [];
  for (const file of files) {
    // the map's keys are lower-case
    const known = nameMap[path.basename(file).toLowerCase()];
    if (known !== undefined) {
      targets.push({ source: file, destination: known.map(nativePath) });
    } else if (runsThroughArchive(file)) {
      targets.push({ source: file, destination: [file] });
    } else if (!isDocument(file)) {
      unplaced.push(file);
    }
  }
  return { targets, unplaced };
}
