import { describe, expect, it } from "vitest";

import { applyTextEdits, TextCondition, TextWhere } from "./textEdits";

const lines = (...values: string[]) => values.join("\r\n");

describe("applyTextEdits", () => {
  it("appends a line with add", () => {
    expect(applyTextEdits(lines("a", "b"), [{ kind: "add", text: "c" }]).text).toBe(lines("a", "b", "c"));
  });

  it("inserts before and after every line equal to the given one", () => {
    const { text } = applyTextEdits(lines("x", "y", "x"), [
      { kind: "insert", where: TextWhere.Before, line: "x", condition: TextCondition.Equal, text: "before" },
      { kind: "insert", where: TextWhere.After, line: "y", condition: TextCondition.Equal, text: "after" },
    ]);

    expect(text).toBe(lines("before", "x", "y", "after", "before", "x"));
  });

  it("replaces lines that start with the given text", () => {
    const { text } = applyTextEdits(lines("setting=1", "other=2", "setting=3"), [
      { kind: "replace", line: "setting=", condition: TextCondition.StartWith, text: "setting=9" },
    ]);

    expect(text).toBe(lines("setting=9", "other=2", "setting=9"));
  });

  it("deletes lines matching a mask, where * stands for any text", () => {
    const { text } = applyTextEdits(lines("#comment", "keep", "# another", "k#eep"), [
      { kind: "delete", line: "#*", condition: TextCondition.Mask },
    ]);

    expect(text).toBe(lines("keep", "k#eep"));
  });

  it("matches case-sensitively", () => {
    const { text, failures } = applyTextEdits(lines("Value"), [
      { kind: "delete", line: "value", condition: TextCondition.Equal },
    ]);

    expect(text).toBe(lines("Value"));
    expect(failures).toEqual([{ line: "value", reason: "matches no line" }]);
  });

  it("inserts multi-line text as separate lines with the file's line endings", () => {
    const { text } = applyTextEdits(lines("a", "z"), [
      { kind: "insert", where: TextWhere.After, line: "a", condition: TextCondition.Equal, text: "b\nc" },
    ]);

    expect(text).toBe(lines("a", "b", "c", "z"));
  });
});
