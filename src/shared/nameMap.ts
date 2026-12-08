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
