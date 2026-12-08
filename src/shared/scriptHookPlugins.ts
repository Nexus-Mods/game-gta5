import { readdir, readFile } from "node:fs/promises";
import * as path from "node:path";

import { ifExists } from "./errors";

/** Folders an ASI loader loads plugins from, relative to the game folder. */
const PLUGIN_FOLDERS = ["", "scripts", "plugins"];
/** Plugins built with the ScriptHookV SDK import it under this name. */
const SCRIPTHOOKV_IMPORT = Buffer.from("ScriptHookV.dll", "ascii");

/** The ASI plugins in the game folder that run on ScriptHookV, as paths relative to the game folder. */
export async function scriptHookVPlugins(gamePath: string): Promise<string[]> {
  const listed = await Promise.all(
    PLUGIN_FOLDERS.map(async (folder) => {
      const names = (await ifExists(readdir(path.join(gamePath, folder)))) ?? [];
      return names.filter((name) => path.extname(name).toLowerCase() === ".asi").map((name) => path.join(folder, name));
    }),
  );
  // one at a time, so only one plugin's bytes are held at once
  const users: string[] = [];
  for (const plugin of listed.flat()) {
    if ((await readFile(path.join(gamePath, plugin))).includes(SCRIPTHOOKV_IMPORT)) {
      users.push(plugin);
    }
  }
  return users;
}
