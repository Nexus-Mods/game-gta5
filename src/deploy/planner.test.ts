import { describe, expect, it } from "vitest";

import { utf8 as decode, text } from "../testing/helpers";
import type { AssemblyCommand } from "./assembly";
import { type IPlanSources, planDeployment } from "./planner";
import { TextCondition } from "./textEdits";
import { XmlAppend } from "./xmlEdits";

/** Sources keyed by source path; originals keyed by "<archive>|<inner path>" or "|<loose path>", lower-case. */
function sources(files: Record<string, string>, originals: Record<string, string> = {}): IPlanSources {
  return {
    readSource: async (source) => {
      const content = files[source];
      if (content === undefined) throw new Error(`no source ${source}`);
      return text(content);
    },
    readOriginal: async (archivePath, innerPath) => {
      const content = originals[`${archivePath ?? ""}|${innerPath}`.toLowerCase().replace(/\\/g, "/")];
      return content === undefined ? undefined : text(content);
    },
  };
}

const archive = (path: string, commands: AssemblyCommand[], createIfNotExist = false): AssemblyCommand => ({
  kind: "archive",
  path,
  createIfNotExist,
  commands,
});

describe("planDeployment", () => {
  it("collects adds and deletes per on-disk archive, flattening nested archives into its paths", async () => {
    const plan = await planDeployment(
      [
        archive("update\\update.rpf", [
          { kind: "add", source: "m\\handling.meta", target: "common\\data\\handling.meta" },
          archive("x64\\dlcpacks\\patch\\dlc.rpf", [{ kind: "delete", target: "x64\\old.ytd" }]),
        ]),
      ],
      sources({ "m\\handling.meta": "<h/>" }),
    );

    expect(plan.archives).toHaveLength(1);
    expect(plan.archives[0].path).toBe("update/update.rpf");
    expect([...plan.archives[0].put.keys()]).toEqual(["common/data/handling.meta"]);
    expect(decode(plan.archives[0].put.get("common/data/handling.meta"))).toBe("<h/>");
    expect([...plan.archives[0].remove]).toEqual(["x64/dlcpacks/patch/dlc.rpf/x64/old.ytd"]);
    expect(plan.problems).toEqual([]);
  });

  it("applies xml edits to the game's original file", async () => {
    const plan = await planDeployment(
      [
        archive("update\\update.rpf", [
          {
            kind: "xml",
            path: "common\\data\\gameconfig.xml",
            edits: [{ kind: "add", xpath: "/Config", append: XmlAppend.Last, content: "<Pool>2</Pool>" }],
          },
        ]),
      ],
      sources({}, { "update/update.rpf|common/data/gameconfig.xml": "<Config><Pool>1</Pool></Config>" }),
    );

    expect(decode(plan.archives[0].put.get("common/data/gameconfig.xml"))).toBe("<Config><Pool>1</Pool><Pool>2</Pool></Config>");
  });

  it("applies an edit to a file an earlier command added", async () => {
    const plan = await planDeployment(
      [
        archive("update\\update.rpf", [
          { kind: "add", source: "m\\a.txt", target: "a.txt" },
          { kind: "text", path: "a.txt", createIfNotExist: false, edits: [{ kind: "add", text: "two" }] },
        ]),
      ],
      sources({ "m\\a.txt": "one" }),
    );

    expect(decode(plan.archives[0].put.get("a.txt"))).toBe("one\ntwo");
  });

  it("creates a missing text file when the command allows it, and reports one it may not create", async () => {
    const plan = await planDeployment(
      [
        archive("update\\update.rpf", [
          { kind: "text", path: "new.txt", createIfNotExist: true, edits: [{ kind: "add", text: "x" }] },
          { kind: "text", path: "missing.txt", createIfNotExist: false, edits: [{ kind: "delete", line: "x", condition: TextCondition.Equal }] },
        ]),
      ],
      sources({}),
    );

    expect(decode(plan.archives[0].put.get("new.txt"))).toBe("\nx");
    expect(plan.problems).toEqual([{ path: "update/update.rpf/missing.txt", message: "the file does not exist" }]);
  });

  it("turns dlclist item adds into packs for the loose list instead of an update.rpf change", async () => {
    const plan = await planDeployment(
      [
        archive("update\\update.rpf", [
          {
            kind: "xml",
            path: "common\\data\\dlclist.xml",
            edits: [
              { kind: "add", xpath: "/SMandatoryPacksData/Paths", append: XmlAppend.Last, content: "<Item>dlcpacks:/avantcps/</Item>" },
              { kind: "add", xpath: "/SMandatoryPacksData/Paths", append: XmlAppend.Last, content: '<item id="x">dlcpacks:/dcdev/</item>' },
            ],
          },
        ]),
      ],
      sources({}),
    );

    expect(plan.dlcPacks).toEqual(["avantcps", "dcdev"]);
    expect(plan.archives).toEqual([]);
  });

  it("copies content-level adds to the game folder and reports content-level deletes and unsupported commands", async () => {
    const plan = await planDeployment(
      [
        { kind: "add", source: "m\\Script.asi", target: "Script.asi" },
        { kind: "delete", target: "x64e.rpf" },
        { kind: "unsupported", element: "pso", path: "x.ymt" },
      ],
      sources({}),
    );

    expect(plan.looseCopies).toEqual([{ source: "m\\Script.asi", target: "Script.asi" }]);
    expect(plan.problems).toEqual([
      { path: "x64e.rpf", message: "deleting game files is not supported" },
      { path: "x.ymt", message: "pso commands are not supported" },
    ]);
  });

  it("reports an archive the game doesn't have when the command may not create it", async () => {
    const plan = await planDeployment(
      [archive("x64\\missing.rpf", [{ kind: "add", source: "m\\a.txt", target: "a.txt" }])],
      sources({ "m\\a.txt": "a" }, {}),
      async () => false,
    );

    expect(plan.archives).toEqual([]);
    expect(plan.problems).toEqual([{ path: "x64/missing.rpf", message: "the archive does not exist" }]);
  });
});
