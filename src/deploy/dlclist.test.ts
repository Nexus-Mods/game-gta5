import { describe, expect, it } from "vitest";

import { buildPackList } from "./dlclist";

describe("buildPackList", () => {
  it("lists each pack once, in the given order, ignoring case for duplicates", () => {
    const { xml, skipped } = buildPackList(["avantcps", "dcdev", "AvantCPS"]);

    expect(xml).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        "<SMandatoryPacksData>",
        "\t<Paths>",
        "\t\t<Item>dlcpacks:/avantcps/</Item>",
        "\t\t<Item>dlcpacks:/dcdev/</Item>",
        "\t</Paths>",
        "</SMandatoryPacksData>",
        "",
      ].join("\r\n"),
    );
    expect(skipped).toEqual([]);
  });

  it("skips pack names the game cannot address and reports them", () => {
    const { xml, skipped } = buildPackList(["ok", "bad/name", "<x>", "N.O.S - Nitro"]);

    expect(xml).toContain("dlcpacks:/ok/");
    expect(xml).toContain("dlcpacks:/N.O.S - Nitro/");
    expect(skipped).toEqual(["bad/name", "<x>"]);
  });
});
