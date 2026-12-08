import { getFileVersion } from "exe-version";
import { stat } from "node:fs/promises";
import path from "node:path";

import { actions, log, selectors, type types, util } from "@nexusmods/vortex-api";

import { discoveredGame } from "./discovery";
import { isPageDownload, startDownload } from "./downloads";
import { needsScriptHookVDotNet } from "./dotnetScripts";
import { type IGitHubRelease, zipAssetUrl } from "./githubRelease";
import { errorMessage, ifExists } from "./errors";
import { ModType } from "./modTypes";
import { disableOpenIVPlugins, findOpenIVPlugins } from "./openivPlugins";
import { HookStatus, scriptHookDownloadUrl, scriptHookStatus } from "./scriptHook";
import { scriptHookVPlugins } from "./scriptHookPlugins";

const SCRIPTHOOK_URL = "https://www.dev-c.com/gtav/scripthookv/";
/** fetched from the authors' own release pages, never bundled */
const RAGEOPENV_DOWNLOAD = "https://github.com/Chiheb-Bacha/RageOpenV/releases/latest/download/RageOpenV.zip";
const ASI_LOADER_DOWNLOAD =
  "https://github.com/ThirteenAG/Ultimate-ASI-Loader/releases/latest/download/Ultimate-ASI-Loader-NoPDB_x64.zip";
/** the release's asset name carries its version, so the link is looked up per download */
const SHVDNE_RELEASE = "https://api.github.com/repos/Chiheb-Bacha/ScriptHookVDotNetEnhanced/releases/latest";

/** The check event raised once a deployment has finished writing the game folder. */
export const DEPLOYED_CHECK_EVENT = "gta5-deployed";

type Check = () => Promise<types.ITestResult | undefined>;

const activeGame = (api: types.IExtensionApi) => discoveredGame(api.getState(), selectors.activeGameId(api.getState()));

const exists = async (filePath: string) => (await ifExists(stat(filePath))) !== undefined;

function fileVersion(filePath: string): string | undefined {
  try {
    const version = getFileVersion(filePath);
    return version === "" ? undefined : version;
  } catch {
    return undefined;
  }
}

/** Installs a finished download as an enabled ASI-type mod. */
async function installAsAsiMod(api: types.IExtensionApi, gameId: string, downloadId: string): Promise<void> {
  const modId = await new Promise<string>((resolve, reject) => {
    api.events.emit("start-install-download", downloadId, true, (err: Error | null, id: string) =>
      err ? reject(err) : resolve(id),
    );
  });
  const profile = selectors.activeProfile(api.getState());
  api.store.dispatch(actions.setModType(gameId, modId, ModType.Asi));
  api.store.dispatch(actions.setModEnabled(profile.id, modId, true));
}

async function deploy(api: types.IExtensionApi): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    api.events.emit("deploy-mods", (err: Error | null) => (err ? reject(err) : resolve()));
  });
}

/** dev-c.com only serves its files to requests that come from its page */
const fromScriptHookPage = (url: string) => (url.includes("<") ? url : `${url}<${SCRIPTHOOK_URL}`);

/** Downloads the zip linked from ScriptHookV's page, or the one the user picks in the browser when that fails. */
async function downloadScriptHook(api: types.IExtensionApi): Promise<string> {
  try {
    const html = await util.rawRequest(SCRIPTHOOK_URL, { encoding: "utf-8", expectedContentType: /^text\/html/ });
    const zipUrl = scriptHookDownloadUrl(html.toString(), SCRIPTHOOK_URL);
    if (zipUrl !== undefined) {
      return await startDownload(api.events, [fromScriptHookPage(zipUrl)], {});
    }
    log("warn", "No ScriptHookV zip linked from its page");
  } catch (err) {
    log("warn", "ScriptHookV download from its page failed", { error: errorMessage(err) });
  }

  const urls = await api.emitAndAwait<string>("browse-for-download", SCRIPTHOOK_URL, "Download the latest version");
  if (urls === undefined || urls.length === 0) {
    throw new util.UserCanceled();
  }
  try {
    return await startDownload(api.events, urls.map(fromScriptHookPage), {});
  } catch (err) {
    if (isPageDownload(err)) {
      throw new util.ProcessCanceled("User didn't select a download");
    }
    throw err;
  }
}

async function installScriptHook(api: types.IExtensionApi, gameId: string): Promise<void> {
  await installAsAsiMod(api, gameId, await downloadScriptHook(api));
  await deploy(api);
}

/** Downloads a release archive with Vortex's downloader and installs it as a mod. */
async function installFromRelease(api: types.IExtensionApi, gameId: string, url: string, name: string): Promise<void> {
  await installAsAsiMod(api, gameId, await startDownload(api.events, [url], { game: gameId, name }));
}

/** Warns when plugins that run on ScriptHookV are deployed but ScriptHookV is missing or doesn't match the game. */
export function checkScriptHookV(api: types.IExtensionApi): Check {
  return async () => {
    const active = activeGame(api);
    if (active === undefined) {
      return undefined;
    }
    const { game, gamePath } = active;
    const gameVersion = fileVersion(path.join(gamePath, game.exe));
    const hookVersion = fileVersion(path.join(gamePath, "ScriptHookV.dll"));
    const status = gameVersion === undefined ? HookStatus.Current : scriptHookStatus(hookVersion, gameVersion, game.edition);
    if (status === HookStatus.Current) {
      return undefined;
    }
    const plugins = await scriptHookVPlugins(gamePath);
    if (plugins.length === 0) {
      return undefined;
    }

    const missing = status === HookStatus.Missing;
    const problem = missing
      ? "ScriptHookV is missing."
      : "ScriptHookV is outdated. The game is version {{gameVersion}}, the hook version {{hookVersion}}.";
    return {
      description: {
        short: missing ? "ScriptHookV is missing" : "ScriptHookV is outdated",
        long: `${problem} These plugins run on it: {{plugins}}.`,
        replace: { gameVersion, hookVersion, plugins: plugins.join(", ") },
      },
      severity: "warning",
      automaticFix: util.toBlue(async () => {
        // the user may have updated the hook since the check ran
        if (scriptHookStatus(fileVersion(path.join(gamePath, "ScriptHookV.dll")), gameVersion, game.edition) !== HookStatus.Current) {
          await installScriptHook(api, game.gameId);
        }
      }),
    };
  };
}

/** The zip of a repository's latest release, from its api.github.com `releases/latest` URL. */
async function latestZipUrl(releaseApiUrl: string): Promise<string> {
  const url = zipAssetUrl(await util.jsonRequest<IGitHubRelease>(releaseApiUrl));
  if (url === undefined) {
    throw new Error(`no zip in the latest release at ${releaseApiUrl}`);
  }
  return url;
}

/** Warns when .NET script mods are deployed but ScriptHookVDotNet, which runs them, is missing. */
export function checkScriptHookVDotNet(api: types.IExtensionApi): Check {
  return async () => {
    const active = activeGame(api);
    if (active === undefined) {
      return undefined;
    }
    const { game, gamePath } = active;
    if (!(await needsScriptHookVDotNet(gamePath))) {
      return undefined;
    }

    return {
      description: {
        short: "ScriptHookVDotNet is missing",
        long:
          ".NET script mods in the scripts folder need ScriptHookVDotNet. Fix downloads ScriptHookVDotNet Enhanced "
          + "by Chiheb-Bacha, which runs on both editions, from its official release page and installs it as a mod.",
      },
      severity: "warning",
      automaticFix: util.toBlue(async () => {
        if (await needsScriptHookVDotNet(gamePath)) {
          await installFromRelease(api, game.gameId, await latestZipUrl(SHVDNE_RELEASE), "ScriptHookVDotNet Enhanced");
          await deploy(api);
        }
      }),
    };
  };
}

/** Warns when OpenIV.asi or OpenRPF.asi sits beside RageOpenV; RageOpenV's author says to remove them. */
export function checkOpenIVPlugins(api: types.IExtensionApi): Check {
  return async () => {
    const active = activeGame(api);
    if (active === undefined) {
      return undefined;
    }
    const { gamePath } = active;
    const plugins = await findOpenIVPlugins(gamePath);
    if (plugins.length === 0) {
      return undefined;
    }

    return {
      description: {
        short: "OpenIV plugin conflicts with RageOpenV",
        long:
          "OpenIV's plugins load mods from the mods folder the way RageOpenV does and shouldn't run beside it. "
          + "Found: {{plugins}}. Fix renames them to end in .disabled; rename them back to undo.",
        replace: { plugins: plugins.join(" and ") },
      },
      severity: "warning",
      automaticFix: util.toBlue(() => disableOpenIVPlugins(gamePath)),
    };
  };
}

/** Warns when RageOpenV or an ASI loader to run it is missing; without them the game ignores the mods folder. */
export function checkRageOpenV(api: types.IExtensionApi): Check {
  return async () => {
    const active = activeGame(api);
    if (active === undefined) {
      return undefined;
    }
    const { game, gamePath } = active;
    const hasRageOpenV = await exists(path.join(gamePath, "RageOpenV.asi"));
    const loaders = await Promise.all(game.asiLoaders.map((loader) => exists(path.join(gamePath, loader))));
    const hasLoader = loaders.some((found) => found);
    if (hasRageOpenV && hasLoader) {
      return undefined;
    }

    return {
      description: {
        short: hasRageOpenV ? "ASI loader is missing" : "RageOpenV is missing",
        long:
          "Mods in the game's mods folder only load with RageOpenV and an ASI loader in the game folder. "
          + "Fix downloads what's missing from the official release pages (RageOpenV by Chiheb-Bacha, "
          + "Ultimate ASI Loader by ThirteenAG) and installs it as a mod.",
      },
      severity: "warning",
      automaticFix: util.toBlue(async () => {
        if (!hasRageOpenV) {
          await installFromRelease(api, game.gameId, RAGEOPENV_DOWNLOAD, "RageOpenV");
        }
        if (!hasLoader) {
          await installFromRelease(api, game.gameId, ASI_LOADER_DOWNLOAD, "Ultimate ASI Loader");
        }
        await deploy(api);
      }),
    };
  };
}
