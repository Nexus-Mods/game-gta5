import { createHash } from "node:crypto";
import { open } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";

import { decryptAes, dotnetRandomBytes, type INgKeys, jenkinsHash } from "./crypto";

/** magic.dat's unpacked layout: NG keys, decrypt tables, hash table, then the AWC key */
export const NG_KEYS_LENGTH = 101 * 272;
export const DECRYPT_TABLES_LENGTH = 17 * 16 * 256 * 4;
const HASH_LUT_LENGTH = 256;
const AWC_KEY_LENGTH = 16;
const SEARCH_ALIGNMENT = 8;
const SEARCH_CHUNK = 1024 * 1024;

/** Unpacks CodeWalker's magic.dat, which is scrambled and encrypted with the game's AES key. */
export function unpackMagic(magic: Uint8Array, aesKey: Uint8Array): INgKeys {
  const noise = dotnetRandomBytes(jenkinsHash(aesKey) | 0, magic.length * 4);
  const encrypted = magic.map((byte, i) => {
    let value = byte;
    for (let row = 0; row < 4; row++) value -= noise[row * magic.length + i];
    return value & 0xff;
  });

  const data = new Uint8Array(inflateRawSync(decryptAes(encrypted, aesKey)));
  const expected = NG_KEYS_LENGTH + DECRYPT_TABLES_LENGTH + HASH_LUT_LENGTH + AWC_KEY_LENGTH;
  if (data.length < expected) {
    throw new Error(`magic.dat unpacked to ${data.length} bytes, expected ${expected}`);
  }

  const ngKeys = Array.from({ length: 101 }, (_, i) => data.slice(i * 272, (i + 1) * 272));
  const tablesView = new DataView(data.buffer, data.byteOffset + NG_KEYS_LENGTH, DECRYPT_TABLES_LENGTH);
  const decryptTables = Array.from({ length: 17 }, (_, round) =>
    Array.from({ length: 16 }, (_, table) =>
      Uint32Array.from({ length: 256 }, (_, b) => tablesView.getUint32(((round * 16 + table) * 256 + b) * 4, true)),
    ),
  );
  const lutStart = NG_KEYS_LENGTH + DECRYPT_TABLES_LENGTH;
  return {
    ngKeys,
    decryptTables,
    hashLut: data.slice(lutStart, lutStart + HASH_LUT_LENGTH),
  };
}

/** Finds the `length` bytes at an 8-byte aligned offset of a file whose SHA-1 is `sha1`. */
export async function findKeyByHash(filePath: string, sha1: Uint8Array, length: number): Promise<Uint8Array | undefined> {
  const wanted = Buffer.from(sha1);
  const file = await open(filePath, "r");
  try {
    const { size } = await file.stat();
    const buffer = Buffer.alloc(SEARCH_CHUNK + length);
    for (let chunkStart = 0; chunkStart < size; chunkStart += SEARCH_CHUNK) {
      const { bytesRead } = await file.read(buffer, 0, buffer.length, chunkStart);
      for (let offset = 0; offset < SEARCH_CHUNK && offset + length <= bytesRead; offset += SEARCH_ALIGNMENT) {
        const candidate = buffer.subarray(offset, offset + length);
        if (createHash("sha1").update(candidate).digest().equals(wanted)) {
          return new Uint8Array(candidate);
        }
      }
    }
    return undefined;
  } finally {
    await file.close();
  }
}
