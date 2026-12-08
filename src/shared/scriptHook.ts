import { Edition } from "./edition";

export const HookStatus = {
  Missing: "missing",
  Outdated: "outdated",
  Current: "current",
} as const;
export type HookStatus = (typeof HookStatus)[keyof typeof HookStatus];

/** The game build a ScriptHookV file version supports; ScriptHookV encodes "<legacy build>.<rev>.<enhanced build>.<rev>". */
function hookBuildFor(hookVersion: string, edition: Edition): string | undefined {
  const [legacyBuild, legacyRevision, enhancedBuild] = hookVersion.split(".");
  switch (edition) {
    case Edition.Legacy:
      return legacyRevision === undefined ? undefined : `${legacyBuild}.${legacyRevision}`;
    case Edition.Enhanced:
      return enhancedBuild;
    default: {
      const exhausted: never = edition;
      throw new Error(`unknown edition ${String(exhausted)}`);
    }
  }
}

/** The game build a GTA V exe file version ("1.0.<build>.<rev>") names, in the form ScriptHookV compares. */
function gameBuildFor(gameVersion: string, edition: Edition): string | undefined {
  const [, , build, revision] = gameVersion.split(".");
  return edition === Edition.Legacy ? `${build}.${revision}` : build;
}

/** The ScriptHookV zip linked from its download page; the SDK zip beside it is skipped. */
export function scriptHookDownloadUrl(html: string, pageUrl: string): string | undefined {
  const href = /href="([^"]*\/ScriptHookV_\d[^"]*\.zip)"/.exec(html)?.[1];
  return href === undefined ? undefined : new URL(href, pageUrl).href;
}

/**
 * Whether ScriptHookV matches the game. Legacy needs the exact build; on Enhanced a hook for the game's build also
 * runs on its later revisions (1158.13 loads on 1158.16).
 */
export function scriptHookStatus(hookVersion: string | undefined, gameVersion: string, edition: Edition): HookStatus {
  if (hookVersion === undefined || hookVersion === "") {
    return HookStatus.Missing;
  }
  return hookBuildFor(hookVersion, edition) === gameBuildFor(gameVersion, edition) ? HookStatus.Current : HookStatus.Outdated;
}
