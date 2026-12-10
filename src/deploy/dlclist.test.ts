import { describe, expect, it } from "vitest";

import { buildPackList } from "./dlclist";

/** The game's own list names packs both ways: platform:/dlcPacks/<name>/ and dlcpacks:/<name>/. */
const GAME_LIST = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  "<SMandatoryPacksData>",
  "\t<Paths>",
  "\t\t<Item>platform:/dlcPacks/mpBeach/</Item>",
  "\t\t<Item>dlcpacks:/mpHeist/</Item>",
  "\t</Paths>",
  "</SMandatoryPacksData>",
  "",
].join("\r\n");

const listedItems = (xml: string) => [...xml.matchAll(/<Item>([^<]*)<\/Item>/g)].map((match) => match[1]);

describe("buildPackList", () => {
  it("keeps the game's own list and adds each pack once after it, ignoring case for duplicates", () => {
    const { xml, skipped } = buildPackList(GAME_LIST, ["avantcps", "dcdev", "AvantCPS"]);

    expect(listedItems(xml)).toEqual(["platform:/dlcPacks/mpBeach/", "dlcpacks:/mpHeist/", "dlcpacks:/avantcps/", "dlcpacks:/dcdev/"]);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\r\n<SMandatoryPacksData>\r\n\t<Paths>\r\n')).toBe(true);
    expect(skipped).toEqual([]);
  });

  it("doesn't add a pack the game already lists", () => {
    const { xml } = buildPackList(GAME_LIST, ["MPBEACH", "MPHEIST", "avantcps"]);

    expect(listedItems(xml)).toEqual(["platform:/dlcPacks/mpBeach/", "dlcpacks:/mpHeist/", "dlcpacks:/avantcps/"]);
  });

  it("adds packs to a list written on one line", () => {
    const { xml } = buildPackList("<SMandatoryPacksData><Paths><Item>dlcpacks:/a/</Item></Paths></SMandatoryPacksData>", ["b"]);

    expect(xml).toBe("<SMandatoryPacksData><Paths><Item>dlcpacks:/a/</Item><Item>dlcpacks:/b/</Item></Paths></SMandatoryPacksData>");
  });

  it("skips pack names the game cannot address and reports them", () => {
    const { xml, skipped } = buildPackList(GAME_LIST, ["ok", "bad/name", "<x>", "N.O.S - Nitro"]);

    expect(xml).toContain("dlcpacks:/ok/");
    expect(xml).toContain("dlcpacks:/N.O.S - Nitro/");
    expect(skipped).toEqual(["bad/name", "<x>"]);
  });

  it("refuses a game list it can't add packs to", () => {
    expect(() => buildPackList("<SMandatoryPacksData/>", ["avantcps"])).toThrow(/Paths/);
  });
});
