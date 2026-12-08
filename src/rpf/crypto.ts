import { createDecipheriv, createHash } from "node:crypto";

/** Key material for reading NG-encrypted RPF7 archives (unpacked from CodeWalker's magic.dat by keys.ts). */
export interface INgKeys {
  /** 256-byte lookup table of the archive name hash */
  readonly hashLut: Uint8Array;
  /** 17 rounds x 16 tables x 256 entries */
  readonly decryptTables: ReadonlyArray<ReadonlyArray<Uint32Array>>;
  /** 101 keys of 272 bytes */
  readonly ngKeys: readonly Uint8Array[];
}

/** Everything needed to read the game's archives; the AES key only matters for AES-encrypted ones. */
export interface IArchiveKeys extends INgKeys {
  readonly aesKey?: Uint8Array;
}

const NG_KEY_COUNT = 101;

export const sha256Hex = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");

/** AES-256-ECB without padding; a trailing partial block is left as it is, as the game does. */
export function decryptAes(data: Uint8Array, aesKey: Uint8Array): Uint8Array {
  const result = new Uint8Array(data);
  const whole = data.length - (data.length % 16);
  const decipher = createDecipheriv("aes-256-ecb", aesKey, null).setAutoPadding(false);
  result.set(decipher.update(data.subarray(0, whole)), 0);
  return result;
}

/** The bytes .NET's `new System.Random(seed).NextBytes(buffer)` produces (Knuth's subtractive generator). */
export function dotnetRandomBytes(seed: number, count: number): Uint8Array {
  const MBIG = 0x7fffffff;
  const MSEED = 161803398;
  const seedArray = new Int32Array(56);
  let mj = MSEED - (seed === -0x80000000 ? MBIG : Math.abs(seed));
  seedArray[55] = mj;
  let mk = 1;
  for (let i = 1; i < 55; i++) {
    const ii = (21 * i) % 55;
    seedArray[ii] = mk;
    mk = mj - mk;
    if (mk < 0) mk += MBIG;
    mj = seedArray[ii];
  }
  for (let k = 1; k < 5; k++) {
    for (let i = 1; i < 56; i++) {
      seedArray[i] -= seedArray[1 + ((i + 30) % 55)];
      if (seedArray[i] < 0) seedArray[i] += MBIG;
    }
  }

  let inext = 0;
  let inextp = 21;
  const result = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    if (++inext >= 56) inext = 1;
    if (++inextp >= 56) inextp = 1;
    let sample = seedArray[inext] - seedArray[inextp];
    if (sample === MBIG) sample--;
    if (sample < 0) sample += MBIG;
    seedArray[inext] = sample;
    result[i] = sample & 0xff;
  }
  return result;
}

/** Jenkins one-at-a-time hash over bytes (CodeWalker's `JenkHash.GenHash(byte[])`). */
export function jenkinsHash(data: Uint8Array): number {
  let hash = 0;
  for (const byte of data) {
    hash = (hash + byte) >>> 0;
    hash = (hash + (hash << 10)) >>> 0;
    hash = (hash ^ (hash >>> 6)) >>> 0;
  }
  hash = (hash + (hash << 3)) >>> 0;
  hash = (hash ^ (hash >>> 11)) >>> 0;
  hash = (hash + (hash << 15)) >>> 0;
  return hash;
}

/** The hash an archive's name contributes to choosing its NG key. */
export function nameHash(name: string, hashLut: Uint8Array): number {
  let result = 0;
  for (let i = 0; i < name.length; i++) {
    const temp = Math.imul(1025, hashLut[name.charCodeAt(i) & 0xff] + result) >>> 0;
    result = ((temp >>> 6) ^ temp) >>> 0;
  }
  const nine = Math.imul(9, result) >>> 0;
  return Math.imul(32769, (nine >>> 11) ^ nine) >>> 0;
}

/** The NG key for an archive or file, chosen by its name and length. */
export function ngKeyFor(name: string, length: number, keys: INgKeys): Uint8Array {
  return keys.ngKeys[((nameHash(name, keys.hashLut) + length + 61) >>> 0) % NG_KEY_COUNT];
}

/*
 * NG decryption below is ported from CodeWalker's GTACrypto.cs:
 *
 * Copyright(c) 2015 Neodymium
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
 * documentation files (the "Software"), to deal in the Software without restriction, including without limitation
 * the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
 * to permit persons to whom the Software is furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all copies or substantial portions of
 * the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
 * THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
 * CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
 * IN THE SOFTWARE.
 */

/** Which input bytes feed each output word in rounds 3-15; rounds 1, 2 and 17 read the bytes in order. */
const ROUND_B_BYTES = [
  [0, 7, 10, 13],
  [1, 4, 11, 14],
  [2, 5, 8, 15],
  [3, 6, 9, 12],
];
const ROUND_A_BYTES = [
  [0, 1, 2, 3],
  [4, 5, 6, 7],
  [8, 9, 10, 11],
  [12, 13, 14, 15],
];

/** One round from the 16-byte `input` block into the 16-byte block `outputView` views. */
function decryptRound(
  input: Uint8Array,
  outputView: DataView,
  subKey: Uint32Array,
  tables: ReadonlyArray<Uint32Array>,
  byteOrder: number[][],
): void {
  for (let word = 0; word < 4; word++) {
    const order = byteOrder[word];
    const value =
      tables[order[0]][input[order[0]]] ^
      tables[order[1]][input[order[1]]] ^
      tables[order[2]][input[order[2]]] ^
      tables[order[3]][input[order[3]]] ^
      subKey[word];
    outputView.setUint32(word * 4, value >>> 0, true);
  }
}

/** Decrypts NG data; a trailing partial block is copied unchanged, as the game does. */
export function decryptNg(data: Uint8Array, key: Uint8Array, decryptTables: INgKeys["decryptTables"]): Uint8Array {
  const keyView = new DataView(key.buffer, key.byteOffset, key.byteLength);
  const subKeys = Array.from({ length: 17 }, (_, round) =>
    Uint32Array.from({ length: 4 }, (_, word) => keyView.getUint32((round * 4 + word) * 4, true)),
  );

  const result = new Uint8Array(data);
  const buffers = [new Uint8Array(16), new Uint8Array(16)];
  const views = buffers.map((buffer) => new DataView(buffer.buffer));
  for (let offset = 0; offset + 16 <= data.length; offset += 16) {
    let input = data.subarray(offset, offset + 16);
    for (let round = 0; round < 17; round++) {
      const target = round % 2;
      const byteOrder = round < 2 || round === 16 ? ROUND_A_BYTES : ROUND_B_BYTES;
      decryptRound(input, views[target], subKeys[round], decryptTables[round], byteOrder);
      input = buffers[target];
    }
    result.set(input, offset);
  }
  return result;
}
