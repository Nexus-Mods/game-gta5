import { describe, expect, it } from "vitest";

import { aMod } from "../testing/helpers";
import { ModType, PACK_IN_MOD_FOLDER_ATTRIBUTE, packModFolder, packModsInModFolders } from "./modTypes";

describe("packModFolder", () => {
  it("deploys a pack mod as it is staged", () => {
    expect(packModFolder(aMod({ type: ModType.DlcPack }))).toBe("");
  });

  it("deploys a pack mod installed by 0.0.18 into a folder named after the mod, as 0.0.18 did", () => {
    const attributes = { [PACK_IN_MOD_FOLDER_ATTRIBUTE]: true };

    expect(packModFolder(aMod({ id: "avantcps", type: ModType.DlcPack, attributes }))).toBe("avantcps");
    expect(packModFolder(aMod({ id: "RS 4 Avant-123-1.0", type: ModType.DlcPack, attributes }))).toBe("RS4Avant12310");
  });
});

describe("packModsInModFolders", () => {
  const mods = {
    avantcps: aMod({ id: "avantcps", type: ModType.DlcPack }),
    trainer: aMod({ id: "trainer", type: ModType.Asi }),
    replacer: aMod({ id: "replacer", type: ModType.Default }),
  };

  it("lists the pack mods there are when upgrading from 0.0.18", () => {
    expect(packModsInModFolders("0.0.18", mods)).toEqual(["avantcps"]);
  });

  it("lists nothing when upgrading from 0.1.0 or later", () => {
    expect(packModsInModFolders("0.1.0", mods)).toEqual([]);
  });
});
