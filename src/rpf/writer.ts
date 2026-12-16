import { type FileHandle, open } from "node:fs/promises";
import { deflateRawSync } from "node:zlib";

import {
  BLOCK_SIZE,
  DIRECTORY_MARKER,
  ENTRY_SIZE,
  headerLength,
  RESOURCE_SIZE_IN_HEADER,
  resourceHeaderWithSize,
  RPF7_MAGIC,
  RpfEncryption,
  RSC7_MAGIC,
  type RpfEntry,
  type RpfFileEntry,
  storedLength,
} from "./format";
import { isArchiveName, segmentsOf } from "../shared/paths";
import { findEntry, type IRpfArchive, openNested } from "./reader";

/** Changes to apply to an archive. Paths use either separator, any case; a path through a nested `.rpf` edits that archive. */
export interface IArchiveChanges {
  readonly put: ReadonlyMap<string, Uint8Array>;
  readonly remove: ReadonlySet<string>;
}

const MAX_STORED_SIZE = 0xffffff;
const MAX_BINARY_BLOCK = 0xffffff;
const MAX_RESOURCE_BLOCK = 0x7fffff;
const MAX_NAMES_LENGTH = 0x10000;
const COPY_CHUNK = 4 * 1024 * 1024;
/** Kept as stored bytes, the way the game and CodeWalker expect them. */
const UNCOMPRESSED_EXTENSIONS = [".rpf", ".awc"];

/** A new binary or resource holds its bytes as stored on disk in `data`; a resource's size is written into its header when the entry can't hold it. */
type PlannedFile =
  | { readonly kind: "copy"; readonly entry: RpfFileEntry; readonly sourceOffset: number }
  | { readonly kind: "binary"; readonly data: Uint8Array; readonly storedSize: number; readonly uncompressedSize: number }
  | { readonly kind: "resource"; readonly data: Uint8Array; readonly systemFlags: number; readonly graphicsFlags: number }
  | { readonly kind: "archive"; readonly plan: IArchivePlan };

/** The table-of-contents fields of a file entry. */
type EntryFields =
  | { readonly kind: "binary"; readonly storedSize: number; readonly uncompressedSize: number; readonly encrypted: boolean }
  | { readonly kind: "resource"; readonly systemFlags: number; readonly graphicsFlags: number };

interface IPlanDirectory {
  readonly kind: "directory";
  readonly name: string;
  /** keyed by lower-case name */
  readonly children: Map<string, PlanNode>;
}
interface IPlanFile {
  readonly kind: "file";
  readonly name: string;
  readonly file: PlannedFile;
}
type PlanNode = IPlanDirectory | IPlanFile;

interface IArchivePlan {
  readonly header: Buffer;
  readonly placements: ReadonlyArray<{ readonly blockOffset: number; readonly file: PlannedFile }>;
  readonly length: number;
}

const lowerName = (name: string) => name.toLowerCase();
const blocks = (length: number) => Math.ceil(length / BLOCK_SIZE);

function plannedLength(file: PlannedFile): number {
  switch (file.kind) {
    case "copy":
      return storedLength(file.entry);
    case "binary":
    case "resource":
      return file.data.length;
    case "archive":
      return file.plan.length;
  }
}

function entryFields(file: PlannedFile, length: number): EntryFields {
  switch (file.kind) {
    case "copy":
      return file.entry;
    case "resource":
      return file;
    case "binary":
      return { kind: "binary", storedSize: file.storedSize, uncompressedSize: file.uncompressedSize, encrypted: false };
    case "archive":
      // nested archives are stored uncompressed
      return { kind: "binary", storedSize: 0, uncompressedSize: length, encrypted: false };
  }
}

function newContent(name: string, data: Uint8Array): PlannedFile {
  if (data.length >= 16 && Buffer.from(data.buffer, data.byteOffset, 4).readUInt32LE(0) === RSC7_MAGIC) {
    const view = Buffer.from(data.buffer, data.byteOffset, 16);
    return { kind: "resource", data, systemFlags: view.readUInt32LE(8), graphicsFlags: view.readUInt32LE(12) };
  }
  if (!UNCOMPRESSED_EXTENSIONS.some((ext) => lowerName(name).endsWith(ext))) {
    const compressed = new Uint8Array(deflateRawSync(data));
    if (compressed.length <= MAX_STORED_SIZE) {
      return { kind: "binary", data: compressed, storedSize: compressed.length, uncompressedSize: data.length };
    }
  }
  return { kind: "binary", data, storedSize: 0, uncompressedSize: data.length };
}

function treeFrom(archive: IRpfArchive | undefined): IPlanDirectory {
  const convert = (name: string, children: readonly RpfEntry[]): IPlanDirectory => ({
    kind: "directory",
    name,
    children: new Map(
      children.map((child): [string, PlanNode] => [
        lowerName(child.name),
        child.kind === "directory"
          ? convert(child.name, child.children)
          : {
              kind: "file",
              name: child.name,
              file: { kind: "copy", entry: child, sourceOffset: archive.start + child.blockOffset * BLOCK_SIZE },
            },
      ]),
    ),
  });
  return convert("", archive?.root.children ?? []);
}

function directoryAt(root: IPlanDirectory, segments: readonly string[], create: boolean): IPlanDirectory | undefined {
  let current = root;
  for (const segment of segments) {
    let next = current.children.get(lowerName(segment));
    if (next === undefined && create) {
      next = { kind: "directory", name: segment, children: new Map() };
      current.children.set(lowerName(segment), next);
    }
    if (next?.kind !== "directory") return undefined;
    current = next;
  }
  return current;
}

/** Splits a path at its first nested archive: [archive path, path inside it], or undefined when there is none. */
function nestedSplit(segments: readonly string[]): [string, string] | undefined {
  const archiveIndex = segments.findIndex((segment, i) => isArchiveName(segment) && i < segments.length - 1);
  return archiveIndex === -1
    ? undefined
    : [segments.slice(0, archiveIndex + 1).join("/"), segments.slice(archiveIndex + 1).join("/")];
}

function encodeNames(order: readonly PlanNode[]): { names: Buffer; offsets: number[] } {
  const offsetByName = new Map<string, number>();
  const parts: Buffer[] = [];
  let length = 0;
  const offsets = order.map((node) => {
    const existing = offsetByName.get(node.name);
    if (existing !== undefined) return existing;
    const encoded = Buffer.from(`${node.name}\0`, "latin1");
    offsetByName.set(node.name, length);
    parts.push(encoded);
    length += encoded.length;
    return length - encoded.length;
  });
  const padded = Math.ceil(length / 16) * 16;
  if (padded >= MAX_NAMES_LENGTH) {
    throw new Error(`archive names table is ${padded} bytes, the format allows ${MAX_NAMES_LENGTH - 1}`);
  }
  return { names: Buffer.concat([...parts, Buffer.alloc(padded - length)]), offsets };
}

function layout(root: IPlanDirectory): IArchivePlan {
  // directory children stay together and sorted by ordinal name: the game crashes otherwise
  const order: PlanNode[] = [root];
  const childRange = new Map<IPlanDirectory, [number, number]>();
  const stack: IPlanDirectory[] = [root];
  while (stack.length > 0) {
    const directory = stack.pop();
    const children = [...directory.children.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    childRange.set(directory, [order.length, children.length]);
    order.push(...children);
    stack.push(...children.filter((child): child is IPlanDirectory => child.kind === "directory"));
  }

  const { names, offsets } = encodeNames(order);
  const headerBytes = headerLength(order.length, names.length);
  const entries = Buffer.alloc(order.length * ENTRY_SIZE);
  const placements: Array<{ blockOffset: number; file: PlannedFile }> = [];
  let cursor = blocks(headerBytes);

  order.forEach((node, i) => {
    const at = i * ENTRY_SIZE;
    if (node.kind === "directory") {
      const [first, count] = childRange.get(node);
      entries.writeUInt32LE(offsets[i], at);
      entries.writeUInt32LE(DIRECTORY_MARKER, at + 4);
      entries.writeUInt32LE(first, at + 8);
      entries.writeUInt32LE(count, at + 12);
      return;
    }
    const { file } = node;
    const length = plannedLength(file);
    const blockOffset = cursor;
    cursor += blocks(length);
    placements.push({ blockOffset, file });
    entries.writeUInt16LE(offsets[i], at);

    const fields = entryFields(file, length);
    if (blockOffset > (fields.kind === "resource" ? MAX_RESOURCE_BLOCK : MAX_BINARY_BLOCK)) {
      throw new Error(`${node.name} lies beyond the largest offset the archive format can address`);
    }
    if (fields.kind === "resource") {
      entries.writeUIntLE(Math.min(length, RESOURCE_SIZE_IN_HEADER), at + 2, 3);
      entries.writeUIntLE(blockOffset | 0x800000, at + 5, 3);
      entries.writeUInt32LE(fields.systemFlags, at + 8);
      entries.writeUInt32LE(fields.graphicsFlags, at + 12);
      return;
    }
    entries.writeUIntLE(fields.storedSize, at + 2, 3);
    entries.writeUIntLE(blockOffset, at + 5, 3);
    entries.writeUInt32LE(fields.uncompressedSize, at + 8);
    entries.writeUInt32LE(fields.encrypted ? 1 : 0, at + 12);
  });

  const header = Buffer.alloc(headerBytes);
  header.writeUInt32LE(RPF7_MAGIC, 0);
  header.writeUInt32LE(order.length, 4);
  header.writeUInt32LE(names.length, 8);
  header.writeUInt32LE(RpfEncryption.Open, 12);
  entries.copy(header, 16);
  names.copy(header, 16 + entries.length);
  return { header, placements, length: cursor * BLOCK_SIZE };
}

async function planArchive(
  source: FileHandle | undefined,
  archive: IRpfArchive | undefined,
  changes: IArchiveChanges,
): Promise<IArchivePlan> {
  const root = treeFrom(archive);
  /** changes for nested archives, keyed by lower-case archive path */
  const nested = new Map<string, { put: Map<string, Uint8Array>; remove: Set<string> }>();
  const nestedChanges = (archivePath: string) => {
    const key = lowerName(archivePath);
    let entry = nested.get(key);
    if (entry === undefined) {
      entry = { put: new Map(), remove: new Set() };
      nested.set(key, entry);
    }
    return entry;
  };

  for (const removePath of changes.remove) {
    const segments = segmentsOf(removePath);
    const split = nestedSplit(segments);
    if (split !== undefined) {
      nestedChanges(split[0]).remove.add(split[1]);
    } else {
      directoryAt(root, segments.slice(0, -1), false)?.children.delete(lowerName(segments.at(-1) ?? ""));
    }
  }
  for (const [putPath, data] of changes.put) {
    const segments = segmentsOf(putPath);
    const split = nestedSplit(segments);
    if (split !== undefined) {
      nestedChanges(split[0]).put.set(split[1], data);
    } else {
      const name = segments.at(-1);
      directoryAt(root, segments.slice(0, -1), true).children.set(lowerName(name), {
        kind: "file",
        name,
        file: newContent(name, data),
      });
    }
  }

  for (const [archivePath, archiveChanges] of nested) {
    const segments = segmentsOf(archivePath);
    const parent = directoryAt(root, segments.slice(0, -1), true);
    const existing = parent.children.get(lowerName(segments.at(-1)));
    const name = existing?.name ?? segments.at(-1);
    const nestedArchive =
      existing?.kind === "file" && existing.file.kind === "copy"
        ? await openNested(source, archive, findEntry(archive, archivePath))
        : undefined;
    parent.children.set(lowerName(name), {
      kind: "file",
      name,
      file: { kind: "archive", plan: await planArchive(source, nestedArchive, archiveChanges) },
    });
  }

  return layout(root);
}

async function copyRange(source: FileHandle, from: number, target: FileHandle, to: number, length: number, buffer: Buffer): Promise<void> {
  for (let done = 0; done < length; ) {
    const size = Math.min(buffer.length, length - done);
    const { bytesRead } = await source.read(buffer, 0, size, from + done);
    if (bytesRead !== size) throw new Error(`short read copying archive data at ${from + done}`);
    await target.write(buffer, 0, size, to + done);
    done += size;
  }
}

async function writePlan(
  plan: IArchivePlan,
  source: FileHandle | undefined,
  target: FileHandle,
  base: number,
  buffer: Buffer,
): Promise<void> {
  await target.write(plan.header, 0, plan.header.length, base);
  for (const { blockOffset, file } of plan.placements) {
    const at = base + blockOffset * BLOCK_SIZE;
    switch (file.kind) {
      case "copy":
        await copyRange(source, file.sourceOffset, target, at, storedLength(file.entry), buffer);
        break;
      case "binary":
        await target.write(file.data, 0, file.data.length, at);
        break;
      case "resource":
        await target.write(file.data, 0, file.data.length, at);
        if (file.data.length >= RESOURCE_SIZE_IN_HEADER) {
          await target.write(resourceHeaderWithSize(file.data, file.data.length), 0, 16, at);
        }
        break;
      case "archive":
        await writePlan(file.plan, source, target, at, buffer);
        break;
    }
  }
}

/**
 * Writes a copy of `archive` with `changes` applied to `targetPath`, as an OPEN (unencrypted table of contents)
 * archive. Unchanged files and unchanged nested archives are copied byte for byte; nested archives with changes are
 * rebuilt the same way. Without a source archive, a new archive holding only `changes` is written.
 */
export async function rebuildArchive(
  source: FileHandle | undefined,
  archive: IRpfArchive | undefined,
  changes: IArchiveChanges,
  targetPath: string,
): Promise<void> {
  const plan = await planArchive(source, archive, changes);
  const target = await open(targetPath, "w");
  try {
    await writePlan(plan, source, target, 0, Buffer.alloc(COPY_CHUNK));
    await target.truncate(plan.length);
  } finally {
    await target.close();
  }
}
