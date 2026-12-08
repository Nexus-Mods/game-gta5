import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { utf8 as decode } from "../testing/helpers";
import { archiveExistsIn, openGameFiles } from "./gameFiles";

const fixturePath = path.join(__dirname, "..", "rpf", "__fixtures__", "codewalker-open.rpf");

describe("openGameFiles", () => {
  let root: string;
  let gamePath: string;
  let contentDir: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "game-files-"));
    gamePath = path.join(root, "game");
    contentDir = path.join(root, "content");
    await mkdir(path.join(gamePath, "update"), { recursive: true });
    await mkdir(path.join(contentDir, "mod1"), { recursive: true });
    await copyFile(fixturePath, path.join(gamePath, "update", "update.rpf"));
    await writeFile(path.join(gamePath, "commandline.txt"), "-windowed");
    await writeFile(path.join(contentDir, "mod1", "a.txt"), "from mod");
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("reads archive members, files in nested archives and loose game files", async () => {
    const files = await openGameFiles(gamePath, contentDir, async () => undefined);
    try {
      expect(decode(await files.readOriginal("update/update.rpf", "zeta.txt"))).toBe("last");
      expect(decode(await files.readOriginal("update/update.rpf", "x64/nested.rpf/inner.txt"))).toBe("inside nested");
      expect(decode(await files.readOriginal(undefined, "commandline.txt"))).toBe("-windowed");
    } finally {
      await files.close();
    }
  });

  it("returns undefined for files the game doesn't have", async () => {
    const files = await openGameFiles(gamePath, contentDir, async () => undefined);
    try {
      expect(await files.readOriginal("update/update.rpf", "missing.txt")).toBeUndefined();
      expect(await files.readOriginal("update/update.rpf", "x64/nested.rpf/missing.txt")).toBeUndefined();
      expect(await files.readOriginal("x64/none.rpf", "a.txt")).toBeUndefined();
      expect(await files.readOriginal(undefined, "missing.txt")).toBeUndefined();
    } finally {
      await files.close();
    }
  });

  it("reads mod sources from the merged content folder", async () => {
    const files = await openGameFiles(gamePath, contentDir, async () => undefined);
    try {
      expect(decode(await files.readSource("mod1\\a.txt"))).toBe("from mod");
    } finally {
      await files.close();
    }
  });

  it("tells which archives the game has", async () => {
    const exists = archiveExistsIn(gamePath);

    expect(await exists("update/update.rpf")).toBe(true);
    expect(await exists("x64/none.rpf")).toBe(false);
  });
});
