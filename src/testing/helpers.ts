import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";

import type { types } from "@nexusmods/vortex-api";

export const text = (value: string) => new TextEncoder().encode(value);

export const utf8 = (bytes: Uint8Array | undefined) => (bytes === undefined ? undefined : new TextDecoder().decode(bytes));

export const fromHex = (value: string) => new Uint8Array(Buffer.from(value, "hex"));

export const sha1 = (bytes: Uint8Array) => createHash("sha1").update(bytes).digest();

export const exists = async (filePath: string) => stat(filePath).then(() => true, () => false);

/** The parts of a Vortex mod the extension reads. */
export const aMod = (overrides: Partial<Pick<types.IMod, "id" | "type" | "attributes">> = {}): Pick<types.IMod, "id" | "type" | "attributes"> => ({
  id: "avantcps",
  type: "",
  attributes: {},
  ...overrides,
});
