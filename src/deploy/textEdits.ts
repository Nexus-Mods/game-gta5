/** How an OIV text command's `line` is compared with each line of the file. */
export const TextCondition = {
  Equal: "Equal",
  StartWith: "StartWith",
  /** `*` stands for any text, everything else is literal */
  Mask: "Mask",
} as const;
export type TextCondition = (typeof TextCondition)[keyof typeof TextCondition];

export const TextWhere = {
  Before: "Before",
  After: "After",
} as const;
export type TextWhere = (typeof TextWhere)[keyof typeof TextWhere];

export type TextEdit =
  | { readonly kind: "add"; readonly text: string }
  | {
      readonly kind: "insert";
      readonly where: TextWhere;
      readonly line: string;
      readonly condition: TextCondition;
      readonly text: string;
    }
  | { readonly kind: "replace"; readonly line: string; readonly condition: TextCondition; readonly text: string }
  | { readonly kind: "delete"; readonly line: string; readonly condition: TextCondition };

export interface ITextEditFailure {
  readonly line: string;
  readonly reason: string;
}

function matcher(line: string, condition: TextCondition): (candidate: string) => boolean {
  switch (condition) {
    case TextCondition.Equal:
      return (candidate) => candidate === line;
    case TextCondition.StartWith:
      return (candidate) => candidate.startsWith(line);
    case TextCondition.Mask: {
      const pattern = new RegExp(`^${line.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
      return (candidate) => pattern.test(candidate);
    }
    default: {
      const exhausted: never = condition;
      throw new Error(`unknown text condition ${String(exhausted)}`);
    }
  }
}

/**
 * Applies OIV text commands in order. Matching is case-sensitive and every matching line is affected; a command that
 * matches no line is reported and skipped.
 */
export function applyTextEdits(input: string, edits: readonly TextEdit[]): { text: string; failures: ITextEditFailure[] } {
  const newline = input.includes("\r\n") ? "\r\n" : "\n";
  let lines = input.split(/\r?\n/);
  const failures: ITextEditFailure[] = [];

  for (const edit of edits) {
    const added = "text" in edit ? edit.text.split(/\r?\n/) : [];
    if (edit.kind === "add") {
      lines.push(...added);
      continue;
    }
    const matches = matcher(edit.line, edit.condition);
    if (!lines.some(matches)) {
      failures.push({ line: edit.line, reason: "matches no line" });
      continue;
    }
    lines = lines.flatMap((current) => {
      if (!matches(current)) return [current];
      switch (edit.kind) {
        case "insert":
          return edit.where === TextWhere.Before ? [...added, current] : [current, ...added];
        case "replace":
          return added;
        case "delete":
          return [];
        default: {
          const exhausted: never = edit;
          throw new Error(`unknown text command ${JSON.stringify(exhausted)}`);
        }
      }
    });
  }
  return { text: lines.join(newline), failures };
}
