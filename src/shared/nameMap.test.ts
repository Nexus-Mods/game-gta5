import { readFileSync } from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

import { Edition } from "./edition";
import { type NameMap, replacerTargets, withoutOverriddenCopies } from "./nameMap";

const nameMap = {
  "infernus.yft": ["x64e.rpf\\levels\\gta5\\vehicles.rpf\\infernus.yft"],
  "handling.meta": ["update\\update.rpf\\common\\data\\handling.meta", "update\\update.rpf\\dlc_patch\\mpbiker\\common\\data\\handling.meta"],
};

describe("replacerTargets", () => {
  it("maps known game file names to every archive path they live at", () => {
    const { targets, unplaced } = replacerTargets([path.join("Mod", "infernus.yft"), path.join("Mod", "handling.meta")], nameMap);

    expect(targets).toEqual([
      { source: path.join("Mod", "infernus.yft"), destination: [path.join("x64e.rpf", "levels", "gta5", "vehicles.rpf", "infernus.yft")] },
      {
        source: path.join("Mod", "handling.meta"),
        destination: [
          path.join("update", "update.rpf", "common", "data", "handling.meta"),
          path.join("update", "update.rpf", "dlc_patch", "mpbiker", "common", "data", "handling.meta"),
        ],
      },
    ]);
    expect(unplaced).toEqual([]);
  });

  it("matches game file names whatever their case", () => {
    const source = path.join("Mod", "Infernus.YFT");

    expect(replacerTargets([source], nameMap).targets).toEqual([
      { source, destination: [path.join("x64e.rpf", "levels", "gta5", "vehicles.rpf", "infernus.yft")] },
    ]);
  });

  it("keeps a file's own path when it already points into a game archive", () => {
    const source = path.join("x64v.rpf", "levels", "gta5", "props", "custom.ydr");

    expect(replacerTargets([source], nameMap).targets).toEqual([{ source, destination: [source] }]);
  });

  it("lists unknown files outside any archive path as unplaced, ignoring documentation", () => {
    const { targets, unplaced } = replacerTargets([path.join("Mod", "custom.ydr"), path.join("Mod", "readme.txt")], nameMap);

    expect(targets).toEqual([]);
    expect(unplaced).toEqual([path.join("Mod", "custom.ydr")]);
  });
});

describe("withoutOverriddenCopies", () => {
  it("drops the base copy an update overrides", () => {
    expect(withoutOverriddenCopies(["update\\update.rpf\\common\\data\\x.meta", "common.rpf\\data\\x.meta"])).toEqual([
      "update\\update.rpf\\common\\data\\x.meta",
    ]);
    expect(withoutOverriddenCopies(["x64a.rpf\\textures\\x.ytd", "update/update2.rpf/x64/textures/x.ytd"])).toEqual([
      "update/update2.rpf/x64/textures/x.ytd",
    ]);
  });

  it("ignores case", () => {
    expect(withoutOverriddenCopies(["X64A.rpf\\Textures\\x.ytd", "update\\update.rpf\\x64\\textures\\x.ytd"])).toEqual([
      "update\\update.rpf\\x64\\textures\\x.ytd",
    ]);
  });

  it("keeps copies at different game paths", () => {
    const archivePaths = ["update\\update.rpf\\dlc_patch\\mpbiker\\common\\data\\x.meta", "common.rpf\\data\\x.meta"];

    expect(withoutOverriddenCopies(archivePaths)).toEqual(archivePaths);
  });
});

describe("shipped name maps", () => {
  it.each(Object.values(Edition))("%s has the base archives", (edition) => {
    const shipped: NameMap = JSON.parse(readFileSync(path.join(import.meta.dirname, "..", "..", "assets", `namemap-${edition}.json`), "utf8"));

    expect(shipped["skydome.ytd"]).toEqual(["x64a.rpf\\textures\\skydome.ytd"]);
    expect(shipped["weapons.meta"]).toEqual(["update\\update.rpf\\common\\data\\ai\\weapons.meta"]);
  });
});
