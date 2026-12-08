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
