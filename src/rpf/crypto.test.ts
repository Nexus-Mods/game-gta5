import { describe, expect, it } from "vitest";

import vectors from "./__fixtures__/vectors.json";
import { decryptNg, dotnetRandomBytes, jenkinsHash, nameHash, ngKeyFor } from "./crypto";
import { fromHex } from "../testing/helpers";
import { syntheticKeys } from "./testing/syntheticKeys";

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

describe("dotnetRandomBytes", () => {
  it.each(vectors.random)("matches .NET System.Random($seed).NextBytes", ({ seed, bytes }) => {
    expect(hex(dotnetRandomBytes(seed, 64))).toBe(bytes);
  });
});

describe("jenkinsHash", () => {
  it.each(vectors.jenkins)("hashes '$text' like CodeWalker's JenkHash", ({ text, hash }) => {
    expect(jenkinsHash(new TextEncoder().encode(text))).toBe(hash);
  });
});

describe("nameHash", () => {
  it.each(vectors.nameHash)("hashes '$name' like CodeWalker's GTA5Hash", ({ name, hash }) => {
    expect(nameHash(name, syntheticKeys().hashLut)).toBe(hash);
  });
});

describe("ngKeyFor", () => {
  it.each(vectors.ngKeyIndex)("picks the key CodeWalker picks for '$name'", ({ name, length, key }) => {
    expect(hex(ngKeyFor(name, length, syntheticKeys()))).toBe(key);
  });
});

describe("decryptNg", () => {
  it.each(vectors.ngDecrypt)("decrypts like CodeWalker with key $keyIndex, leaving the partial tail block", ({ keyIndex, input, output }) => {
    const keys = syntheticKeys();

    expect(hex(decryptNg(fromHex(input), keys.ngKeys[keyIndex], keys.decryptTables))).toBe(output);
  });
});
