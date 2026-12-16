import path from "node:path";

import { actions, fs, log, selectors, type types, util } from "@nexusmods/vortex-api";

import GTA5Dashlet from "./Dashlet";
import InstallDialog from "./InstallDialog";
import { DEPLOYED_CHECK_EVENT, checkOpenIVPlugins, checkRageOpenV, checkScriptHookV, checkScriptHookVDotNet } from "./shared/checks";
import { onDidDeploy, onDidPurge } from "./shared/deployHooks";
import { Edition } from "./shared/edition";
import { errorMessage } from "./shared/errors";
import { GAMES, gameById, type IGameInfo } from "./shared/games";
import { type IInstallPlan, planInstall } from "./shared/installer";
import { getNameMap, merge, mergeTest } from "./shared/merge";
import { MOD_TYPE_PATHS, ModType, PACK_IN_MOD_FOLDER_ATTRIBUTE, modFolder, packModFolder, packModsInModFolders } from "./shared/modTypes";
import { replacerTargets } from "./shared/nameMap";
import { DLCPACKS_PATH, MERGED_CONTENT_PATH } from "./shared/paths";
import { installerState, replacerInstructions } from "./shared/replacer";

async function findGame(game: IGameInfo): Promise<string> {
  try {
    return (await util.GameStoreHelper.findByAppId([game.steamAppId])).gamePath;
  } catch {
    return (await util.GameStoreHelper.findByName(game.name)).gamePath;
  }
}

async function prepareForModding(discovery: types.IDiscoveryResult): Promise<void> {
  for (const folder of [MERGED_CONTENT_PATH, DLCPACKS_PATH]) {
    await fs.ensureDirWritableAsync(path.join(discovery.path, folder), () => Promise.resolve());
  }
}

function registerGame(context: types.IExtensionContext, game: IGameInfo): void {
  context.registerGame({
    id: game.gameId,
    name: game.name,
    // the merged output (mod null) goes to the content folder root, so assembly.xml sources share one base
    mergeMods: modFolder,
    queryPath: util.toBlue(() => findGame(game)),
    queryModPath: () => MERGED_CONTENT_PATH,
    logo: "gameart.png",
    executable: () => "PlayGTAV.exe",
    parameters: [...game.parameters],
    requiredFiles: [game.exe],
    setup: util.toBlue(prepareForModding),
    details: {
      steamAppId: Number(game.steamAppId),
      stopPatterns: ["[^/]*\\.rpf", "[^/]*\\.asi"],
      supportsSymlinks: false,
    },
    compatible: {
      symlinks: false,
      usvfs: false,
    },
  });
}

interface IFilesNotice {
  /** unique per mod together with the mod name */
  readonly id: string;
  readonly type: types.INotification["type"];
  readonly message: string;
  readonly title: string;
  /** shown above the list of files */
  readonly text: string;
}

function notifyFiles(api: types.IExtensionApi, modName: string, files: readonly string[], notice: IFilesNotice): void {
  if (files.length === 0) {
    return;
  }
  api.sendNotification({
    id: `gta5-${notice.id}-${modName}`,
    type: notice.type,
    message: notice.message,
    replace: { count: files.length, mod: modName },
    actions: [
      {
        title: "More",
        action: () => {
          api.showDialog("info", notice.title, { text: `${notice.text}\n\n${files.join("\n")}` }, [{ label: "Close" }]);
        },
      },
    ],
  });
}

function modTypeInstruction(plan: IInstallPlan): types.IInstruction[] {
  return plan.modType === ModType.Default ? [] : [{ type: "setmodtype", value: plan.modType }];
}

function makeInstaller(api: types.IExtensionApi) {
  return async (
    files: string[],
    destinationPath: string,
    gameId: string,
    _progress: unknown,
    _choices?: unknown,
    _unattended?: boolean,
    archivePath?: string,
  ): Promise<types.IInstallResult> => {
    const game = gameById(gameId);
    const modName = path.basename(archivePath ?? destinationPath, path.extname(archivePath ?? destinationPath));
    const plan = planInstall(files, game.edition, modName);
    let instructions: types.IInstruction[] = plan.copies.map((copy) => ({ type: "copy", ...copy }));
    if (plan.replacer !== undefined) {
      const replaced = replacerTargets(plan.replacer, getNameMap(game.edition));
      instructions = await replacerInstructions(replaced.targets);
      notifyFiles(api, modName, replaced.unplaced, {
        id: "unplaced",
        type: "warning",
        message: "{{count}} files of {{mod}} weren't installed",
        title: "Files not installed",
        text: "Vortex doesn't know where these files go in the game:",
      });
    }
    notifyFiles(api, modName, plan.leftOut, {
      id: "left-out",
      type: "info",
      message: "{{mod}} installed without {{count}} extra files",
      title: "Extra files left out",
      text: `${modName} installs from ${plan.mainContent}. These files sit beside it, often as optional alternatives, so they were left out:`,
    });
    return { instructions: [...instructions, ...modTypeInstruction(plan)] };
  };
}

/** Marks the add-on pack mods 0.0.18 installed, so they keep deploying where 0.0.18 put them. */
async function markPackModsInModFolders(api: types.IExtensionApi, oldVersion: string): Promise<void> {
  const gameId = GAMES[Edition.Legacy].gameId;
  for (const modId of packModsInModFolders(oldVersion, api.getState().persistent.mods[gameId] ?? {})) {
    api.store.dispatch(actions.setModAttribute(gameId, modId, PACK_IN_MOD_FOLDER_ATTRIBUTE, true));
  }
}

/** Where a mod type deploys to in the discovered game folder. */
function modTypePath(api: types.IExtensionApi, modType: ModType) {
  return (game: types.IGame): string => {
    const gamePath = selectors.discoveryByGame(api.getState(), game.id)?.path;
    return gamePath === undefined ? undefined : path.join(gamePath, MOD_TYPE_PATHS[modType]);
  };
}

const destinations = (instructions: types.IInstruction[]) =>
  instructions.filter((instruction) => instruction.destination !== undefined).map((instruction) => instruction.destination.toLowerCase());

function registerModTypes(context: types.IExtensionContext): void {
  const isOurs = (gameId: string) => gameById(gameId) !== undefined;

  // ASI plugins, ScriptHookV and scripts go to the game folder
  context.registerModType(ModType.Asi, 25, isOurs, modTypePath(context.api, ModType.Asi), util.toBlue(async (instructions: types.IInstruction[]) => {
    const targets = destinations(instructions);
    return targets.some((target) => target.endsWith(".asi")) && !targets.some((target) => target.endsWith(".rpf"));
  }), { mergeMods: true });

  // add-on DLC packs, one folder per pack
  context.registerModType(ModType.DlcPack, 25, isOurs, modTypePath(context.api, ModType.DlcPack), util.toBlue(async (instructions: types.IInstruction[]) =>
    destinations(instructions).some((target) => path.basename(target) === "dlc.rpf"),
  ), { mergeMods: packModFolder });

  // whole game archives, loaded from the mods folder by RageOpenV
  context.registerModType(ModType.ArchiveCopy, 25, isOurs, modTypePath(context.api, ModType.ArchiveCopy), util.toBlue(async (instructions: types.IInstruction[]) => {
    const targets = destinations(instructions);
    return targets.length > 0 && targets.every((target) => target.endsWith(".rpf") && path.basename(target) !== "dlc.rpf");
  }), { mergeMods: true });
}

function main(context: types.IExtensionContext) {
  for (const game of Object.values(GAMES)) {
    registerGame(context, game);
  }
  registerModTypes(context);
  context.registerMigration((oldVersion) => markPackModsInModFolders(context.api, oldVersion));

  context.registerTest("gta5-scripthookv", "gamemode-activated", checkScriptHookV(context.api));
  context.registerTest("gta5-scripthookv", DEPLOYED_CHECK_EVENT, checkScriptHookV(context.api));
  context.registerTest("gta5-rageopenv", "gamemode-activated", checkRageOpenV(context.api));
  context.registerTest("gta5-rageopenv", DEPLOYED_CHECK_EVENT, checkRageOpenV(context.api));
  context.registerTest("gta5-openiv-plugins", "gamemode-activated", checkOpenIVPlugins(context.api));
  context.registerTest("gta5-scripthookvdotnet", "gamemode-activated", checkScriptHookVDotNet(context.api));
  context.registerTest("gta5-scripthookvdotnet", DEPLOYED_CHECK_EVENT, checkScriptHookVDotNet(context.api));

  context.registerDialog("gta5install", InstallDialog, () => ({ state: installerState }));

  context.registerModSource(
    "gta5mods",
    "GTA 5 Mods",
    () => {
      context.api.store.dispatch(actions.showURL("https://gta5-mods.com"));
    },
    {
      condition: () => gameById(selectors.activeGameId(context.api.getState())) !== undefined,
      icon: "5mods",
    },
  );

  // a warning about using mods online
  context.registerDashlet(
    "Grand Theft Auto V",
    2,
    2,
    0,
    GTA5Dashlet,
    (state: types.IState) => gameById(selectors.activeGameId(state)) !== undefined,
    () => ({}),
    {},
  );

  context.registerMerge(mergeTest, merge, "");

  context.registerInstaller(
    "gta5-mod",
    25,
    util.toBlue(
      async (_files: string[], gameId: string): Promise<types.ISupportedResult> => ({
        supported: gameById(gameId) !== undefined,
        requiredFiles: [],
      }),
    ),
    util.toBlue(makeInstaller(context.api)),
  );

  context.once(() => {
    context.api.onAsync("did-deploy", onDidDeploy(context.api));
    context.api.onAsync("did-purge", onDidPurge(context.api));

    context.api.setStylesheet("gta5", path.join(__dirname, "style.scss"));
    util.installIconSet("gta5-icons", path.join(__dirname, "5mods.svg")).catch((err: unknown) => {
      log("error", "failed to load icon set", { error: errorMessage(err) });
    });
  });

  return true;
}

export default main;
