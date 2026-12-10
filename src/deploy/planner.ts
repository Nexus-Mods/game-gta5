import { toSlashes } from "../shared/paths";
import type { AssemblyCommand } from "./assembly";
import { applyTextEdits } from "./textEdits";
import { applyXmlEdits, type XmlEdit } from "./xmlEdits";

export interface IPlanSources {
  /** bytes of a file the assembly adds, by its source path in the merged content folder */
  readSource(source: string): Promise<Uint8Array>;
  /** a game file's original bytes: a member of an on-disk archive, or a loose file when `archivePath` is undefined */
  readOriginal(archivePath: string | undefined, innerPath: string): Promise<Uint8Array | undefined>;
}

/** Changes to one on-disk game archive; paths inside it use `/`, are lower-case and run through nested archives. */
export interface IArchiveChangeSet {
  readonly path: string;
  readonly create: boolean;
  readonly put: Map<string, Uint8Array>;
  readonly remove: Set<string>;
}

export interface IDeployProblem {
  readonly path: string;
  readonly message: string;
}

export interface IDeployPlan {
  readonly archives: IArchiveChangeSet[];
  /** content-level adds: files copied into the game folder */
  readonly looseCopies: Array<{ readonly source: string; readonly target: string }>;
  /** content-level xml/text edits of loose game files */
  readonly looseWrites: Array<{ readonly target: string; readonly content: Uint8Array }>;
  /** packs that dlclist.xml edits register; they go to the loose dlclist, not into update.rpf */
  readonly dlcPacks: string[];
  readonly problems: IDeployProblem[];
}

/** Where the game's own dlclist.xml lives: the archive and the path inside it. */
export const GAME_DLCLIST_ARCHIVE = "update/update.rpf";
export const GAME_DLCLIST_PATH = "common/data/dlclist.xml";
const DLCPACK_ITEM = /dlcpacks:\/([^/<\s]+)\/?/gi;

const normalize = toSlashes;
const keyOf = (filePath: string) => toSlashes(filePath).toLowerCase();
const encoder = new TextEncoder();
const decoder = new TextDecoder();

interface IContext {
  readonly archive: IArchiveChangeSet | undefined;
  /** path of the current nested archive inside `archive`, ending in `/`, or empty */
  readonly prefix: string;
}

/**
 * Turns the commands of a merged OIV assembly into per-archive change sets. Commands run in document order, so an
 * edit sees what earlier commands added. Anything that can't be done is listed in `problems` and skipped.
 */
export async function planDeployment(
  commands: readonly AssemblyCommand[],
  sources: IPlanSources,
  archiveExists: (archivePath: string) => Promise<boolean> = async () => true,
): Promise<IDeployPlan> {
  /** keyed by lower-case archive path */
  const archives = new Map<string, IArchiveChangeSet>();
  const missingArchives = new Set<string>();
  const plan: IDeployPlan = { archives: [], looseCopies: [], looseWrites: [], dlcPacks: [], problems: [] };
  /** content-level edits keyed by their lower-case game-relative target */
  const looseWrites = new Map<string, Uint8Array>();
  const problem = (problemPath: string, message: string) => plan.problems.push({ path: problemPath, message });

  async function currentContent(context: IContext, innerKey: string): Promise<Uint8Array | undefined> {
    if (context.archive === undefined) {
      return looseWrites.get(innerKey) ?? sources.readOriginal(undefined, innerKey);
    }
    const pending = context.archive.put.get(innerKey);
    if (pending !== undefined || context.archive.remove.has(innerKey) || context.archive.create) {
      return pending;
    }
    return sources.readOriginal(context.archive.path, innerKey);
  }

  function store(context: IContext, innerKey: string, content: Uint8Array): void {
    if (context.archive === undefined) {
      looseWrites.set(innerKey, content);
      return;
    }
    context.archive.remove.delete(innerKey);
    context.archive.put.set(innerKey, content);
  }

  async function edit(
    context: IContext,
    editPath: string,
    createIfNotExist: boolean,
    run: (content: string) => { output: string; failures: string[] },
  ): Promise<void> {
    const innerKey = context.prefix + keyOf(editPath);
    const fullPath = context.archive === undefined ? innerKey : `${context.archive.path}/${innerKey}`;
    const base = await currentContent(context, innerKey);
    if (base === undefined && !createIfNotExist) {
      problem(fullPath, "the file does not exist");
      return;
    }
    const { output, failures } = run(base === undefined ? "" : decoder.decode(base));
    for (const failure of failures) problem(fullPath, failure);
    store(context, innerKey, encoder.encode(output));
  }

  function dlclistPacks(edits: readonly XmlEdit[], fullPath: string): void {
    for (const xmlEdit of edits) {
      if (xmlEdit.kind !== "add") {
        problem(fullPath, "only adding packs to dlclist.xml is supported");
        continue;
      }
      for (const match of xmlEdit.content.matchAll(DLCPACK_ITEM)) {
        if (!plan.dlcPacks.includes(match[1])) plan.dlcPacks.push(match[1]);
      }
    }
  }

  async function run(list: readonly AssemblyCommand[], context: IContext): Promise<void> {
    for (const command of list) {
      switch (command.kind) {
        case "add":
          if (context.archive === undefined) {
            plan.looseCopies.push({ source: command.source, target: normalize(command.target) });
          } else {
            store(context, context.prefix + keyOf(command.target), await sources.readSource(command.source));
          }
          break;
        case "delete":
          if (context.archive === undefined) {
            problem(keyOf(command.target), "deleting game files is not supported");
          } else {
            const innerKey = context.prefix + keyOf(command.target);
            context.archive.put.delete(innerKey);
            context.archive.remove.add(innerKey);
          }
          break;
        case "archive":
          await runArchive(command, context);
          break;
        case "xml": {
          const innerKey = context.prefix + keyOf(command.path);
          if (context.archive !== undefined && context.archive.path.toLowerCase() === GAME_DLCLIST_ARCHIVE && innerKey === GAME_DLCLIST_PATH) {
            dlclistPacks(command.edits, `${context.archive.path}/${innerKey}`);
          } else {
            await edit(context, command.path, false, (content) => {
              const result = applyXmlEdits(content, command.edits);
              return { output: result.xml, failures: result.failures.map((failure) => `xpath ${failure.xpath} ${failure.reason}`) };
            });
          }
          break;
        }
        case "text":
          await edit(context, command.path, command.createIfNotExist, (content) => {
            const result = applyTextEdits(content, command.edits);
            return { output: result.text, failures: result.failures.map((failure) => `line "${failure.line}" ${failure.reason}`) };
          });
          break;
        case "unsupported":
          problem(keyOf(command.path ?? command.element), `${command.element} commands are not supported`);
          break;
        default: {
          const exhausted: never = command;
          throw new Error(`unknown assembly command ${JSON.stringify(exhausted)}`);
        }
      }
    }
  }

  async function runArchive(command: Extract<AssemblyCommand, { kind: "archive" }>, context: IContext): Promise<void> {
    if (context.archive !== undefined) {
      await run(command.commands, { archive: context.archive, prefix: `${context.prefix}${keyOf(command.path)}/` });
      return;
    }
    const archivePath = normalize(command.path);
    const key = archivePath.toLowerCase();
    if (missingArchives.has(key)) return;
    let changeSet = archives.get(key);
    if (changeSet === undefined) {
      const exists = await archiveExists(archivePath);
      if (!exists && !command.createIfNotExist) {
        missingArchives.add(key);
        problem(archivePath, "the archive does not exist");
        return;
      }
      changeSet = { path: archivePath, create: !exists, put: new Map(), remove: new Set() };
      archives.set(key, changeSet);
    }
    await run(command.commands, { archive: changeSet, prefix: "" });
  }

  await run(commands, { archive: undefined, prefix: "" });
  plan.archives.push(...[...archives.values()].filter((changeSet) => changeSet.put.size > 0 || changeSet.remove.size > 0));
  plan.looseWrites.push(...[...looseWrites].map(([target, content]) => ({ target, content })));
  return plan;
}
