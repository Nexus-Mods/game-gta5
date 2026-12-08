import { readFileSync } from "node:fs";
import path from "node:path";

import { log, type types, util } from "@nexusmods/vortex-api";

import OIV from "../oiv";
import type { Edition } from "./edition";
import { gameById } from "./games";
import type { NameMap } from "./nameMap";
import { runsThroughArchive } from "./paths";

/** name maps keyed by edition */
const nameMaps: Partial<Record<Edition, NameMap>> = {};

// read on first use: the files are large and only the installer needs them
export function getNameMap(edition: Edition): NameMap {
  nameMaps[edition] ??= JSON.parse(readFileSync(path.join(__dirname, `namemap-${edition}.json`), { encoding: "utf-8" }));
  return nameMaps[edition];
}

const lowerExt = (filePath: string) => path.extname(filePath).toLowerCase();

/** Mod folders inside the merged content folder are named after the mod id, without separators. */
export function sanitize(input: string): string {
  return input.replace(/[._\- ]/g, "");
}

function isLatin1(input: string): boolean {
  for (let i = 0; i < input.length; ++i) {
    if (input.charCodeAt(i) > 255) {
      return false;
    }
  }
  return true;
}

/** Merges OIV packages and files placed inside a game archive; everything else deploys as it is. */
export function mergeTest(game: types.IGame): types.IMergeFilter | undefined {
  if (gameById(game.id) === undefined) {
    return undefined;
  }
  return {
    baseFiles: () => [{ in: path.join(__dirname, "assembly.xml"), out: "assembly.xml" }],
    filter: (filePath) => lowerExt(filePath) === ".oiv" || runsThroughArchive(filePath),
  };
}

/** Adds one deployed file of the default mod type to the merged assembly.xml. */
export async function merge(filePath: string, mergeDir: string): Promise<void> {
  const mergePath = path.join(mergeDir, "assembly.xml");
  const oiv = await OIV.fromFile(mergePath, { rpfVersion: "RPF7" });
  if (lowerExt(filePath) === ".oiv") {
    const modName = path.basename(filePath);
    const tempPath = path.join(mergeDir, modName);
    const sZip = new util.SevenZip();
    await sZip.extractFull(
      filePath,
      tempPath,
      { ssc: false },
      (): null => null,
      (): Promise<never> => Promise.reject(new util.ProcessCanceled("oiv password protected?")),
    );
    await oiv.merge(tempPath, path.join(modName, "content"));
  } else {
    if (!isLatin1(filePath)) {
      log("warn", "File not merged: its path is not Latin-1", filePath);
      return;
    }
    const relPath = path.relative(path.dirname(mergeDir), filePath);
    const split = relPath.split(path.sep);
    split[0] = sanitize(split[0]);
    const rpfIdx = split.findIndex((seg, idx) => idx > 0 && lowerExt(seg) === ".rpf");
    if (rpfIdx === -1) {
      log("warn", "File not merged: its path doesn't lead into a game archive", relPath);
      return;
    }
    const rpfName = split.slice(1, rpfIdx + 1).join(path.sep);
    oiv.addFile(split.join(path.sep), split.slice(rpfIdx + 1).join(path.sep), rpfName);
  }
  await oiv.save(mergePath);
}
