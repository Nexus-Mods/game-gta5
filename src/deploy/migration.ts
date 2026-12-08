import { readdir, rm, stat } from "node:fs/promises";
import * as path from "node:path";

import { ifExists } from "../shared/errors";
import { MERGED_CONTENT_PATH, segmentsOf, toSlashes } from "../shared/paths";
import { RECORD_PATH } from "./executor";

/** The bundle the OpenIV-based version handed to OpenIV on every deployment. */
const OPENIV_BUNDLE = `${toSlashes(MERGED_CONTENT_PATH)}/vortex.oiv`;
/** where the merged content lives; the old cleanup kept it */
const MERGED_SOURCE = `${segmentsOf(MERGED_CONTENT_PATH).slice(0, -1).join("/")}/`;

/**
 * The OpenIV-based version let OpenIV write archive copies into `mods\` and deleted everything there it hadn't
 * deployed before each deployment. The first deployment after the switch does that cleanup one last time, so the
 * new deployment starts from what Vortex deployed. Returns the game-relative paths it removed.
 */
export async function migrateFromOpenIV(gamePath: string, deployedPaths: ReadonlySet<string>): Promise<string[]> {
  const at = (gameRelativePath: string) => path.join(gamePath, ...segmentsOf(gameRelativePath));
  if ((await ifExists(stat(at(OPENIV_BUNDLE)))) === undefined || (await ifExists(stat(at(RECORD_PATH)))) !== undefined) {
    return [];
  }
  const deployed = new Set([...deployedPaths].map((deployedPath) => deployedPath.toLowerCase()));
  const entries = await readdir(at("mods"), { recursive: true, withFileTypes: true });
  const removed: string[] = [];
  for (const entry of entries.filter((candidate) => candidate.isFile())) {
    const gameRelative = toSlashes(path.relative(gamePath, path.join(entry.parentPath, entry.name)));
    const keep =
      deployed.has(gameRelative.toLowerCase()) ||
      (gameRelative.startsWith(MERGED_SOURCE) && gameRelative !== OPENIV_BUNDLE) ||
      entry.name.startsWith("__");
    if (!keep) {
      await rm(at(gameRelative), { force: true });
      removed.push(gameRelative);
    }
  }
  return removed;
}
