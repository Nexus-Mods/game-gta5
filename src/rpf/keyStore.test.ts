import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { sha1 } from "../testing/helpers";
import { sha256Hex } from "./crypto";
import { loadArchiveKeys } from "./keyStore";
import { findKeyByHash } from "./keys";
import { buildMagic } from "./testing/magicBuilder";
import { syntheticKeys } from "./testing/syntheticKeys";

const aesKey = Uint8Array.from({ length: 32 }, (_, i) => (i * 13 + 5) & 0xff);
const magic = buildMagic(syntheticKeys(), aesKey);

describe("loadArchiveKeys", () => {
  let dir: string;
  let exePath: string;
  let fetches: number;
  let searches: number;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "key-store-"));
    exePath = path.join(dir, "GTA5.exe");
    const exe = Buffer.alloc(64 * 1024, 0x11);
    exe.set(aesKey, 8 * 100);
    await writeFile(exePath, exe);
    fetches = 0;
    searches = 0;
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const load = (fetched: Uint8Array = magic) =>
    loadArchiveKeys({
      exePath,
      cacheDir: path.join(dir, "cache"),
      magicSha256: sha256Hex(magic),
      aesKeySha1: sha1(aesKey),
      fetchMagic: async () => {
        fetches++;
        return fetched;
      },
      findKey: async (...args) => {
        searches++;
        return findKeyByHash(...args);
      },
    });

  it("fetches magic.dat and finds the AES key on first use", async () => {
    const keys = await load();

    expect(keys.aesKey).toEqual(aesKey);
    expect(keys.ngKeys).toEqual(syntheticKeys().ngKeys);
    expect([fetches, searches]).toEqual([1, 1]);
  });

  it("reuses the cached magic.dat and AES key while the exe is unchanged", async () => {
    await load();

    const keys = await load();

    expect(keys.aesKey).toEqual(aesKey);
    expect([fetches, searches]).toEqual([1, 1]);
  });

  it("searches the exe again after it changes", async () => {
    await load();
    await utimes(exePath, new Date(2030, 0, 1), new Date(2030, 0, 1));

    await load();

    expect(searches).toBe(2);
  });

  it("rejects a downloaded magic.dat whose hash doesn't match and caches nothing", async () => {
    await expect(load(Uint8Array.from([1, 2, 3]))).rejects.toThrow(/magic\.dat/);

    await expect(readFile(path.join(dir, "cache", "magic.dat"))).rejects.toThrow();
  });

  it("fails clearly when the exe holds no key", async () => {
    await writeFile(exePath, Buffer.alloc(64 * 1024));

    await expect(load()).rejects.toThrow(/AES key/);
  });
});
