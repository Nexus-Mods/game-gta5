import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { scriptHookVPlugins } from "./scriptHookPlugins";

describe("scriptHookVPlugins", () => {
  let gamePath: string;
  const put = async (contents: string, ...segments: string[]) => {
    const filePath = path.join(gamePath, ...segments);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, contents);
  };
  const onScriptHookV = "MZ KERNEL32.dll ScriptHookV.dll";

  beforeEach(async () => {
    gamePath = await mkdtemp(path.join(tmpdir(), "scripthook-plugins-"));
  });
  afterEach(async () => {
    await rm(gamePath, { recursive: true, force: true });
  });

  it("finds the plugins built on ScriptHookV in every folder an ASI loader loads from", async () => {
    await put(onScriptHookV, "zz_Menyoo.asi");
    await put(onScriptHookV, "scripts", "NativeTrainer.asi");
    await put(onScriptHookV, "plugins", "ScriptHookVDotNet.asi");

    expect((await scriptHookVPlugins(gamePath)).sort()).toEqual(
      [path.join("plugins", "ScriptHookVDotNet.asi"), path.join("scripts", "NativeTrainer.asi"), "zz_Menyoo.asi"],
    );
  });

  it("finds nothing when the plugins don't use ScriptHookV", async () => {
    await put("MZ KERNEL32.dll", "RageOpenV.asi");
    await put("MZ KERNEL32.dll", "DismembermentASI.asi");

    expect(await scriptHookVPlugins(gamePath)).toEqual([]);
  });

  it("only looks at ASI plugins", async () => {
    await put(onScriptHookV, "scripts", "MyScript.dll");
    await put(onScriptHookV, "readme.txt");

    expect(await scriptHookVPlugins(gamePath)).toEqual([]);
  });
});
