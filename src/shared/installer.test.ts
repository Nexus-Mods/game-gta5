import * as path from "node:path";
import { describe, expect, it } from "vitest";

import { Edition } from "./edition";
import { MainContent, planInstall } from "./installer";
import { ModType } from "./modTypes";

const archive = (...segments: string[]) => path.join(...segments);
const copy = (source: string, destination: string) => ({ source, destination });

describe("planInstall", () => {
  describe("add-on packs", () => {
    it("installs every pack in the archive into a folder named after it, whatever folders wrap it", () => {
      const files = [
        archive("Car Pack v2", "mods", "update", "x64", "dlcpacks", "dcdev", "dlc.rpf"),
        archive("Car Pack v2", "onigiri", "dlcpacks", "m4comp", "dlc.rpf"),
        archive("Car Pack v2", "extra", "rs6", "dlc.rpf"),
        archive("Car Pack v2", "readme.txt"),
      ];

      const plan = planInstall(files, Edition.Enhanced, "Car Pack v2");

      expect(plan.modType).toBe(ModType.DlcPack);
      expect(plan.copies).toEqual([
        copy(files[0], archive("dcdev", "dlc.rpf")),
        copy(files[1], archive("m4comp", "dlc.rpf")),
        copy(files[2], archive("rs6", "dlc.rpf")),
      ]);
      expect(plan.leftOut).toEqual([]);
    });

    it("names a dlc.rpf at the archive root after the mod", () => {
      const plan = planInstall(["dlc.rpf"], Edition.Legacy, "Police Pack!");

      expect(plan.copies).toEqual([copy("dlc.rpf", archive("police_pack", "dlc.rpf"))]);
    });

    it("installs the variant for the edition when the archive ships Legacy and Enhanced folders", () => {
      const files = [archive("Legacy", "avantcps", "dlc.rpf"), archive("Enhanced", "avantcps", "dlc.rpf")];

      expect(planInstall(files, Edition.Enhanced, "RS 4").copies).toEqual([copy(files[1], archive("avantcps", "dlc.rpf"))]);
      expect(planInstall(files, Edition.Legacy, "RS 4").copies).toEqual([copy(files[0], archive("avantcps", "dlc.rpf"))]);
    });

    it("tells variants apart when the edition word is joined to the pack name", () => {
      const files = [archive("hvyrifle_gen8", "dlc.rpf"), archive("hvyrifle_gen9", "dlc.rpf"), archive("Heavy-Rifle-Enhanced", "readme.txt")];

      expect(planInstall(files, Edition.Enhanced, "Heavy Rifle").copies).toEqual([copy(files[1], archive("hvyrifle_gen9", "dlc.rpf"))]);
      expect(planInstall(files, Edition.Legacy, "Heavy Rifle").copies).toEqual([copy(files[0], archive("hvyrifle_gen8", "dlc.rpf"))]);
    });

    it("keeps a folder that only looks like a variant word when the archive has no other variant", () => {
      const files = [archive("Classic Mustang", "mustang", "dlc.rpf")];

      expect(planInstall(files, Edition.Enhanced, "Classic Mustang").copies).toEqual([copy(files[0], archive("mustang", "dlc.rpf"))]);
    });

    it("leaves out game files that aren't part of a pack", () => {
      const files = [archive("pack", "dlc.rpf"), archive("extra", "handling.meta")];

      expect(planInstall(files, Edition.Enhanced, "Pack").leftOut).toEqual([files[1]]);
    });

    it("installs a pack that ships ASI plugins and scripts to the game folder, with the pack at its dlcpacks path", () => {
      const files = [
        archive("dismemberment", "dlc.rpf"),
        "DismembermentASI.asi",
        archive("scripts", "DismembermentRevanced.dll"),
        archive("scripts", "DismembermentRevanced.ini"),
        "README.txt",
        archive("dismemberment", "readme.txt"),
      ];

      const plan = planInstall(files, Edition.Legacy, "Dismemberment Revanced");

      expect(plan.modType).toBe(ModType.Asi);
      expect(plan.mainContent).toBe(MainContent.PacksAndPlugins);
      expect(plan.copies).toEqual([
        copy(files[0], archive("mods", "update", "x64", "dlcpacks", "dismemberment", "dlc.rpf")),
        copy(files[1], "DismembermentASI.asi"),
        copy(files[2], archive("scripts", "DismembermentRevanced.dll")),
        copy(files[3], archive("scripts", "DismembermentRevanced.ini")),
      ]);
      expect(plan.leftOut).toEqual([]);
    });

    it("installs the images in the script folders of a mod with a pack", () => {
      const files = [
        archive("V1.5", "dismemberment", "dlc.rpf"),
        archive("V1.5", "Mainfolder", "DismembermentASI.asi"),
        archive("V1.5", "README.txt"),
        archive("V1.5", "scripts", "Dismemberment.dll"),
        archive("V1.5", "scripts", "GoreCrosshairs", "xh_aim.png"),
      ];

      const plan = planInstall(files, Edition.Enhanced, "Dismemberment Ultimate");

      expect(plan.copies).toContainEqual(copy(files[4], archive("scripts", "GoreCrosshairs", "xh_aim.png")));
      expect(plan.copies.map((entry) => entry.source)).not.toContain(files[2]);
    });
  });

  it("installs oiv packages as the default type", () => {
    const files = [archive("Mod", "mod.oiv"), archive("Mod", "readme.txt")];

    const plan = planInstall(files, Edition.Legacy, "Mod");

    expect(plan.modType).toBe(ModType.Default);
    expect(plan.copies).toEqual([copy(files[0], "mod.oiv")]);
  });

  it("leaves out the files beside an OIV package", () => {
    const files = [
      "ImprovementsInGore.oiv",
      archive("OPTIONAL ADD-ONS", "2K Blood Splatters", "fxdecal.ytd"),
      archive("OPTIONAL ADD-ONS", "2K Blood Splatters", "How to Install.txt"),
    ];

    const plan = planInstall(files, Edition.Enhanced, "Improvements In Gore");

    expect(plan.mainContent).toBe(MainContent.Oiv);
    expect(plan.leftOut).toEqual([files[1]]);
  });

  it("installs whole game archive copies at the game's path", () => {
    const files = [
      archive("Sound Pack", "mods", "x64", "audio", "sfx", "RESIDENT.rpf"),
      archive("Sound Pack", "update", "update.rpf"),
    ];

    const plan = planInstall(files, Edition.Enhanced, "Sound Pack");

    expect(plan.modType).toBe(ModType.ArchiveCopy);
    expect(plan.copies).toEqual([
      copy(files[0], archive("x64", "audio", "sfx", "RESIDENT.rpf")),
      copy(files[1], archive("update", "update.rpf")),
    ]);
  });

  it("puts ASI plugins and their files in the game root and scripts in the scripts folder", () => {
    const files = [
      archive("bin", "HeapAdjuster.asi"),
      archive("bin", "HeapAdjuster.ini"),
      archive("MyMod", "scripts", "MyMod.dll"),
      archive("MyMod", "scripts", "MyMod", "config.ini"),
    ];

    const plan = planInstall(files, Edition.Legacy, "Mods");

    expect(plan.modType).toBe(ModType.Asi);
    expect(plan.copies).toEqual([
      copy(files[0], "HeapAdjuster.asi"),
      copy(files[1], "HeapAdjuster.ini"),
      copy(files[2], archive("scripts", "MyMod.dll")),
      copy(files[3], archive("scripts", "MyMod", "config.ini")),
    ]);
  });

  it("installs every file in an ASI plugin's own folders and skips the readmes beside the plugin", () => {
    const files = [
      "Menyoo.asi",
      "Readme.txt",
      archive("menyooStuff", "menyooConfig.ini"),
      archive("menyooStuff", "PropList.txt"),
      archive("menyooStuff", "Graphics", "Speedo", "bg_cyan.png"),
    ];

    const plan = planInstall(files, Edition.Legacy, "Menyoo");

    expect(plan.copies).toEqual([copy(files[0], "Menyoo.asi"), copy(files[2], files[2]), copy(files[3], files[3]), copy(files[4], files[4])]);
    expect(plan.leftOut).toEqual([]);
  });

  it("installs every file in a script's own folders and skips the readmes in the scripts folder", () => {
    const files = [
      archive("scripts", "Trainer.dll"),
      archive("scripts", "readme.txt"),
      archive("scripts", "Trainer", "names.txt"),
    ];

    expect(planInstall(files, Edition.Legacy, "Trainer").copies).toEqual([copy(files[0], files[0]), copy(files[2], files[2])]);
  });

  it.each([
    ["the nested copy first", [archive("RageOpenV_MoreLogs", "RageOpenV.asi"), "RageOpenV.asi", "README.txt"]],
    ["the root copy first", ["RageOpenV.asi", archive("RageOpenV_MoreLogs", "RageOpenV.asi"), "README.txt"]],
  ])("keeps the shallowest file when several would land on the same path, with %s", (_order, files) => {
    expect(planInstall(files, Edition.Enhanced, "RageOpenV").copies).toEqual([copy("RageOpenV.asi", "RageOpenV.asi")]);
  });

  it("installs ScriptHookV without the ASI loaders its archive bundles", () => {
    const files = [
      archive("bin", "dinput8.dll"),
      archive("bin", "NativeTrainer.asi"),
      archive("bin", "ScriptHookV.dll"),
      archive("bin", "xinput1_4.dll"),
      "readme.txt",
    ];

    const plan = planInstall(files, Edition.Enhanced, "ScriptHookV_3889.0_1158.13");

    expect(plan.copies).toEqual([copy(files[1], "NativeTrainer.asi"), copy(files[2], "ScriptHookV.dll")]);
    expect(plan.leftOut).toEqual([]);
  });

  it("installs the ASI loader that comes with other plugins", () => {
    const files = [archive("bin", "dinput8.dll"), archive("bin", "SomeMod.asi")];

    expect(planInstall(files, Edition.Legacy, "Some Mod").copies).toEqual([copy(files[0], "dinput8.dll"), copy(files[1], "SomeMod.asi")]);
  });

  it("installs a lone dinput8.dll ASI loader under the name Enhanced loads", () => {
    expect(planInstall(["dinput8.dll"], Edition.Enhanced, "Ultimate ASI Loader").copies).toEqual([copy("dinput8.dll", "xinput1_4.dll")]);
    expect(planInstall(["dinput8.dll"], Edition.Legacy, "Ultimate ASI Loader").copies).toEqual([copy("dinput8.dll", "dinput8.dll")]);
  });

  it("hands loose game files to the replacer", () => {
    const files = [archive("Replacer", "infernus.yft"), archive("Replacer", "infernus.ytd")];

    const plan = planInstall(files, Edition.Legacy, "Replacer");

    expect(plan.modType).toBe(ModType.Default);
    expect(plan.replacer).toEqual(files);
  });

  it("ignores directory entries", () => {
    const plan = planInstall([`avantcps${path.sep}`, archive("avantcps", "dlc.rpf")], Edition.Enhanced, "RS 4");

    expect(plan.copies).toEqual([copy(archive("avantcps", "dlc.rpf"), archive("avantcps", "dlc.rpf"))]);
  });
});
