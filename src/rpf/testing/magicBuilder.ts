import { createCipheriv } from "node:crypto";
import { deflateRawSync } from "node:zlib";

import { dotnetRandomBytes, type INgKeys, jenkinsHash } from "../crypto";
import { DECRYPT_TABLES_LENGTH } from "../keys";

/** Packs key material the way CodeWalker's magic.dat is packed, so unpacking can be tested without game data. */
export function buildMagic(keys: INgKeys, aesKey: Uint8Array): Uint8Array {
  const awcKey = new Uint8Array(16);
  const tables = new Uint8Array(DECRYPT_TABLES_LENGTH);
  const tablesView = new DataView(tables.buffer);
  keys.decryptTables.forEach((round, r) =>
    round.forEach((table, t) =>
      table.forEach((value, b) => tablesView.setUint32(((r * 16 + t) * 256 + b) * 4, value, true)),
    ),
  );
  const payload = Buffer.concat([...keys.ngKeys, tables, keys.hashLut, awcKey]);
  const deflated = new Uint8Array(deflateRawSync(payload));

  const encrypted = new Uint8Array(deflated);
  const whole = deflated.length - (deflated.length % 16);
  const cipher = createCipheriv("aes-256-ecb", aesKey, null).setAutoPadding(false);
  encrypted.set(cipher.update(deflated.subarray(0, whole)), 0);

  const noise = dotnetRandomBytes(jenkinsHash(aesKey) | 0, encrypted.length * 4);
  return encrypted.map((byte, i) => {
    let value = byte;
    for (let row = 0; row < 4; row++) value += noise[row * encrypted.length + i];
    return value & 0xff;
  });
}
