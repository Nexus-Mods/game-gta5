import type { FileHandle } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";

import { segmentsOf } from "../shared/paths";
import { decryptAes, decryptNg, type IArchiveKeys, ngKeyFor } from "./crypto";
import {
  BLOCK_SIZE,
  DIRECTORY_MARKER,
  ENTRY_SIZE,
  type IRpfDirectory,
  RESOURCE_SIZE_IN_HEADER,
  RPF7_MAGIC,
  RpfEncryption,
  type RpfEntry,
  type RpfFileEntry,
  storedLength,
} from "./format";

export interface IRpfArchive {
  /** name the archive's NG key is derived from: the file name, or the entry name when nested */
  readonly name: string;
  /** byte offset of the archive inside the file */
  readonly start: number;
  readonly encryption: RpfEncryption;
  readonly root: IRpfDirectory;
  readonly keys: IArchiveKeys | undefined;
}

export interface IReadArchiveOptions {
  readonly name: string;
  readonly start?: number;
  /** defaults to the file's size */
  readonly size?: number;
  readonly keys?: IArchiveKeys;
}

async function readAt(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  if (bytesRead !== length) {
    throw new Error(`short read: ${bytesRead} of ${length} bytes at ${position}`);
  }
  return buffer;
}

function decryptToc(data: Uint8Array, options: IReadArchiveOptions, encryption: number, size: number): Uint8Array {
  switch (encryption) {
    case RpfEncryption.None:
    case RpfEncryption.Open:
      return data;
    case RpfEncryption.Aes:
      if (options.keys?.aesKey === undefined) throw new Error(`${options.name} is AES-encrypted and no key was given`);
      return decryptAes(data, options.keys.aesKey);
    default:
      if (options.keys === undefined) throw new Error(`${options.name} is NG-encrypted and no keys were given`);
      return decryptNg(data, ngKeyFor(options.name, size, options.keys), options.keys.decryptTables);
  }
}

function readName(names: Buffer, offset: number): string {
  const end = names.indexOf(0, offset);
  return names.toString("latin1", offset, end === -1 ? names.length : end);
}

/** Reads an archive's header and table of contents. File data is read on demand. */
export async function readArchive(file: FileHandle, options: IReadArchiveOptions): Promise<IRpfArchive> {
  const start = options.start ?? 0;
  const size = options.size ?? (await file.stat()).size;
  const header = await readAt(file, start, 16);
  if (header.readUInt32LE(0) !== RPF7_MAGIC) {
    throw new Error(`${options.name} is not an RPF7 archive`);
  }
  const entryCount = header.readUInt32LE(4);
  const namesLength = header.readUInt32LE(8);
  const encryption = header.readUInt32LE(12) as RpfEncryption;

  const entriesData = Buffer.from(
    decryptToc(await readAt(file, start + 16, entryCount * ENTRY_SIZE), options, encryption, size),
  );
  const names = Buffer.from(
    decryptToc(await readAt(file, start + 16 + entryCount * ENTRY_SIZE, namesLength), options, encryption, size),
  );

  type Raw = { entry: RpfEntry; firstChild?: number; childCount?: number };
  const raw: Raw[] = [];
  for (let i = 0; i < entryCount; i++) {
    const at = i * ENTRY_SIZE;
    const second = entriesData.readUInt32LE(at + 4);
    if (second === DIRECTORY_MARKER) {
      raw.push({
        entry: { kind: "directory", name: readName(names, entriesData.readUInt32LE(at)), children: [] },
        firstChild: entriesData.readUInt32LE(at + 8),
        childCount: entriesData.readUInt32LE(at + 12),
      });
    } else if ((second & 0x80000000) === 0) {
      const encryptedFlag = entriesData.readUInt32LE(at + 12);
      if (encryptedFlag > 1) throw new Error(`${options.name}: bad binary entry ${i}`);
      raw.push({
        entry: {
          kind: "binary",
          name: readName(names, entriesData.readUInt16LE(at)),
          storedSize: entriesData.readUIntLE(at + 2, 3),
          blockOffset: entriesData.readUIntLE(at + 5, 3),
          uncompressedSize: entriesData.readUInt32LE(at + 8),
          encrypted: encryptedFlag === 1,
        },
      });
    } else {
      const name = readName(names, entriesData.readUInt16LE(at));
      const blockOffset = entriesData.readUIntLE(at + 5, 3) & 0x7fffff;
      let storedSize = entriesData.readUIntLE(at + 2, 3);
      if (storedSize === RESOURCE_SIZE_IN_HEADER) {
        const rsc = await readAt(file, start + blockOffset * BLOCK_SIZE, 16);
        storedSize = (rsc[7] | (rsc[14] << 8) | (rsc[5] << 16) | (rsc[2] << 24)) >>> 0;
      }
      raw.push({
        entry: {
          kind: "resource",
          name,
          blockOffset,
          storedSize,
          systemFlags: entriesData.readUInt32LE(at + 8),
          graphicsFlags: entriesData.readUInt32LE(at + 12),
          encrypted: name.toLowerCase().endsWith(".ysc"),
        },
      });
    }
  }

  for (const { entry, firstChild, childCount } of raw) {
    if (entry.kind === "directory") {
      (entry.children as RpfEntry[]).push(...raw.slice(firstChild, firstChild + childCount).map((item) => item.entry));
    }
  }

  const root = raw[0]?.entry;
  if (root?.kind !== "directory") {
    throw new Error(`${options.name}: first entry is not the root directory`);
  }
  return { name: options.name, start, encryption, root, keys: options.keys };
}

/** The entry at a path inside the archive (either separator, any case), or undefined. */
export function findEntry(archive: IRpfArchive, entryPath: string): RpfEntry | undefined {
  let current: RpfEntry = archive.root;
  for (const segment of segmentsOf(entryPath)) {
    if (current.kind !== "directory") return undefined;
    const lower = segment.toLowerCase();
    current = current.children.find((child) => child.name.toLowerCase() === lower);
    if (current === undefined) return undefined;
  }
  return current;
}

function asFileEntry(entry: RpfEntry | undefined): RpfFileEntry {
  if (entry === undefined || entry.kind === "directory") {
    throw new Error(`not a file entry: ${entry?.name}`);
  }
  return entry;
}

/** The entry's bytes as stored on disk (compressed, possibly encrypted; resources keep their RSC7 header). */
export async function readEntryRaw(file: FileHandle, archive: IRpfArchive, entry: RpfEntry | undefined): Promise<Buffer> {
  const fileEntry = asFileEntry(entry);
  return readAt(file, archive.start + fileEntry.blockOffset * BLOCK_SIZE, storedLength(fileEntry));
}

/** A binary file's content: decrypted and inflated. */
export async function extractFile(file: FileHandle, archive: IRpfArchive, entry: RpfEntry | undefined): Promise<Uint8Array> {
  const fileEntry = asFileEntry(entry);
  if (fileEntry.kind !== "binary") {
    throw new Error(`${fileEntry.name} is a resource; read it with readEntryRaw`);
  }
  let data: Uint8Array = await readEntryRaw(file, archive, fileEntry);
  if (fileEntry.encrypted) {
    if (archive.keys === undefined) throw new Error(`${fileEntry.name} is encrypted and no keys were given`);
    data =
      archive.encryption === RpfEncryption.Aes && archive.keys.aesKey !== undefined
        ? decryptAes(data, archive.keys.aesKey)
        : decryptNg(data, ngKeyFor(fileEntry.name, fileEntry.uncompressedSize, archive.keys), archive.keys.decryptTables);
  }
  return new Uint8Array(fileEntry.storedSize > 0 ? inflateRawSync(data) : data);
}

/** Opens an archive stored as a binary entry of another archive. */
export async function openNested(file: FileHandle, parent: IRpfArchive, entry: RpfEntry | undefined): Promise<IRpfArchive> {
  const fileEntry = asFileEntry(entry);
  return readArchive(file, {
    name: fileEntry.name,
    start: parent.start + fileEntry.blockOffset * BLOCK_SIZE,
    size: storedLength(fileEntry),
    keys: parent.keys,
  });
}
