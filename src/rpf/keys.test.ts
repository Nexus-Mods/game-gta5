import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { sha1 } from "../testing/helpers";
import { findKeyByHash, unpackMagic } from "./keys";
import { buildMagic } from "./testing/magicBuilder";
import { syntheticKeys } from "./testing/syntheticKeys";

const aesKey = Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 11) & 0xff);

describe("unpackMagic", () => {
  it("recovers the NG keys, decrypt tables and hash table", () => {
    const keys = syntheticKeys();

    const unpacked = unpackMagic(buildMagic(keys, aesKey), aesKey);

    expect(unpacked.ngKeys).toEqual(keys.ngKeys);
    expect(unpacked.decryptTables).toEqual(keys.decryptTables);
    expect(unpacked.hashLut).toEqual(keys.hashLut);
  });

  it("rejects a magic file unpacked with the wrong AES key", () => {
    const magic = buildMagic(syntheticKeys(), aesKey);

    expect(() => unpackMagic(magic, aesKey.map((byte) => byte ^ 1))).toThrow();
  });
});

describe("findKeyByHash", () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir !== undefined) await rm(dir, { recursive: true, force: true });
  });

  async function exeWith(key: Uint8Array, offset: number, size: number): Promise<string> {
    dir = await mkdtemp(path.join(tmpdir(), "rpf-keys-"));
    const exe = Buffer.alloc(size, 0x5a);
    exe.set(key, offset);
    const exePath = path.join(dir, "game.exe");
    await writeFile(exePath, exe);
    return exePath;
  }

  it("finds a key stored at an 8-byte aligned offset", async () => {
    const exePath = await exeWith(aesKey, 3 * 1024 * 1024 + 8 * 1001, 5 * 1024 * 1024);

    expect(await findKeyByHash(exePath, sha1(aesKey), 32)).toEqual(aesKey);
  });

  it("finds a key that straddles two read chunks", async () => {
    const exePath = await exeWith(aesKey, 1024 * 1024 - 16, 2 * 1024 * 1024);

    expect(await findKeyByHash(exePath, sha1(aesKey), 32)).toEqual(aesKey);
  });

  it("finds nothing when the key is absent", async () => {
    const exePath = await exeWith(new Uint8Array(32), 0, 1024 * 1024);

    expect(await findKeyByHash(exePath, sha1(aesKey), 32)).toBeUndefined();
  });
});
