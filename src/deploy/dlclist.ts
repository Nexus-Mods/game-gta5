import { applyXmlEdits, XmlAppend } from "./xmlEdits";

/** Characters a pack folder name may use and still be addressable as dlcpacks:/<name>/ */
const PACK_NAME = /^[A-Za-z0-9_\-. ]+$/;

/**
 * The dlclist.xml for `newmods\common\data\`: the game's own list with the packs Vortex deploys added at its end.
 * RageOpenV serves this file in place of the game's, so it has to name the game's packs too.
 */
export function buildPackList(gameList: string, packNames: readonly string[]): { xml: string; skipped: string[] } {
  // dlcpacks:/<name>/ and platform:/dlcPacks/<name>/ both name a pack folder
  const listed = new Set([...gameList.matchAll(/dlcpacks:?\/([^/<]+)\//gi)].map((match) => match[1].toLowerCase()));
  const skipped: string[] = [];
  const items: string[] = [];
  for (const packName of packNames) {
    if (!PACK_NAME.test(packName)) {
      skipped.push(packName);
    } else if (!listed.has(packName.toLowerCase())) {
      listed.add(packName.toLowerCase());
      items.push(`<Item>dlcpacks:/${packName}/</Item>`);
    }
  }
  const { xml, failures } = applyXmlEdits(gameList, [
    { kind: "add", xpath: "/SMandatoryPacksData/Paths", append: XmlAppend.Last, content: items.join("") },
  ]);
  if (failures.length > 0) {
    throw new Error("the game's dlclist.xml has no Paths element to add packs to");
  }
  return { xml, skipped };
}
