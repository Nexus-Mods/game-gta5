import * as path from "node:path";
import { describe, expect, it } from "vitest";

import { replacerTargets } from "./nameMap";

const nameMap = {
  "infernus.yft": ["x64e.rpf\\levels\\gta5\\vehicles.rpf\\infernus.yft"],
  "handling.meta": ["common.rpf\\data\\handling.meta", "update\\update.rpf\\common\\data\\handling.meta"],
};

describe("replacerTargets", () => {
  it("maps known game file names to every archive path they live at", () => {
    const { targets, unplaced } = replacerTargets([path.join("Mod", "infernus.yft"), path.join("Mod", "handling.meta")], nameMap);

    expect(targets).toEqual([
      { source: path.join("Mod", "infernus.yft"), destination: [path.join("x64e.rpf", "levels", "gta5", "vehicles.rpf", "infernus.yft")] },
      {
        source: path.join("Mod", "handling.meta"),
        destination: [path.join("common.rpf", "data", "handling.meta"), path.join("update", "update.rpf", "common", "data", "handling.meta")],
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
