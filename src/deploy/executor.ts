import type { Stats } from "node:fs";
import { type FileHandle, copyFile, mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import * as path from "node:path";

import { sha256Hex } from "../rpf/crypto";
import { readArchive } from "../rpf/reader";
import { rebuildArchive } from "../rpf/writer";
import { ifExists } from "../shared/errors";
import { DLCPACKS_PATH, segmentsOf, toSlashes } from "../shared/paths";
import { buildPackList } from "./dlclist";
import type { KeysProvider } from "./gameFiles";
import { GAME_DLCLIST_PATH, type IArchiveChangeSet, type IDeployPlan } from "./planner";

/** Where the record of files Vortex wrote lives, game-relative. */
export const RECORD_PATH = "mods/vortex-deployment.json";
const BACKUP_DIR = "mods/.vortex-backup";
const LOOSE_DLCLIST_PATH = `newmods/${GAME_DLCLIST_PATH}`;
const DEPLOYED_PACKS_DIR = toSlashes(DLCPACKS_PATH);
const VANILLA_PACKS_DIR = "update/x64/dlcpacks";
const RECORD_VERSION = 1;

interface IRecordedFile {
  readonly size: number;
  readonly mtimeMs: number;
  /** for archive copies: what they were built from */
  readonly inputHash?: string;
}

interface IDeployRecord {
  readonly version: number;
  /** keyed by game-relative path with `/` */
  readonly files: Record<string, IRecordedFile>;
  /** files Vortex moved aside before replacing them: game-relative path -> backup path */
  readonly backups: Record<string, string>;
}

export interface IExecuteOptions {
  readonly gamePath: string;
  /** the merged content folder the plan's sources are relative to */
  readonly contentDir: string;
  readonly keys: KeysProvider;
  /** the game's own dlclist.xml, read only when there are packs to add to it; undefined when it can't be read */
  readonly gameDlcList: () => Promise<string | undefined>;
  /** asked before Vortex replaces a file it did not make; true backs the file up and continues */
  readonly confirmReplace: (gameRelativePath: string) => Promise<boolean>;
}

export interface IDeployResult {
  readonly built: string[];
  readonly unchanged: string[];
  readonly removed: string[];
  /** pack names left out of the dlclist because the game cannot address them */
  readonly skippedPacks: string[];
}

/** The user declined replacing a file Vortex did not make. */
export class DeploymentCanceled extends Error {
  constructor(readonly gameRelativePath: string) {
    super(`deployment canceled: ${gameRelativePath} was not made by Vortex`);
    this.name = "DeploymentCanceled";
  }
}

const absolute = (gamePath: string, gameRelativePath: string) => path.join(gamePath, ...segmentsOf(gameRelativePath));
const statOf = (filePath: string) => ifExists(stat(filePath));

/** Whether the file on disk is the one the record says Vortex wrote. */
const isRecorded = (recorded: IRecordedFile | undefined, existing: Stats | undefined) =>
  recorded !== undefined && existing?.size === recorded.size && existing.mtimeMs === recorded.mtimeMs;

async function loadRecord(gamePath: string): Promise<IDeployRecord> {
  const content = await ifExists(readFile(absolute(gamePath, RECORD_PATH), "utf8"));
  const record = content === undefined ? undefined : (JSON.parse(content) as IDeployRecord);
  return record?.version === RECORD_VERSION ? record : { version: RECORD_VERSION, files: {}, backups: {} };
}

async function saveRecord(gamePath: string, record: IDeployRecord): Promise<void> {
  const recordPath = absolute(gamePath, RECORD_PATH);
  if (Object.keys(record.files).length === 0 && Object.keys(record.backups).length === 0) {
    await rm(recordPath, { force: true });
    return;
  }
  await mkdir(path.dirname(recordPath), { recursive: true });
  await writeFile(recordPath, JSON.stringify(record, undefined, 2));
}

async function inputHash(gamePath: string, changeSet: IArchiveChangeSet): Promise<string> {
  const source = changeSet.create ? undefined : await statOf(absolute(gamePath, changeSet.path));
  return sha256Hex(
    JSON.stringify({
      format: RECORD_VERSION,
      source: source === undefined ? null : [source.size, source.mtimeMs],
      put: [...changeSet.put].map(([key, content]) => [key, sha256Hex(content)]).sort(),
      remove: [...changeSet.remove].sort(),
    }),
  );
}

/** Deployed pack folders holding a dlc.rpf, minus those the game itself ships. */
async function deployedPacks(gamePath: string): Promise<string[]> {
  const [deployed, vanilla] = await Promise.all([
    ifExists(readdir(absolute(gamePath, DEPLOYED_PACKS_DIR))),
    ifExists(readdir(absolute(gamePath, VANILLA_PACKS_DIR))),
  ]);
  const vanillaNames = new Set((vanilla ?? []).map((name) => name.toLowerCase()));
  const candidates = (deployed ?? []).filter((name) => !vanillaNames.has(name.toLowerCase())).sort();
  const hasPack = await Promise.all(
    candidates.map(async (name) => (await statOf(path.join(absolute(gamePath, DEPLOYED_PACKS_DIR), name, "dlc.rpf")))?.isFile() === true),
  );
  return candidates.filter((_, i) => hasPack[i]);
}

/**
 * Writes what a deployment plan needs into the game folder: archive copies under `mods\`, content-level files, loose
 * edits under `mods\` and the `newmods\` dlclist. Copies whose inputs haven't changed are left alone, and files a
 * previous run made that this one doesn't need are removed. Only files in the record are replaced without asking.
 */
export async function executeDeployment(plan: IDeployPlan, options: IExecuteOptions): Promise<IDeployResult> {
  const { gamePath } = options;
  const previous = await loadRecord(gamePath);
  const files: Record<string, IRecordedFile> = {};
  const backups: Record<string, string> = { ...previous.backups };
  const result: IDeployResult = { built: [], unchanged: [], removed: [], skippedPacks: [] };

  /** makes room for `target`: fine if Vortex made it, else asks and moves it aside */
  async function claim(target: string, existing: Stats | undefined): Promise<void> {
    if (existing === undefined || isRecorded(previous.files[target], existing)) {
      return;
    }
    if (!(await options.confirmReplace(target))) {
      throw new DeploymentCanceled(target);
    }
    const backup = `${BACKUP_DIR}/${target}`;
    await mkdir(path.dirname(absolute(gamePath, backup)), { recursive: true });
    await rm(absolute(gamePath, backup), { force: true });
    await rename(absolute(gamePath, target), absolute(gamePath, backup));
    backups[target] = backup;
  }

  /** claims `target`, writes it with `write` and records it */
  async function place(target: string, write: (filePath: string) => Promise<void>, inputHashValue?: string): Promise<void> {
    const filePath = absolute(gamePath, target);
    await claim(target, await statOf(filePath));
    await mkdir(path.dirname(filePath), { recursive: true });
    await write(filePath);
    const written = await stat(filePath);
    files[target] = { size: written.size, mtimeMs: written.mtimeMs, inputHash: inputHashValue };
  }

  async function rebuild(changeSet: IArchiveChangeSet, filePath: string): Promise<void> {
    const temporary = `${filePath}.tmp`;
    let source: FileHandle | undefined;
    try {
      source = changeSet.create ? undefined : await open(absolute(gamePath, changeSet.path), "r");
      const archive =
        source === undefined
          ? undefined
          : await readArchive(source, { name: path.basename(changeSet.path), keys: await options.keys() });
      await rebuildArchive(source, archive, { put: changeSet.put, remove: changeSet.remove }, temporary);
    } finally {
      await source?.close();
    }
    await rename(temporary, filePath);
  }

  let finished = false;
  try {
    for (const changeSet of plan.archives) {
      const target = `mods/${changeSet.path}`;
      const hash = await inputHash(gamePath, changeSet);
      const recorded = previous.files[target];
      if (recorded?.inputHash === hash && isRecorded(recorded, await statOf(absolute(gamePath, target)))) {
        files[target] = recorded;
        result.unchanged.push(target);
        continue;
      }
      await place(target, (filePath) => rebuild(changeSet, filePath), hash);
      result.built.push(target);
    }

    for (const copy of plan.looseCopies) {
      await place(copy.target, (filePath) => copyFile(path.join(options.contentDir, ...segmentsOf(copy.source)), filePath));
    }
    for (const write of plan.looseWrites) {
      await place(`mods/${write.target}`, (filePath) => writeFile(filePath, write.content));
    }

    const packs = [...plan.dlcPacks, ...(await deployedPacks(gamePath))];
    if (packs.length > 0) {
      const gameList = await options.gameDlcList();
      if (gameList === undefined) {
        throw new Error("the game's own dlclist.xml can't be read");
      }
      const { xml, skipped } = buildPackList(gameList, packs);
      result.skippedPacks.push(...skipped);
      await place(LOOSE_DLCLIST_PATH, (filePath) => writeFile(filePath, xml));
    }
    finished = true;
  } finally {
    const unused = Object.keys(previous.files).filter((recordedPath) => files[recordedPath] === undefined);
    for (const target of unused) {
      if (!finished) {
        // an interrupted run keeps what earlier runs made
        files[target] = previous.files[target];
        continue;
      }
      await rm(absolute(gamePath, target), { force: true });
      result.removed.push(target);
      if (backups[target] !== undefined) {
        await rename(absolute(gamePath, backups[target]), absolute(gamePath, target));
        delete backups[target];
      }
    }
    await saveRecord(gamePath, { version: RECORD_VERSION, files, backups });
  }
  return result;
}

/** Removes every file Vortex wrote and puts back the files it moved aside. */
export async function purgeDeployment(gamePath: string): Promise<string[]> {
  const record = await loadRecord(gamePath);
  const removed: string[] = [];
  for (const target of Object.keys(record.files)) {
    await rm(absolute(gamePath, target), { force: true });
    removed.push(target);
  }
  for (const [target, backup] of Object.entries(record.backups)) {
    await mkdir(path.dirname(absolute(gamePath, target)), { recursive: true });
    await rename(absolute(gamePath, backup), absolute(gamePath, target));
  }
  await saveRecord(gamePath, { version: RECORD_VERSION, files: {}, backups: {} });
  return removed;
}
