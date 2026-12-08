import type { types } from "@nexusmods/vortex-api";

import { DLCPACKS_PATH, MERGED_CONTENT_PATH } from "./paths";

/** The mod types this extension registers; the default type is merged into one OIV assembly and executed. */
export const ModType = {
  Default: "",
  /** add-on DLC packs, deployed to mods\update\x64\dlcpacks */
  DlcPack: "gta5dlc",
  /** ASI plugins, ScriptHookV and scripts, deployed to the game folder */
  Asi: "gta5asi",
  /** whole game archives, deployed to mods\ at the game's path */
  ArchiveCopy: "gta5rpf",
} as const;
export type ModType = (typeof ModType)[keyof typeof ModType];

/** Where each mod type deploys to, relative to the game folder. */
export const MOD_TYPE_PATHS: Record<ModType, string> = {
  [ModType.Default]: MERGED_CONTENT_PATH,
  [ModType.DlcPack]: DLCPACKS_PATH,
  [ModType.Asi]: "",
  [ModType.ArchiveCopy]: "mods",
};

/** Set on add-on pack mods 0.0.18 installed, whose staging folder holds dlc.rpf at its root. */
export const PACK_IN_MOD_FOLDER_ATTRIBUTE = "gta5PackInModFolder";

/** A mod id without separators, as used for mod folder names. */
export function sanitize(input: string): string {
  return input.replace(/[._\- ]/g, "");
}

/** The folder a mod deploys into when each mod keeps its own folder; the merged output (no mod) goes to the root. */
export function modFolder(mod: Pick<types.IMod, "id"> | null): string {
  return mod === null ? "" : sanitize(mod.id);
}

/**
 * The folder under dlcpacks an add-on pack mod deploys into. Mods staged as `<pack>\dlc.rpf` deploy as they are;
 * mods 0.0.18 installed get a folder named after the mod, as 0.0.18 gave them.
 */
export function packModFolder(mod: Pick<types.IMod, "id" | "attributes"> | null): string {
  return mod?.attributes?.[PACK_IN_MOD_FOLDER_ATTRIBUTE] === true ? modFolder(mod) : "";
}

/**
 * The ids of the add-on pack mods to mark with PACK_IN_MOD_FOLDER_ATTRIBUTE when upgrading from `oldVersion`, from
 * `mods` keyed by mod id; 0.0.x staged every pack at the mod's root.
 */
export function packModsInModFolders(oldVersion: string, mods: Readonly<Record<string, Pick<types.IMod, "id" | "type">>>): string[] {
  return oldVersion.startsWith("0.0.") ? Object.values(mods).filter((mod) => mod.type === ModType.DlcPack).map((mod) => mod.id) : [];
}
