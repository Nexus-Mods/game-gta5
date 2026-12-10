import { readFile } from "node:fs/promises";
import path from "node:path";

import { selectors, type types, util } from "@nexusmods/vortex-api";

import { parseAssembly } from "../deploy/assembly";
import { DeploymentCanceled, executeDeployment, purgeDeployment } from "../deploy/executor";
import { archiveExistsIn, openGameFiles } from "../deploy/gameFiles";
import { migrateFromOpenIV } from "../deploy/migration";
import { GAME_DLCLIST_ARCHIVE, GAME_DLCLIST_PATH, type IDeployProblem, planDeployment } from "../deploy/planner";
import type { IArchiveKeys } from "../rpf/crypto";
import { loadArchiveKeys } from "../rpf/keyStore";
import { DEPLOYED_CHECK_EVENT } from "./checks";
import { discoveredGame } from "./discovery";
import { ifExists } from "./errors";
import { MOD_TYPE_PATHS, type ModType } from "./modTypes";
import { MERGED_CONTENT_PATH, toSlashes } from "./paths";

const NOTIFICATION_ID = "gta5-archives";

const ourGame = (api: types.IExtensionApi, profileId: string) =>
  discoveredGame(api.getState(), selectors.profileById(api.getState(), profileId)?.gameId);

function deployedPaths(deployment: Record<string, types.IDeployedFile[]>): Set<string> {
  return new Set(
    Object.entries(deployment).flatMap(([modType, files]) =>
      files.map((file) => toSlashes(path.join(MOD_TYPE_PATHS[modType as ModType] ?? "", file.relPath))),
    ),
  );
}


function reportProblems(api: types.IExtensionApi, problems: readonly IDeployProblem[], skippedPacks: readonly string[]): void {
  const lines = [
    ...problems.map((problem) => `${problem.path}: ${problem.message}`),
    ...skippedPacks.map((pack) => `${pack}: pack name not usable in dlclist.xml`),
  ];
  if (lines.length === 0) {
    api.dismissNotification(`${NOTIFICATION_ID}-problems`);
    return;
  }
  api.sendNotification({
    id: `${NOTIFICATION_ID}-problems`,
    type: "warning",
    message: "Some mod changes were skipped",
    actions: [
      {
        title: "More",
        action: () => {
          api.showDialog("info", "Skipped mod changes", { bbcode: lines.join("[br][/br]") }, [{ label: "Close" }]);
        },
      },
    ],
  });
}

async function confirmReplace(api: types.IExtensionApi, gameRelativePath: string): Promise<boolean> {
  const result = await api.showDialog(
    "question",
    "File not made by Vortex",
    {
      text:
        "Vortex needs to replace {{file}}, but another tool made it. "
        + "Vortex can move it aside and put it back when you purge.",
      parameters: { file: gameRelativePath },
    },
    [{ label: "Cancel" }, { label: "Move aside and continue" }],
  );
  return result.action === "Move aside and continue";
}

/** Builds the game archive copies and the dlclist the deployed mods need. */
export function onDidDeploy(api: types.IExtensionApi) {
  return async (profileId: string, deployment: Record<string, types.IDeployedFile[]>): Promise<void> => {
    const ours = ourGame(api, profileId);
    if (ours === undefined) {
      return;
    }
    const { game, gamePath } = ours;
    const contentDir = path.join(gamePath, MERGED_CONTENT_PATH);
    api.sendNotification({ id: NOTIFICATION_ID, type: "activity", message: "Building game archives", noDismiss: true });
    try {
      await migrateFromOpenIV(gamePath, deployedPaths(deployment));
      // loaded on first use: a deployment that touches no archive and adds no pack never needs them
      let loading: Promise<IArchiveKeys> | undefined;
      const keys = () =>
        (loading ??= loadArchiveKeys({
          exePath: path.join(gamePath, game.exe),
          cacheDir: path.join(util.getVortexPath("userData"), "gta5-archive-keys"),
        }));
      const assembly = await ifExists(readFile(path.join(contentDir, "assembly.xml"), "utf8"));
      const files = await openGameFiles(gamePath, contentDir, keys);
      try {
        const plan = await planDeployment(assembly === undefined ? [] : parseAssembly(assembly), files, archiveExistsIn(gamePath));
        const result = await executeDeployment(plan, {
          gamePath,
          contentDir,
          keys,
          gameDlcList: async () => {
            const content = await files.readOriginal(GAME_DLCLIST_ARCHIVE, GAME_DLCLIST_PATH);
            return content === undefined ? undefined : new TextDecoder().decode(content);
          },
          confirmReplace: (gameRelativePath) => confirmReplace(api, gameRelativePath),
        });
        reportProblems(api, plan.problems, result.skippedPacks);
      } finally {
        await files.close();
      }
    } catch (err) {
      if (err instanceof DeploymentCanceled) {
        api.sendNotification({ type: "info", message: "Game archives not built: deployment canceled" });
      } else {
        api.showErrorNotification("Failed to build game archives", err, { allowReport: !(err instanceof util.UserCanceled) });
      }
    } finally {
      api.dismissNotification(NOTIFICATION_ID);
      api.events.emit("trigger-test-run", DEPLOYED_CHECK_EVENT);
    }
  };
}

/** Removes the archive copies and dlclist Vortex built, restoring files it moved aside. */
export function onDidPurge(api: types.IExtensionApi) {
  return async (profileId: string): Promise<void> => {
    const ours = ourGame(api, profileId);
    if (ours === undefined) {
      return;
    }
    try {
      await purgeDeployment(ours.gamePath);
    } catch (err) {
      api.showErrorNotification("Failed to remove game archives", err);
    }
  };
}
