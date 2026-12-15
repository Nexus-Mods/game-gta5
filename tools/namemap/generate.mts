// Regenerates assets/namemap-<edition>.json from a game install: every file in the archives replacers target,
// keyed by lower-case file name, valued by the archive paths it lives at.
// usage: pnpm exec tsx tools/namemap/generate.mts <legacy|enhanced> <game folder>
import { open, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";

import type { IRpfDirectory } from "../../src/rpf/format";
import { loadArchiveKeys } from "../../src/rpf/keyStore";
import { type IRpfArchive, openNested, readArchive } from "../../src/rpf/reader";
import { Edition } from "../../src/shared/edition";
import { GAMES } from "../../src/shared/games";
import { baseArchiveFolder, isUpdateArchive, withoutOverriddenCopies } from "../../src/shared/nameMap";

const [editionArg, gamePath] = process.argv.slice(2);
const edition = Object.values(Edition).find((candidate) => candidate === editionArg);
if (edition === undefined || gamePath === undefined) {
  throw new Error("usage: generate.mts <legacy|enhanced> <game folder>");
}

/** The archives in a game folder that match, game-relative and sorted. */
const archivesIn = async (folder: string, matches: (archiveName: string) => boolean) =>
  (await readdir(path.join(gamePath, folder)))
    .filter(matches)
    .sort()
    .map((archiveName) => path.posix.join(folder, archiveName));

/** The archives the replacer maps into, game-relative: the update and base archives, one DLC pack and the script sounds. */
const ARCHIVES = [
  ...(await archivesIn("update", isUpdateArchive)),
  "update/x64/dlcpacks/mpheist/dlc.rpf",
  ...(await archivesIn(".", (archiveName) => baseArchiveFolder(archiveName) !== undefined)),
  "x64/audio/sfx/SCRIPT.rpf",
];

const keys = await loadArchiveKeys({
  exePath: path.join(gamePath, GAMES[edition].exe),
  cacheDir: path.join(tmpdir(), "gta5-archive-keys"),
});

/** archive paths keyed by lower-case file name */
const nameMap: Record<string, string[]> = {};
let fileCount = 0;

for (const archivePath of ARCHIVES) {
  const file = await open(path.join(gamePath, ...archivePath.split("/")), "r");
  try {
    const walk = async (archive: IRpfArchive, prefix: string, directory: IRpfDirectory): Promise<void> => {
      for (const entry of directory.children) {
        const entryPath = `${prefix}\\${entry.name}`;
        if (entry.kind === "directory") {
          await walk(archive, entryPath, entry);
        } else if (entry.name.toLowerCase().endsWith(".rpf")) {
          const nested = await openNested(file, archive, entry);
          await walk(nested, entryPath, nested.root);
        } else {
          (nameMap[entry.name.toLowerCase()] ??= []).push(entryPath);
          fileCount++;
        }
      }
    };
    const archive = await readArchive(file, { name: path.basename(archivePath), keys });
    await walk(archive, archivePath.split("/").join("\\"), archive.root);
  } finally {
    await file.close();
  }
}

const sorted = Object.fromEntries(
  Object.entries(nameMap)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, archivePaths]) => [name, withoutOverriddenCopies(archivePaths)]),
);
const outPath = path.join(import.meta.dirname, "..", "..", "assets", `namemap-${edition}.json`);
await writeFile(outPath, JSON.stringify(sorted));
console.log(`${outPath}: ${Object.keys(sorted).length} names, ${fileCount} files`);
