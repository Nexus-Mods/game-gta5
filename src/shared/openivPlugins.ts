import { rename, stat } from "node:fs/promises";
import * as path from "node:path";

import { ifExists } from "./errors";

/** ASI plugins RageOpenV replaces; loaded beside it, both redirect the same archive lookups. */
const OPENIV_PLUGINS = ["OpenIV.asi", "OpenRPF.asi"];

const isFileIn = async (gamePath: string, fileName: string) => (await ifExists(stat(path.join(gamePath, fileName))))?.isFile() === true;

/** The OpenIV plugins in the game folder beside RageOpenV; without RageOpenV they are the only mod loader. */
export async function findOpenIVPlugins(gamePath: string): Promise<string[]> {
  const [hasRageOpenV, ...found] = await Promise.all([
    isFileIn(gamePath, "RageOpenV.asi"),
    ...OPENIV_PLUGINS.map((fileName) => isFileIn(gamePath, fileName)),
  ]);
  return hasRageOpenV ? OPENIV_PLUGINS.filter((_, i) => found[i]) : [];
}

/** Renames each OpenIV plugin in the game folder to `<name>.disabled`, which ASI loaders skip. */
export async function disableOpenIVPlugins(gamePath: string): Promise<void> {
  for (const fileName of await findOpenIVPlugins(gamePath)) {
    await rename(path.join(gamePath, fileName), path.join(gamePath, `${fileName}.disabled`));
  }
}
