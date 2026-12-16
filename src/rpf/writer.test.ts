import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { text, utf8 } from "../testing/helpers";
import fixture from "./__fixtures__/codewalker-open.json";
import { RESOURCE_SIZE_IN_HEADER, RpfEncryption, type RpfEntry } from "./format";
import { extractFile, findEntry, openNested, readArchive, readEntryRaw, type IRpfArchive } from "./reader";
import { rebuildArchive } from "./writer";

const fixturePath = path.join(__dirname, "__fixtures__", "codewalker-open.rpf");

function rsc7(systemFlags: number, graphicsFlags: number, payload: Uint8Array): Uint8Array {
  const header = Buffer.alloc(16);
  header.writeUInt32LE(0x37435352, 0);
  header.writeUInt32LE(13, 4);
  header.writeUInt32LE(systemFlags, 8);
  header.writeUInt32LE(graphicsFlags, 12);
  return Buffer.concat([header, payload]);
}

describe("rebuildArchive", () => {
  let dir: string;
  const opened: Array<Awaited<ReturnType<typeof open>>> = [];

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "rpf-writer-"));
  });
  afterEach(async () => {
    await Promise.all(opened.splice(0).map((handle) => handle.close()));
    await rm(dir, { recursive: true, force: true });
  });

  async function rebuild(changes: Parameters<typeof rebuildArchive>[2]): Promise<{ file: Awaited<ReturnType<typeof open>>; archive: IRpfArchive }> {
    const target = path.join(dir, "out.rpf");
    const source = await open(fixturePath, "r");
    opened.push(source);
    await rebuildArchive(source, await readArchive(source, { name: "codewalker-open.rpf" }), changes, target);
    const file = await open(target, "r");
    opened.push(file);
    return { file, archive: await readArchive(file, { name: "out.rpf" }) };
  }

  const read = async (built: { file: Awaited<ReturnType<typeof open>>; archive: IRpfArchive }, entryPath: string) =>
    utf8(await extractFile(built.file, built.archive, findEntry(built.archive, entryPath)));

  it("copies every file through unchanged when there are no changes", async () => {
    const built = await rebuild({ put: new Map(), remove: new Set() });

    expect(built.archive.encryption).toBe(RpfEncryption.Open);
    for (const [filePath, contentHex] of Object.entries(fixture.files).filter(([p]) => !p.includes(".rpf/"))) {
      expect(Buffer.from(await extractFile(built.file, built.archive, findEntry(built.archive, filePath))).toString("hex")).toBe(contentHex);
    }
    const nested = await openNested(built.file, built.archive, findEntry(built.archive, "x64/nested.rpf"));
    expect(utf8(await extractFile(built.file, nested, findEntry(nested, "inner.txt")))).toBe("inside nested");
    const resource = findEntry(built.archive, fixture.resource.path);
    expect(resource).toMatchObject({ kind: "resource", systemFlags: fixture.resource.systemFlags, graphicsFlags: fixture.resource.graphicsFlags });
    const source = await open(fixturePath, "r");
    opened.push(source);
    const sourceArchive = await readArchive(source, { name: "codewalker-open.rpf" });
    expect(await readEntryRaw(built.file, built.archive, resource)).toEqual(
      await readEntryRaw(source, sourceArchive, findEntry(sourceArchive, fixture.resource.path)),
    );
  });

  it("replaces, adds and removes files, creating missing directories", async () => {
    const built = await rebuild({
      put: new Map([
        ["common/data/dlclist.xml", text("<replaced/>")],
        ["common/data/new/handling.meta", text("new file")],
      ]),
      remove: new Set(["zeta.txt"]),
    });

    expect(await read(built, "common/data/dlclist.xml")).toBe("<replaced/>");
    expect(await read(built, "common/data/new/handling.meta")).toBe("new file");
    expect(findEntry(built.archive, "zeta.txt")).toBeUndefined();
    expect(await read(built, "Alpha.txt")).toBe("first");
  });

  it("rebuilds a nested archive that has changes and creates a missing one", async () => {
    const built = await rebuild({
      put: new Map([
        ["x64/nested.rpf/inner.txt", text("changed inside")],
        ["x64/created.rpf/data/a.txt", text("in a new archive")],
      ]),
      remove: new Set(),
    });

    const nested = await openNested(built.file, built.archive, findEntry(built.archive, "x64/nested.rpf"));
    expect(nested.encryption).toBe(RpfEncryption.Open);
    expect(utf8(await extractFile(built.file, nested, findEntry(nested, "inner.txt")))).toBe("changed inside");
    const created = await openNested(built.file, built.archive, findEntry(built.archive, "x64/created.rpf"));
    expect(utf8(await extractFile(built.file, created, findEntry(created, "data/a.txt")))).toBe("in a new archive");
  });

  it("stores RSC7 content as a resource entry with the flags from its header", async () => {
    const payload = new Uint8Array(100).fill(7);
    const built = await rebuild({ put: new Map([["x64/new.ydr", rsc7(0x90000002, 0x40000001, payload)]]), remove: new Set() });

    const entry = findEntry(built.archive, "x64/new.ydr");
    expect(entry).toMatchObject({ kind: "resource", systemFlags: 0x90000002, graphicsFlags: 0x40000001 });
    expect(new Uint8Array(await readEntryRaw(built.file, built.archive, entry))).toEqual(
      new Uint8Array(rsc7(0x90000002, 0x40000001, payload)),
    );
  });

  it("stores the size of a resource of 16 MB or more", async () => {
    const data = rsc7(0x90000002, 0x40000001, new Uint8Array(RESOURCE_SIZE_IN_HEADER - 16));
    const built = await rebuild({ put: new Map([["x64/large.ytd", data]]), remove: new Set() });

    expect(findEntry(built.archive, "x64/large.ytd")).toMatchObject({
      kind: "resource",
      storedSize: data.length,
      systemFlags: 0x90000002,
      graphicsFlags: 0x40000001,
    });
  });

  it("creates a new archive from changes alone", async () => {
    const target = path.join(dir, "new.rpf");

    await rebuildArchive(undefined, undefined, { put: new Map([["data/a.txt", text("hello")]]), remove: new Set() }, target);

    const file = await open(target, "r");
    opened.push(file);
    const archive = await readArchive(file, { name: "new.rpf" });
    expect(utf8(await extractFile(file, archive, findEntry(archive, "data/a.txt")))).toBe("hello");
  });

  it("sorts every directory's children by ordinal name", async () => {
    const built = await rebuild({ put: new Map([["beta.txt", text("b")], ["Zulu.txt", text("z")]]), remove: new Set() });

    const names = (entries: readonly RpfEntry[]) => entries.map((entry) => entry.name);
    expect(names(built.archive.root.children)).toEqual(["Alpha.txt", "Zulu.txt", "beta.txt", "common", "x64", "zeta.txt"]);
  });
});
