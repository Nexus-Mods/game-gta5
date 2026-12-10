import { readFileSync, writeFileSync } from "node:fs";

// extractInfo leaves out gameId, the Nexus Mods game id the Nexus Mods data platform reads
// to list the extension under its game.
const { config } = JSON.parse(readFileSync("package.json", "utf8"));
if (!Number.isInteger(config.gameId)) {
  throw new Error("package.json config.gameId must be the Nexus Mods game id");
}

const info = JSON.parse(readFileSync("dist/info.json", "utf8"));
info.gameId = config.gameId;
writeFileSync("dist/info.json", JSON.stringify(info));
