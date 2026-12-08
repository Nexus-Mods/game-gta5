import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { exists } from "../testing/helpers";
import { disableOpenIVPlugins, findOpenIVPlugins } from "./openivPlugins";

describe("OpenIV plugins", () => {
  let gamePath: string;
  const at = (fileName: string) => path.join(gamePath, fileName);

  beforeEach(async () => {
    gamePath = await mkdtemp(path.join(tmpdir(), "openiv-plugins-"));
    await writeFile(at("RageOpenV.asi"), "x");
  });
  afterEach(async () => {
    await rm(gamePath, { recursive: true, force: true });
  });

  it("finds OpenIV.asi and OpenRPF.asi in the game folder", async () => {
    await writeFile(at("OpenIV.asi"), "x");
    await writeFile(at("OpenRPF.asi"), "x");

    expect(await findOpenIVPlugins(gamePath)).toEqual(["OpenIV.asi", "OpenRPF.asi"]);
  });

  it("finds nothing when only RageOpenV is installed", async () => {
    expect(await findOpenIVPlugins(gamePath)).toEqual([]);
  });

  it("leaves OpenIV.asi alone while RageOpenV isn't installed, as it is the only mod loader", async () => {
    await rm(at("RageOpenV.asi"));
    await writeFile(at("OpenIV.asi"), "x");

    expect(await findOpenIVPlugins(gamePath)).toEqual([]);
  });

  it("disables a plugin by renaming it, so it can be renamed back", async () => {
    await writeFile(at("OpenIV.asi"), "x");

    await disableOpenIVPlugins(gamePath);

    expect(await exists(at("OpenIV.asi"))).toBe(false);
    expect(await exists(at("OpenIV.asi.disabled"))).toBe(true);
  });
});
