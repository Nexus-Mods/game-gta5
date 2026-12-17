import * as path from "node:path";

import { Edition } from "./edition";
import { GAMES } from "./games";
import { ModType } from "./modTypes";
import { DLCPACKS_PATH, isDocument, segmentsOf } from "./paths";

/** What a mod installs from, worded for the notice about the files it leaves out. */
export const MainContent = {
  Packs: "its add-on packs",
  PacksAndPlugins: "its add-on packs, plugins and scripts",
  Oiv: "its OIV package",
  Archives: "its game archives",
  Plugins: "its plugins and scripts",
  LooseFiles: "its loose game files",
} as const;
export type MainContent = (typeof MainContent)[keyof typeof MainContent];

export interface IInstallPlan {
  readonly modType: ModType;
  readonly mainContent: MainContent;
  readonly copies: ReadonlyArray<{ readonly source: string; readonly destination: string }>;
  /** files to map with the replacer's name table instead */
  readonly replacer?: readonly string[];
  /** game files beside the mod's main content, which its type doesn't install */
  readonly leftOut: readonly string[];
}

// a word ends at anything but a letter or digit, so "hvyrifle_gen9" names the gen9 variant
const EDITION_WORDS: Record<Edition, RegExp> = {
  [Edition.Enhanced]: /(?<![a-z0-9])(enhanced|gen ?9|e&e)(?![a-z0-9])/i,
  [Edition.Legacy]: /(?<![a-z0-9])(legacy|gen ?8)(?![a-z0-9])/i,
};
const PLUGIN_EXTENSIONS = new Set([".asi", ".dll"]);
const GAME_ROOT_FOLDERS = new Set(["update", "x64"]);
/** folders an ASI mod installs into where a document is a readme; one deeper is data a plugin loads */
const README_FOLDERS = new Set([".", "scripts"]);
/** names an ASI loader ships under; a lone one is installed under the name the edition loads */
const ASI_LOADER_NAMES = new Set(Object.values(GAMES).map((game) => game.asiLoader));

const extensionOf = (filePath: string) => path.extname(filePath).toLowerCase();
const baseNameOf = (filePath: string) => path.basename(filePath).toLowerCase();

/** ScriptHookV's archive bundles ASI loaders for both editions; the loader is installed as a mod of its own. */
function withoutScriptHookLoaders(files: readonly string[]): readonly string[] {
  if (!files.some((file) => baseNameOf(file) === "scripthookv.dll")) return files;
  return files.filter((file) => !ASI_LOADER_NAMES.has(baseNameOf(file)));
}

/** An ASI plugin, a script, or a file in a scripts folder. */
const isPluginFile = (filePath: string) =>
  PLUGIN_EXTENSIONS.has(extensionOf(filePath)) || segmentsOf(filePath).some((part) => part.toLowerCase() === "scripts");

function variantOf(filePath: string): Edition | undefined {
  for (const folder of segmentsOf(filePath).slice(0, -1)) {
    const enhanced = EDITION_WORDS[Edition.Enhanced].test(folder);
    const legacy = EDITION_WORDS[Edition.Legacy].test(folder);
    if (enhanced !== legacy) return enhanced ? Edition.Enhanced : Edition.Legacy;
  }
  return undefined;
}

/** When an archive ships a variant per edition, the files of the other edition's variant are dropped. */
function forEdition(files: readonly string[], edition: Edition): string[] {
  const variants = new Set(files.map(variantOf).filter((variant) => variant !== undefined));
  return variants.size < 2 ? [...files] : files.filter((file) => [undefined, edition].includes(variantOf(file)));
}

const packNameFor = (modName: string) =>
  modName.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "") || "pack";

/** The folders holding a dlc.rpf, as path segments. */
const packDirsOf = (files: readonly string[]) =>
  files.filter((file) => baseNameOf(file) === "dlc.rpf").map((file) => segmentsOf(file).slice(0, -1));

const isInDir = (segments: readonly string[], dir: readonly string[]) =>
  segments.length > dir.length && dir.every((part, i) => segments[i] === part);

function planPacks(files: readonly string[], modName: string): IInstallPlan {
  const copies: Array<{ source: string; destination: string }> = [];
  const placed = new Set<string>();
  for (const packDir of packDirsOf(files)) {
    const packName = packDir.at(-1) ?? packNameFor(modName);
    for (const file of files) {
      const segments = segmentsOf(file);
      if (isInDir(segments, packDir) && !placed.has(file) && !isDocument(file)) {
        copies.push({ source: file, destination: path.join(packName, ...segments.slice(packDir.length)) });
        placed.add(file);
      }
    }
  }
  return {
    modType: ModType.DlcPack,
    mainContent: MainContent.Packs,
    copies,
    leftOut: files.filter((file) => !placed.has(file) && !isDocument(file)),
  };
}

function gamePathOf(file: string): string | undefined {
  const segments = segmentsOf(file);
  const modsIndex = segments.findIndex((part) => part.toLowerCase() === "mods");
  if (modsIndex !== -1 && modsIndex < segments.length - 1) {
    return path.join(...segments.slice(modsIndex + 1));
  }
  const rootIndex = segments.findIndex((part, i) => i < segments.length - 1 && GAME_ROOT_FOLDERS.has(part.toLowerCase()));
  return rootIndex === -1 ? undefined : path.join(...segments.slice(rootIndex));
}

function planArchiveCopies(files: readonly string[]): IInstallPlan {
  const copies = files
    .filter((file) => extensionOf(file) === ".rpf")
    .map((file) => ({ source: file, destination: gamePathOf(file) }))
    .filter((entry): entry is { source: string; destination: string } => entry.destination !== undefined);
  const placed = new Set(copies.map((entry) => entry.source));
  return {
    modType: ModType.ArchiveCopy,
    mainContent: MainContent.Archives,
    copies,
    leftOut: files.filter((file) => !placed.has(file) && !isDocument(file)),
  };
}

/** When several files would land on one path, keeps the one nearest the archive root (others are variants). */
function shallowestPerDestination(plan: IInstallPlan): IInstallPlan {
  const depth = (file: string) => segmentsOf(file).length;
  /** chosen source keyed by lower-case destination */
  const chosen = new Map<string, string>();
  for (const { source, destination } of plan.copies) {
    const key = destination.toLowerCase();
    const current = chosen.get(key);
    if (current === undefined || depth(source) < depth(current)) chosen.set(key, source);
  }
  return { ...plan, copies: plan.copies.filter(({ source, destination }) => chosen.get(destination.toLowerCase()) === source) };
}

/** Where a file of an ASI mod lands in the game folder; undefined when it is outside the scripts and plugin folders. */
function pluginDestinationOf(segments: readonly string[], pluginDirs: ReadonlySet<string>): string | undefined {
  const scriptsIndex = segments.findIndex((part, i) => i < segments.length - 1 && part.toLowerCase() === "scripts");
  if (scriptsIndex !== -1) return path.join("scripts", ...segments.slice(scriptsIndex + 1));
  // the deepest plugin folder holding the file, so a variant in a subfolder lands where the main copy does
  const pluginDir = [...pluginDirs]
    .filter((dir) => dir === "" || segments.join("/").startsWith(`${dir}/`))
    .sort((a, b) => b.length - a.length)[0];
  return pluginDir === undefined ? undefined : path.join(...segments.slice(segmentsOf(pluginDir).length));
}

function planPlugins(archiveFiles: readonly string[], edition: Edition): IInstallPlan {
  const files = withoutScriptHookLoaders(archiveFiles);
  const gameFiles = files.filter((file) => !isDocument(file));
  if (gameFiles.length === 1 && ASI_LOADER_NAMES.has(baseNameOf(gameFiles[0]))) {
    return {
      modType: ModType.Asi,
      mainContent: MainContent.Plugins,
      copies: [{ source: gameFiles[0], destination: GAMES[edition].asiLoader }],
      leftOut: [],
    };
  }
  const pluginDirs = new Set(
    files.filter((file) => PLUGIN_EXTENSIONS.has(extensionOf(file))).map((file) => segmentsOf(file).slice(0, -1).join("/")),
  );
  const copies: Array<{ source: string; destination: string }> = [];
  const leftOut: string[] = [];
  for (const file of files) {
    const destination = pluginDestinationOf(segmentsOf(file), pluginDirs);
    if (destination === undefined) {
      if (!isDocument(file)) leftOut.push(file);
    } else if (!isDocument(file) || !README_FOLDERS.has(path.dirname(destination))) {
      copies.push({ source: file, destination });
    }
  }
  return shallowestPerDestination({ modType: ModType.Asi, mainContent: MainContent.Plugins, copies, leftOut });
}

/**
 * How to install an archive's files for one edition. A mod gets the type of its main content, in this order:
 * add-on packs, OIV packages, whole game archives, ASI plugins and scripts, and otherwise loose game files for the
 * replacer. Readmes and screenshots are ignored, except in a plugin's own folders; other files beside the main content
 * are left out.
 */
export function planInstall(archiveFiles: readonly string[], edition: Edition, modName: string): IInstallPlan {
  const files = forEdition(
    archiveFiles.filter((file) => !file.endsWith(path.sep) && !file.endsWith("/")),
    edition,
  );
  if (files.some((file) => baseNameOf(file) === "dlc.rpf")) {
    const packs = planPacks(files, modName);
    if (!packs.leftOut.some(isPluginFile)) {
      return packs;
    }
    // plugins and scripts go to the game folder, so the whole mod does, with the packs at their dlcpacks path
    const packDirs = packDirsOf(files);
    const plugins = planPlugins(
      files.filter((file) => !packDirs.some((packDir) => isInDir(segmentsOf(file), packDir))),
      edition,
    );
    return {
      modType: ModType.Asi,
      mainContent: MainContent.PacksAndPlugins,
      copies: [...packs.copies.map((copy) => ({ ...copy, destination: path.join(DLCPACKS_PATH, copy.destination) })), ...plugins.copies],
      leftOut: plugins.leftOut,
    };
  }
  if (files.some((file) => extensionOf(file) === ".oiv")) {
    const packages = files.filter((file) => extensionOf(file) === ".oiv");
    return {
      modType: ModType.Default,
      mainContent: MainContent.Oiv,
      copies: packages.map((file) => ({ source: file, destination: path.basename(file) })),
      leftOut: files.filter((file) => !packages.includes(file) && !isDocument(file)),
    };
  }
  if (files.some((file) => extensionOf(file) === ".rpf")) {
    return planArchiveCopies(files);
  }
  if (files.some(isPluginFile)) {
    return planPlugins(files, edition);
  }
  return { modType: ModType.Default, mainContent: MainContent.LooseFiles, copies: [], replacer: files, leftOut: [] };
}
