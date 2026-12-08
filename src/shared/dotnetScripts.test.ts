import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { needsScriptHookVDotNet } from "./dotnetScripts";

describe("needsScriptHookVDotNet", () => {
  let gamePath: string;
  const put = async (...segments: string[]) => {
    const filePath = path.join(gamePath, ...segments);
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, "x");
  };

  beforeEach(async () => {
    gamePath = await mkdtemp(path.join(tmpdir(), "dotnet-scripts-"));
  });
  afterEach(async () => {
    await rm(gamePath, { recursive: true, force: true });
  });

  it.each(["DismembermentRevanced.dll", "Blood.cs", "Tool.vb"])("needs it for a .NET script like %s in the scripts folder", async (script) => {
    await put("scripts", script);

    expect(await needsScriptHookVDotNet(gamePath)).toBe(true);
  });

  it("doesn't need it once ScriptHookVDotNet is installed", async () => {
    await put("scripts", "DismembermentRevanced.dll");
    await put("ScriptHookVDotNet.asi");

    expect(await needsScriptHookVDotNet(gamePath)).toBe(false);
  });

  it("doesn't need it without .NET scripts", async () => {
    await put("scripts", "DismembermentRevanced.ini");

    expect(await needsScriptHookVDotNet(gamePath)).toBe(false);
  });
});
