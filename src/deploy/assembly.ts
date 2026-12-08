import { DOMParser, type Element, type Node, XMLSerializer } from "@xmldom/xmldom";

import { TextCondition, type TextEdit, TextWhere } from "./textEdits";
import { XmlAppend, type XmlEdit } from "./xmlEdits";

/** One command of an OIV package's `<content>`, in document order. */
export type AssemblyCommand =
  | { readonly kind: "add"; readonly source: string; readonly target: string }
  | { readonly kind: "delete"; readonly target: string }
  | {
      readonly kind: "archive";
      readonly path: string;
      readonly createIfNotExist: boolean;
      readonly commands: readonly AssemblyCommand[];
    }
  | { readonly kind: "xml"; readonly path: string; readonly edits: readonly XmlEdit[] }
  | { readonly kind: "text"; readonly path: string; readonly createIfNotExist: boolean; readonly edits: readonly TextEdit[] }
  | { readonly kind: "unsupported"; readonly element: string; readonly path: string | undefined };

const ELEMENT_NODE = 1;

function childElements(element: Element): Element[] {
  return Array.from(element.childNodes).filter((node): node is Element => node.nodeType === ELEMENT_NODE);
}

const isTrue = (value: string | null) => value?.toLowerCase() === "true";
const textOf = (element: Element) => (element.textContent ?? "").trim();

function fragmentOf(element: Element): string {
  const serializer = new XMLSerializer();
  return childElements(element)
    .map((child) => serializer.serializeToString(child as Node))
    .join("");
}

function oneOf<T extends string>(values: Record<string, T>, value: string | null, fallback: T): T {
  return Object.values(values).find((candidate) => candidate.toLowerCase() === value?.toLowerCase()) ?? fallback;
}

function xmlEdit(element: Element): XmlEdit | undefined {
  const xpathExpression = element.getAttribute("xpath") ?? "";
  switch (element.tagName) {
    case "add":
      return {
        kind: "add",
        xpath: xpathExpression,
        append: oneOf(XmlAppend, element.getAttribute("append"), XmlAppend.Last),
        content: fragmentOf(element),
      };
    case "replace":
      return { kind: "replace", xpath: xpathExpression, content: fragmentOf(element) };
    case "remove":
      return { kind: "remove", xpath: xpathExpression };
    default:
      return undefined;
  }
}

function textEdit(element: Element): TextEdit | undefined {
  const condition = oneOf(TextCondition, element.getAttribute("condition"), TextCondition.Equal);
  switch (element.tagName) {
    case "add":
      return { kind: "add", text: textOf(element) };
    case "insert":
      return {
        kind: "insert",
        where: oneOf(TextWhere, element.getAttribute("where"), TextWhere.After),
        line: element.getAttribute("line") ?? "",
        condition,
        text: textOf(element),
      };
    case "replace":
      return { kind: "replace", line: element.getAttribute("line") ?? "", condition, text: textOf(element) };
    case "delete":
      return { kind: "delete", line: textOf(element), condition };
    default:
      return undefined;
  }
}

function commandsOf(parent: Element): AssemblyCommand[] {
  return childElements(parent).flatMap((element): AssemblyCommand[] => {
    switch (element.tagName) {
      case "add":
        return [{ kind: "add", source: element.getAttribute("source") ?? "", target: textOf(element) }];
      case "delete":
        return [{ kind: "delete", target: textOf(element) }];
      case "archive":
        return [
          {
            kind: "archive",
            path: element.getAttribute("path") ?? "",
            createIfNotExist: isTrue(element.getAttribute("createIfNotExist")),
            commands: commandsOf(element),
          },
        ];
      case "xml":
        return [
          {
            kind: "xml",
            path: element.getAttribute("path") ?? "",
            edits: childElements(element).map(xmlEdit).filter((edit) => edit !== undefined),
          },
        ];
      case "text":
        return [
          {
            kind: "text",
            path: element.getAttribute("path") ?? "",
            createIfNotExist: isTrue(element.getAttribute("createIfNotExist")),
            edits: childElements(element).map(textEdit).filter((edit) => edit !== undefined),
          },
        ];
      case "defragmentation":
        // a rebuilt archive is never fragmented
        return [];
      default:
        return [{ kind: "unsupported", element: element.tagName, path: element.getAttribute("path") ?? undefined }];
    }
  });
}

/** The commands of an OIV assembly.xml's `<content>` element. */
export function parseAssembly(xml: string): AssemblyCommand[] {
  const document = new DOMParser().parseFromString(xml, "text/xml");
  const content = Array.from(document.getElementsByTagName("content"))[0];
  return content === undefined ? [] : commandsOf(content);
}
