import { DOMParser, type Document, type Node, XMLSerializer } from "@xmldom/xmldom";
import * as xpath from "xpath";

/** Where an OIV `<xml><add>` puts its nodes relative to the node its xpath selects. */
export const XmlAppend = {
  First: "First",
  Last: "Last",
  Before: "Before",
  After: "After",
} as const;
export type XmlAppend = (typeof XmlAppend)[keyof typeof XmlAppend];

/** One OIV xml command; `content` is the XML fragment the command carries. */
export type XmlEdit =
  | { readonly kind: "add"; readonly xpath: string; readonly append: XmlAppend; readonly content: string }
  | { readonly kind: "replace"; readonly xpath: string; readonly content: string }
  | { readonly kind: "remove"; readonly xpath: string };

export interface IXmlEditFailure {
  readonly xpath: string;
  readonly reason: string;
}

function parse(text: string): Document {
  return new DOMParser().parseFromString(text, "text/xml");
}

function fragmentNodes(document: Document, content: string): Node[] {
  const wrapper = parse(`<fragment>${content}</fragment>`).documentElement;
  return Array.from(wrapper.childNodes).map((node) => document.importNode(node, true));
}

function apply(document: Document, edit: XmlEdit, selected: Node[]): void {
  for (const node of selected) {
    const parent = node.parentNode;
    if (edit.kind === "remove") {
      parent?.removeChild(node);
      continue;
    }
    const nodes = fragmentNodes(document, edit.content);
    if (edit.kind === "replace") {
      for (const replacement of nodes) parent?.insertBefore(replacement, node);
      parent?.removeChild(node);
      continue;
    }
    switch (edit.append) {
      case XmlAppend.First: {
        const first = node.firstChild;
        for (const added of nodes) node.insertBefore(added, first);
        break;
      }
      case XmlAppend.Last:
        for (const added of nodes) node.appendChild(added);
        break;
      case XmlAppend.Before:
        for (const added of nodes) parent?.insertBefore(added, node);
        break;
      case XmlAppend.After: {
        const next = node.nextSibling;
        for (const added of nodes) parent?.insertBefore(added, next);
        break;
      }
      default: {
        const exhausted: never = edit.append;
        throw new Error(`unknown append mode ${String(exhausted)}`);
      }
    }
  }
}

/**
 * Applies OIV xml commands in order. Each command acts on every node its xpath selects; one that selects nothing is
 * reported and skipped. Nodes the commands don't touch keep their text, comments and line endings.
 */
export function applyXmlEdits(text: string, edits: readonly XmlEdit[]): { xml: string; failures: IXmlEditFailure[] } {
  const document = parse(text);
  const failures: IXmlEditFailure[] = [];
  let applied = 0;
  for (const edit of edits) {
    const selected = xpath.select(edit.xpath, document as unknown as globalThis.Node) as unknown as Node[];
    if (!Array.isArray(selected) || selected.length === 0) {
      failures.push({ xpath: edit.xpath, reason: "selects no nodes" });
      continue;
    }
    apply(document, edit, selected);
    applied++;
  }
  if (applied === 0) {
    return { xml: text, failures };
  }
  const serialized = new XMLSerializer().serializeToString(document);
  return { xml: text.includes("\r\n") ? serialized.replace(/\r?\n/g, "\r\n") : serialized, failures };
}
