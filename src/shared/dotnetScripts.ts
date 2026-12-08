import { readdir, stat } from "node:fs/promises";
import * as path from "node:path";

import { ifExists } from "./errors";

/** Script files ScriptHookVDotNet loads from the scripts folder. */
const DOTNET_SCRIPT_EXTENSIONS = new Set([".dll", ".cs", ".vb"]);

/** Whether the game folder has .NET scripts but no ScriptHookVDotNet to run them. */
export async function needsScriptHookVDotNet(gamePath: string): Promise<boolean> {
  if ((await ifExists(stat(path.join(gamePath, "ScriptHookVDotNet.asi")))) !== undefined) {
    return false;
  }
  const scripts = (await ifExists(readdir(path.join(gamePath, "scripts")))) ?? [];
  return scripts.some((fileName) => DOTNET_SCRIPT_EXTENSIONS.has(path.extname(fileName).toLowerCase()));
}
