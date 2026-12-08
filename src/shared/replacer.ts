import { type types, util } from "@nexusmods/vortex-api";

import type { IInstallerDialogState, IOptions } from "../InstallDialog";
import type { IReplacerTarget } from "./nameMap";

interface IAmbiguousSource {
  source: string[];
  destination: string;
}

interface ICopy {
  source: string;
  destination: string;
}

export const installerState = util.makeReactive<IInstallerDialogState>({
  options: [],
  text: "",
  labelKey: "",
  labelChoices: "",
  callback: undefined,
});

function invokeDialog(
  options: IOptions,
  text: string,
  labelKey: string,
  labelChoices: string,
): Promise<Array<{ key: string; choice: string }>> {
  return new Promise((resolve, reject) => {
    installerState.options = options;
    installerState.text = text;
    installerState.labelKey = labelKey;
    installerState.labelChoices = labelChoices;
    installerState.callback = (err, result) => {
      installerState.callback = undefined;
      if (err !== null) {
        reject(err);
      } else {
        resolve(result);
      }
    };
  });
}

async function disambiguateDestination(input: readonly IReplacerTarget[]): Promise<ICopy[]> {
  const ambiguous = input.filter((copy) => copy.destination.length > 1);
  const clear = input
    .filter((copy) => copy.destination.length <= 1)
    .map((copy) => ({ source: copy.source, destination: copy.destination[0] }));

  if (ambiguous.length === 0) {
    return clear;
  }

  const choices = await invokeDialog(
    ambiguous.map((copy) => ({ key: copy.source, options: [...copy.destination] })),
    "It's unclear where these files should be installed, there are multiple options.",
    "Source",
    "Destination",
  );
  return [...choices.map((choice) => ({ source: choice.key, destination: choice.choice })), ...clear];
}

async function disambiguateSource(input: IAmbiguousSource[]): Promise<ICopy[]> {
  const ambiguous = input.filter((copy) => copy.source.length > 1);
  const clear = input
    .filter((copy) => copy.source.length <= 1)
    .map((copy) => ({ source: copy.source[0], destination: copy.destination }));

  if (ambiguous.length === 0) {
    return clear;
  }

  const choices = await invokeDialog(
    ambiguous.map((copy) => ({ key: copy.destination, options: copy.source })),
    "Multiple files would be installed to the same destination, you have to pick which to keep.",
    "Destination",
    "Source",
  );
  return [...choices.map((choice) => ({ destination: choice.key, source: choice.choice })), ...clear];
}

function groupByDestination(copies: ICopy[]): IAmbiguousSource[] {
  /** Sources keyed by the destination they copy to. */
  const sourcesByDestination: Record<string, string[]> = {};
  for (const copy of copies) {
    (sourcesByDestination[copy.destination] ??= []).push(copy.source);
  }
  return Object.entries(sourcesByDestination).map(([destination, source]) => ({ source, destination }));
}

/** Copy instructions for replacer targets, asking the user where a file could go to several places. */
export async function replacerInstructions(targets: readonly IReplacerTarget[]): Promise<types.IInstruction[]> {
  const byDestination = await disambiguateDestination(targets);
  const copies = await disambiguateSource(groupByDestination(byDestination));
  return copies.map((copy) => ({ ...copy, type: "copy" }));
}
