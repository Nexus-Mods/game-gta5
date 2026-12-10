import { copyFile, mkdir, mkdtemp, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { extractFile, findEntry, readArchive } from "../rpf/reader";
import { exists, text } from "../testing/helpers";
import { DeploymentCanceled, executeDeployment, type IExecuteOptions, purgeDeployment } from "./executor";
import type { IArchiveChangeSet, IDeployPlan } from "./planner";

const fixturePath = path.join(__dirname, "..", "rpf", "__fixtures__", "codewalker-open.rpf");

function plan(overrides: Partial<IDeployPlan> = {}): IDeployPlan {
  return { archives: [], looseCopies: [], looseWrites: [], dlcPacks: [], problems: [], ...overrides };
}

function changeSet(archivePath: string, put: Record<string, string>, create = false): IArchiveChangeSet {
  return {
    path: archivePath,
    create,
    put: new Map(Object.entries(put).map(([key, value]) => [key, text(value)])),
    remove: new Set(),
  };
}

describe("executeDeployment", () => {
  let root: string;
  let gamePath: string;
  let contentDir: string;
  const at = (...segments: string[]) => path.join(gamePath, ...segments);

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "executor-"));
    gamePath = path.join(root, "game");
    contentDir = path.join(root, "content");
    await mkdir(at("update", "x64", "dlcpacks", "mpheist"), { recursive: true });
    await mkdir(path.join(contentDir, "mod1"), { recursive: true });
    await copyFile(fixturePath, at("update", "update.rpf"));
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  const gameDlcList = "<SMandatoryPacksData>\r\n\t<Paths>\r\n\t\t<Item>dlcpacks:/mpBusiness/</Item>\r\n\t</Paths>\r\n</SMandatoryPacksData>\r\n";

  const options = (confirmReplace: IExecuteOptions["confirmReplace"] = async () => true): IExecuteOptions => ({
    gamePath,
    contentDir,
    keys: async () => undefined,
    gameDlcList: async () => gameDlcList,
    confirmReplace,
  });

  async function readCopy(archivePath: string[], entryPath: string): Promise<string> {
    const file = await open(at("mods", ...archivePath), "r");
    try {
      const archive = await readArchive(file, { name: archivePath.at(-1) });
      return new TextDecoder().decode(await extractFile(file, archive, findEntry(archive, entryPath)));
    } finally {
      await file.close();
    }
  }

  it("builds a modified copy of a game archive in the mods folder", async () => {
    const result = await executeDeployment(plan({ archives: [changeSet("update/update.rpf", { "zeta.txt": "changed" })] }), options());

    expect(result.built).toEqual(["mods/update/update.rpf"]);
    expect(await readCopy(["update", "update.rpf"], "zeta.txt")).toBe("changed");
    expect(await readCopy(["update", "update.rpf"], "Alpha.txt")).toBe("first");
  });

  it("leaves a copy alone when its inputs are unchanged and rebuilds it when they change", async () => {
    await executeDeployment(plan({ archives: [changeSet("update/update.rpf", { "zeta.txt": "v1" })] }), options());
    const firstWrite = (await stat(at("mods", "update", "update.rpf"))).mtimeMs;

    const same = await executeDeployment(plan({ archives: [changeSet("update/update.rpf", { "zeta.txt": "v1" })] }), options());
    expect(same.unchanged).toEqual(["mods/update/update.rpf"]);
    expect((await stat(at("mods", "update", "update.rpf"))).mtimeMs).toBe(firstWrite);

    const changed = await executeDeployment(plan({ archives: [changeSet("update/update.rpf", { "zeta.txt": "v2" })] }), options());
    expect(changed.built).toEqual(["mods/update/update.rpf"]);
    expect(await readCopy(["update", "update.rpf"], "zeta.txt")).toBe("v2");
  });

  it("removes a copy it made once no mod changes that archive", async () => {
    await executeDeployment(plan({ archives: [changeSet("update/update.rpf", { "zeta.txt": "v1" })] }), options());

    const result = await executeDeployment(plan(), options());

    expect(result.removed).toEqual(["mods/update/update.rpf"]);
    expect(await exists(at("mods", "update", "update.rpf"))).toBe(false);
  });

  it("stops without touching a file it didn't make when replacing it is declined", async () => {
    await mkdir(at("mods", "update"), { recursive: true });
    await writeFile(at("mods", "update", "update.rpf"), "made by another tool");
    const asked: string[] = [];

    await expect(
      executeDeployment(plan({ archives: [changeSet("update/update.rpf", { "zeta.txt": "x" })] }), options(async (filePath) => {
        asked.push(filePath);
        return false;
      })),
    ).rejects.toBeInstanceOf(DeploymentCanceled);

    expect(asked).toEqual(["mods/update/update.rpf"]);
    expect(await readFile(at("mods", "update", "update.rpf"), "utf8")).toBe("made by another tool");
  });

  it("keeps what an earlier deployment made when a later one is canceled", async () => {
    await executeDeployment(plan({ archives: [changeSet("update/update.rpf", { "zeta.txt": "v1" })] }), options());
    await mkdir(at("mods", "x64"), { recursive: true });
    await writeFile(at("mods", "x64", "other.rpf"), "made by another tool");

    await expect(
      executeDeployment(
        plan({ archives: [changeSet("x64/other.rpf", { "a.txt": "x" }, true), changeSet("update/update.rpf", { "zeta.txt": "v2" })] }),
        options(async () => false),
      ),
    ).rejects.toBeInstanceOf(DeploymentCanceled);

    expect(await readCopy(["update", "update.rpf"], "zeta.txt")).toBe("v1");
    await purgeDeployment(gamePath);
    expect(await exists(at("mods", "update", "update.rpf"))).toBe(false);
  });

  it("backs up a file it didn't make before replacing it, and purge restores it", async () => {
    await mkdir(at("mods", "update"), { recursive: true });
    await writeFile(at("mods", "update", "update.rpf"), "made by another tool");

    await executeDeployment(plan({ archives: [changeSet("update/update.rpf", { "zeta.txt": "x" })] }), options());
    expect(await readCopy(["update", "update.rpf"], "zeta.txt")).toBe("x");

    await purgeDeployment(gamePath);
    expect(await readFile(at("mods", "update", "update.rpf"), "utf8")).toBe("made by another tool");
  });

  it("writes the loose dlclist from the game's list, the plan's packs and the deployed packs", async () => {
    for (const pack of ["avantcps", "mpheist"]) {
      await mkdir(at("mods", "update", "x64", "dlcpacks", pack), { recursive: true });
      await writeFile(at("mods", "update", "x64", "dlcpacks", pack, "dlc.rpf"), "pack");
    }
    await mkdir(at("mods", "update", "x64", "dlcpacks", "empty"), { recursive: true });

    const result = await executeDeployment(plan({ dlcPacks: ["dcdev", "bad/name"] }), options());

    const dlclist = await readFile(at("newmods", "common", "data", "dlclist.xml"), "utf8");
    expect([...dlclist.matchAll(/dlcpacks:\/([^/]+)\//g)].map((match) => match[1])).toEqual(["mpBusiness", "dcdev", "avantcps"]);
    expect(result.skippedPacks).toEqual(["bad/name"]);
  });

  it("writes no dlclist when the game's own list can't be read", async () => {
    await expect(
      executeDeployment(plan({ dlcPacks: ["dcdev"] }), { ...options(), gameDlcList: async () => undefined }),
    ).rejects.toThrow(/dlclist/);

    expect(await exists(at("newmods", "common", "data", "dlclist.xml"))).toBe(false);
  });

  it("copies content-level files into the game folder and purge removes them", async () => {
    await writeFile(path.join(contentDir, "mod1", "Script.asi"), "asi");

    await executeDeployment(plan({ looseCopies: [{ source: "mod1\\Script.asi", target: "Script.asi" }] }), options());
    expect(await readFile(at("Script.asi"), "utf8")).toBe("asi");

    await purgeDeployment(gamePath);
    expect(await exists(at("Script.asi"))).toBe(false);
  });

  it("creates an archive the game doesn't have", async () => {
    await executeDeployment(plan({ archives: [changeSet("update/x64/dlcpacks/new/dlc.rpf", { "setup2.xml": "<s/>" }, true)] }), options());

    expect(await readCopy(["update", "x64", "dlcpacks", "new", "dlc.rpf"], "setup2.xml")).toBe("<s/>");
  });
});
