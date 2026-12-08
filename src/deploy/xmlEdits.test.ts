import { describe, expect, it } from "vitest";

import { applyXmlEdits, XmlAppend } from "./xmlEdits";

const dlclist = (items: readonly string[], newline = "\n") =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<SMandatoryPacksData>",
    "\t<!-- packs -->",
    "\t<Paths>",
    ...items.map((item) => `\t\t<Item>${item}</Item>`),
    "\t</Paths>",
    "</SMandatoryPacksData>",
  ].join(newline);

const itemsOf = (xml: string) => [...xml.matchAll(/<Item>([^<]*)<\/Item>/g)].map((match) => match[1]);

describe("applyXmlEdits", () => {
  it("adds a node as the last child of the selected node", () => {
    const { xml, failures } = applyXmlEdits(dlclist(["a", "b"]), [
      { kind: "add", xpath: "/SMandatoryPacksData/Paths", append: XmlAppend.Last, content: "<Item>c</Item>" },
    ]);

    expect(itemsOf(xml)).toEqual(["a", "b", "c"]);
    expect(failures).toEqual([]);
  });

  it("adds as the first child, and before or after a node a predicate selects", () => {
    const { xml } = applyXmlEdits(dlclist(["a", "b"]), [
      { kind: "add", xpath: "/SMandatoryPacksData/Paths", append: XmlAppend.First, content: "<Item>first</Item>" },
      { kind: "add", xpath: "/SMandatoryPacksData/Paths/Item[.='b']", append: XmlAppend.Before, content: "<Item>beforeB</Item>" },
      { kind: "add", xpath: "/SMandatoryPacksData/Paths/Item[.='a']", append: XmlAppend.After, content: "<Item>afterA</Item>" },
    ]);

    expect(itemsOf(xml)).toEqual(["first", "a", "afterA", "beforeB", "b"]);
  });

  it("replaces and removes every node the xpath selects", () => {
    const { xml } = applyXmlEdits(dlclist(["a", "x", "b", "x"]), [
      { kind: "replace", xpath: "//Item[.='x']", content: "<Item>y</Item>" },
      { kind: "remove", xpath: "/SMandatoryPacksData/Paths/Item[1]" },
    ]);

    expect(itemsOf(xml)).toEqual(["y", "b", "y"]);
  });

  it("selects by attribute predicates", () => {
    const handling = '<CHandlingDataMgr><Item type="CHandlingData"><handlingName>ADDER</handlingName></Item><Item type="Other"/></CHandlingDataMgr>';

    const { xml } = applyXmlEdits(handling, [
      { kind: "replace", xpath: "/CHandlingDataMgr/Item[@type='CHandlingData'][handlingName='ADDER']", content: '<Item type="CHandlingData"><handlingName>FAST</handlingName></Item>' },
    ]);

    expect(xml).toContain("<handlingName>FAST</handlingName>");
    expect(xml).toContain('<Item type="Other"/>');
  });

  it("reports an edit whose xpath selects nothing and leaves the document unchanged", () => {
    const original = dlclist(["a"]);

    const { xml, failures } = applyXmlEdits(original, [{ kind: "remove", xpath: "//Missing" }]);

    expect(xml).toBe(original);
    expect(failures).toEqual([{ xpath: "//Missing", reason: "selects no nodes" }]);
  });

  it("keeps comments, the declaration and CRLF line endings", () => {
    const original = dlclist(["a"], "\r\n");

    const { xml } = applyXmlEdits(original, [
      { kind: "add", xpath: "/SMandatoryPacksData/Paths", append: XmlAppend.Last, content: "<Item>b</Item>" },
    ]);

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\r\n')).toBe(true);
    expect(xml).toContain("<!-- packs -->");
    expect(xml.replace(/\r\n/g, "")).not.toContain("\n");
  });
});
