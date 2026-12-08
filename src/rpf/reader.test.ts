import { open } from "node:fs/promises";
import * as path from "node:path";
import { inflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { fromHex, utf8 } from "../testing/helpers";
import fixture from "./__fixtures__/codewalker-open.json";
import { extractFile, findEntry, openNested, readArchive, readEntryRaw, type IRpfArchive } from "./reader";

const fixturePath = path.join(__dirname, "__fixtures__", "codewalker-open.rpf");

describe("reader on an OPEN archive written by CodeWalker", () => {
  let file: Awaited<ReturnType<typeof open>>;
  let archive: IRpfArchive;

  beforeEach(async () => {
    file = await open(fixturePath, "r");
    archive = await readArchive(file, { name: "codewalker-open.rpf" });
  });
  afterEach(async () => {
    await file.close();
  });

  it("reads the directory tree", () => {
    const names = archive.root.children.map((entry) => `${entry.kind}:${entry.name}`);

    expect(names.sort()).toEqual(["binary:Alpha.txt", "binary:zeta.txt", "directory:common", "directory:x64"]);
  });

  it("extracts stored and compressed binary files", async () => {
    for (const [filePath, contentHex] of Object.entries(fixture.files).filter(([p]) => !p.includes(".rpf/"))) {
      expect(await extractFile(file, archive, findEntry(archive, filePath))).toEqual(new Uint8Array(fromHex(contentHex)));
    }
    const bigMeta = await extractFile(file, archive, findEntry(archive, "common/data/big.meta"));
    expect(bigMeta.length).toBe(fixture.bigMetaLength);
    expect(utf8(bigMeta.subarray(0, 8))).toBe("abcdefga");
  });

  it("finds entries ignoring case and path separator style", () => {
    expect(findEntry(archive, "COMMON\\Data\\DLCLIST.xml")?.name).toBe("dlclist.xml");
    expect(findEntry(archive, "common/missing.xml")).toBeUndefined();
  });

  it("opens a nested archive and extracts from it", async () => {
    const nested = await openNested(file, archive, findEntry(archive, "x64/nested.rpf"));

    expect(utf8(await extractFile(file, nested, findEntry(nested, "inner.txt")))).toBe("inside nested");
  });

  it("reads a resource's flags and its raw RSC7 bytes", async () => {
    const entry = findEntry(archive, fixture.resource.path);
    if (entry?.kind !== "resource") throw new Error(`expected a resource, got ${entry?.kind}`);

    const raw = await readEntryRaw(file, archive, entry);

    expect(entry.systemFlags).toBe(fixture.resource.systemFlags);
    expect(entry.graphicsFlags).toBe(fixture.resource.graphicsFlags);
    expect(raw.readUInt32LE(0)).toBe(0x37435352);
    expect(new Uint8Array(inflateRawSync(raw.subarray(16)))).toEqual(new Uint8Array(fromHex(fixture.resource.payload)));
  });
});
