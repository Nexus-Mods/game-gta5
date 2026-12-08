import type { INgKeys } from "../crypto";

/** The integer mix tools/rpf-vectors uses to fill its synthetic tables (no game data). */
function mix(input: number): number {
  let value = input >>> 0;
  value ^= value >>> 16;
  value = Math.imul(value, 0x7feb352d) >>> 0;
  value ^= value >>> 15;
  value = Math.imul(value, 0x846ca68b) >>> 0;
  value ^= value >>> 16;
  return value >>> 0;
}

/** The synthetic key material tools/rpf-vectors hands CodeWalker. */
export function syntheticKeys(): INgKeys {
  const hashLut = Uint8Array.from({ length: 256 }, (_, i) => mix(i + 0x1000) & 0xff);
  const decryptTables = Array.from({ length: 17 }, (_, round) =>
    Array.from({ length: 16 }, (_, table) =>
      Uint32Array.from({ length: 256 }, (_, byte) => mix((round << 16) | (table << 8) | byte)),
    ),
  );
  const ngKeys = Array.from({ length: 101 }, (_, keyIndex) => {
    const key = new Uint8Array(272);
    const view = new DataView(key.buffer);
    for (let offset = 0; offset < 272; offset += 4) {
      view.setUint32(offset, mix(0x20000 + keyIndex * 272 + offset), true);
    }
    return key;
  });
  return { hashLut, decryptTables, ngKeys };
}
