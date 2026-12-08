/** Characters a pack folder name may use and still be addressable as dlcpacks:/<name>/ */
const PACK_NAME = /^[A-Za-z0-9_\-. ]+$/;

/**
 * The dlclist.xml for `newmods\common\data\`. The game merges it with its own list, so it names only the packs
 * Vortex deploys.
 */
export function buildPackList(packNames: readonly string[]): { xml: string; skipped: string[] } {
  const listed = new Set<string>();
  const skipped: string[] = [];
  const items: string[] = [];
  for (const packName of packNames) {
    if (!PACK_NAME.test(packName)) {
      skipped.push(packName);
    } else if (!listed.has(packName.toLowerCase())) {
      listed.add(packName.toLowerCase());
      items.push(`\t\t<Item>dlcpacks:/${packName}/</Item>`);
    }
  }
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<SMandatoryPacksData>",
    "\t<Paths>",
    ...items,
    "\t</Paths>",
    "</SMandatoryPacksData>",
    "",
  ].join("\r\n");
  return { xml, skipped };
}
