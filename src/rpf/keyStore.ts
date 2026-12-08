import { createHash } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { get } from "node:https";
import * as path from "node:path";

import { ifExists } from "../shared/errors";
import { type IArchiveKeys, sha256Hex } from "./crypto";
import { findKeyByHash, unpackMagic } from "./keys";

/** CodeWalker's key tables; fetched on first use, never bundled. */
export const MAGIC_URL = "https://raw.githubusercontent.com/dexyfex/CodeWalker/master/CodeWalker.Core/Resources/magic.dat";
export const MAGIC_SHA256 = "dc35981f822e892ced3aa81d31e7a96927d573ee28f67417592b5afeaf330832";
/** SHA-1 of the game's AES key, the same in Legacy's GTA5.exe and Enhanced's GTA5_Enhanced.exe. */
export const AES_KEY_SHA1 = Uint8Array.from([
  0xa0, 0x79, 0x61, 0x28, 0xa7, 0x75, 0x72, 0x0a, 0xc2, 0x04, 0xd9, 0x81, 0x9f, 0x68, 0xc1, 0x72, 0xe3, 0x95, 0x2c, 0x6d,
]);
const AES_KEY_LENGTH = 32;

export interface ILoadKeysOptions {
  readonly exePath: string;
  /** folder for magic.dat and the AES key found per exe */
  readonly cacheDir: string;
  readonly magicSha256?: string;
  readonly aesKeySha1?: Uint8Array;
  readonly fetchMagic?: () => Promise<Uint8Array>;
  readonly findKey?: typeof findKeyByHash;
}

function download(url: string, redirects = 3): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    get(url, (response) => {
      const location = response.headers.location;
      if (response.statusCode !== undefined && response.statusCode >= 300 && response.statusCode < 400 && location !== undefined && redirects > 0) {
        response.resume();
        download(location, redirects - 1).then(resolve, reject);
        return;
      }
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error(`downloading ${url} failed with HTTP ${response.statusCode}`));
        return;
      }
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks))));
      response.on("error", reject);
    }).on("error", reject);
  });
}

const sha1Matches = (data: Uint8Array, expected: Uint8Array) => createHash("sha1").update(data).digest().equals(Buffer.from(expected));

async function loadMagic(options: ILoadKeysOptions, expectedSha256: string): Promise<Uint8Array> {
  const cached = path.join(options.cacheDir, "magic.dat");
  const existing = await ifExists(readFile(cached));
  if (existing !== undefined && sha256Hex(existing) === expectedSha256) {
    return new Uint8Array(existing);
  }
  const fetched = await (options.fetchMagic ?? (() => download(MAGIC_URL)))();
  if (sha256Hex(fetched) !== expectedSha256) {
    throw new Error(`the downloaded magic.dat does not match the expected version (sha256 ${sha256Hex(fetched)})`);
  }
  await mkdir(options.cacheDir, { recursive: true });
  await writeFile(`${cached}.tmp`, fetched);
  await rename(`${cached}.tmp`, cached);
  return fetched;
}

async function loadAesKey(options: ILoadKeysOptions, expectedSha1: Uint8Array): Promise<Uint8Array> {
  const exe = await stat(options.exePath);
  const cacheName = `aes-key-${sha256Hex(path.resolve(options.exePath).toLowerCase()).slice(0, 16)}.json`;
  const cachePath = path.join(options.cacheDir, cacheName);
  const cached = await ifExists(readFile(cachePath));
  if (cached !== undefined) {
    const entry = JSON.parse(cached.toString("utf8")) as { size: number; mtimeMs: number; key: string };
    const key = new Uint8Array(Buffer.from(entry.key, "hex"));
    if (entry.size === exe.size && entry.mtimeMs === exe.mtimeMs && sha1Matches(key, expectedSha1)) {
      return key;
    }
  }
  const key = await (options.findKey ?? findKeyByHash)(options.exePath, expectedSha1, AES_KEY_LENGTH);
  if (key === undefined) {
    throw new Error(`no AES key found in ${options.exePath}; the game version may not be supported`);
  }
  await mkdir(options.cacheDir, { recursive: true });
  await writeFile(cachePath, JSON.stringify({ size: exe.size, mtimeMs: exe.mtimeMs, key: Buffer.from(key).toString("hex") }));
  return key;
}

/**
 * The keys for reading the game's NG-encrypted archives: the AES key found in the game's exe and the tables in
 * CodeWalker's magic.dat, both cached in `cacheDir`.
 */
export async function loadArchiveKeys(options: ILoadKeysOptions): Promise<IArchiveKeys> {
  const magic = await loadMagic(options, options.magicSha256 ?? MAGIC_SHA256);
  const aesKey = await loadAesKey(options, options.aesKeySha1 ?? AES_KEY_SHA1);
  return { ...unpackMagic(magic, aesKey), aesKey };
}
