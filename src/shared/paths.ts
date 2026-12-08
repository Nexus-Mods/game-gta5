import * as path from "node:path";

/** The parts of a path with either separator. */
export const segmentsOf = (filePath: string) => filePath.split(/[\\/]/).filter((part) => part !== "");

/** A native path with `/` separators, the form game-relative keys use. */
export const toSlashes = (filePath: string) => segmentsOf(filePath).join("/");

export const isArchiveName = (name: string) => name.toLowerCase().endsWith(".rpf");

/** Whether any folder on the path is a game archive, i.e. the file goes inside one. */
export const runsThroughArchive = (filePath: string) => segmentsOf(filePath).slice(0, -1).some(isArchiveName);

const DOCUMENT_EXTENSIONS = new Set([
  ".txt", ".md", ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".url", ".html", ".htm", ".rtf", ".doc", ".docx", ".nfo",
]);

/** Readmes and screenshots mods ship next to their game files. */
export const isDocument = (filePath: string) => DOCUMENT_EXTENSIONS.has(path.extname(filePath).toLowerCase());

/** Folder of the default mod type, relative to the game; the merged assembly.xml lands here too. */
export const MERGED_CONTENT_PATH = path.join("mods", "source", "content");
export const DLCPACKS_PATH = path.join("mods", "update", "x64", "dlcpacks");
