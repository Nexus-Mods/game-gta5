import { describe, expect, it } from "vitest";

import { parseAssembly } from "./assembly";
import { TextCondition, TextWhere } from "./textEdits";
import { XmlAppend } from "./xmlEdits";

const assembly = (content: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><package version="2.2" target="Five"><metadata><name>x</name></metadata><content>${content}</content></package>`;

describe("parseAssembly", () => {
  it("reads content-level adds and deletes and nested archives in document order", () => {
    const commands = parseAssembly(
      assembly(`
        <add source="mod1\\Script.asi">Script.asi</add>
        <archive path="update\\update.rpf" createIfNotExist="False" type="RPF7">
          <add source="mod1\\handling.meta">common\\data\\handling.meta</add>
          <archive path="x64\\dlcpacks\\patch\\dlc.rpf" createIfNotExist="True" type="RPF7">
            <delete>x64\\old.ytd</delete>
          </archive>
          <defragmentation archive="update.rpf"/>
        </archive>
        <delete>x64e.rpf</delete>`),
    );

    expect(commands).toEqual([
      { kind: "add", source: "mod1\\Script.asi", target: "Script.asi" },
      {
        kind: "archive",
        path: "update\\update.rpf",
        createIfNotExist: false,
        commands: [
          { kind: "add", source: "mod1\\handling.meta", target: "common\\data\\handling.meta" },
          { kind: "archive", path: "x64\\dlcpacks\\patch\\dlc.rpf", createIfNotExist: true, commands: [{ kind: "delete", target: "x64\\old.ytd" }] },
        ],
      },
      { kind: "delete", target: "x64e.rpf" },
    ]);
  });

  it("reads xml edits with their fragments", () => {
    const [archive] = parseAssembly(
      assembly(`
        <archive path="update\\update.rpf" type="RPF7">
          <xml path="common\\data\\dlclist.xml">
            <add xpath="/SMandatoryPacksData/Paths" append="Last"><Item>dlcpacks:/mypack/</Item></add>
            <add xpath="/SMandatoryPacksData/Paths"><Item>dlcpacks:/second/</Item></add>
            <replace xpath="//Item[1]"><Item>x</Item></replace>
            <remove xpath="//Item[2]"/>
          </xml>
        </archive>`),
    );

    expect(archive).toMatchObject({
      commands: [
        {
          kind: "xml",
          path: "common\\data\\dlclist.xml",
          edits: [
            { kind: "add", xpath: "/SMandatoryPacksData/Paths", append: XmlAppend.Last, content: "<Item>dlcpacks:/mypack/</Item>" },
            { kind: "add", xpath: "/SMandatoryPacksData/Paths", append: XmlAppend.Last, content: "<Item>dlcpacks:/second/</Item>" },
            { kind: "replace", xpath: "//Item[1]", content: "<Item>x</Item>" },
            { kind: "remove", xpath: "//Item[2]" },
          ],
        },
      ],
    });
  });

  it("reads text edits", () => {
    const [text] = parseAssembly(
      assembly(`
        <text path="commandline.txt" createIfNotExist="True">
          <add>-nobattleye</add>
          <insert where="After" line="a" condition="Equal">b</insert>
          <replace line="x=" condition="StartWith">x=1</replace>
          <delete condition="Mask">#*</delete>
        </text>`),
    );

    expect(text).toEqual({
      kind: "text",
      path: "commandline.txt",
      createIfNotExist: true,
      edits: [
        { kind: "add", text: "-nobattleye" },
        { kind: "insert", where: TextWhere.After, line: "a", condition: TextCondition.Equal, text: "b" },
        { kind: "replace", line: "x=", condition: TextCondition.StartWith, text: "x=1" },
        { kind: "delete", line: "#*", condition: TextCondition.Mask },
      ],
    });
  });

  it("reports pso edits and unknown elements as unsupported", () => {
    const commands = parseAssembly(assembly(`<pso path="x.ymt"><remove xpath="//a"/></pso><gameconfig/>`));

    expect(commands).toEqual([
      { kind: "unsupported", element: "pso", path: "x.ymt" },
      { kind: "unsupported", element: "gameconfig", path: undefined },
    ]);
  });

  it("reads an empty content element as no commands", () => {
    expect(parseAssembly(assembly(""))).toEqual([]);
  });
});
