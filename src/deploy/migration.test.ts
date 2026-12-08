import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { exists } from "../testing/helpers";
import { migrateFromOpenIV } from "./migration";

describe("migrateFromOpenIV", () => {
  let gamePath: string;
  const at = (...segments: string[]) => path.join(gamePath, ...segments);
  const put = async (...segments: string[]) => {
    await mkdir(path.dirname(at(...segments)), { recursive: true });
    await writeFile(at(...segments), "x");
  };

  beforeEach(async () => {
    gamePath = await mkdtemp(path.join(tmpdir(), "migration-"));
    await put("mods", "update", "update.rpf");
    await put("mods", "x64v.rpf");
    await put("mods", "update", "x64", "dlcpacks", "avantcps", "dlc.rpf");
    await put("mods", "source", "content", "assembly.xml");
    await put("mods", "source", "content", "mod1", "car.yft");
    await put("GTA5.exe");
  });
  afterEach(async () => {
    await rm(gamePath, { recursive: true, force: true });
  });

  it("removes what OpenIV wrote into mods once, keeping deployed files and the merged content", async () => {
    await put("mods", "source", "content", "vortex.oiv");

    const removed = await migrateFromOpenIV(gamePath, new Set(["mods/update/x64/dlcpacks/avantcps/dlc.rpf"]));

    expect(removed.sort()).toEqual(["mods/source/content/vortex.oiv", "mods/update/update.rpf", "mods/x64v.rpf"]);
    expect(await exists(at("mods", "update", "x64", "dlcpacks", "avantcps", "dlc.rpf"))).toBe(true);
    expect(await exists(at("mods", "source", "content", "mod1", "car.yft"))).toBe(true);
    expect(await exists(at("GTA5.exe"))).toBe(true);
  });

  it("does nothing when the OpenIV-based version never deployed here", async () => {
    expect(await migrateFromOpenIV(gamePath, new Set())).toEqual([]);
    expect(await exists(at("mods", "update", "update.rpf"))).toBe(true);
  });

  it("does nothing once the new deployment record exists", async () => {
    await put("mods", "source", "content", "vortex.oiv");
    await put("mods", "vortex-deployment.json");

    expect(await migrateFromOpenIV(gamePath, new Set())).toEqual([]);
  });
});
