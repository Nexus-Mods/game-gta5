import * as React from "react";
import { Alert, Button, Table } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import Select, { type Option, type Options } from "react-select";

import { FlexLayout, Modal } from "@nexusmods/vortex-api";

export type IOptions = Array<{ key: string; options: string[] }>;

export interface IInstallerDialogState {
  options: IOptions;
  text: string;
  labelKey: string;
  labelChoices: string;
  callback: (err: Error, res: Array<{ key: string; choice: string }>) => void;
}

export interface IBaseProps {
  readonly visible: boolean;
  readonly onHide: () => void;
  readonly state: Readonly<IInstallerDialogState>;
}

interface IPicks {
  /** the options these picks were made for; a new dialog brings a new array */
  readonly options: IOptions | undefined;
  /** keyed by option key */
  readonly choiceByKey: Readonly<Record<string, string>>;
}

function InstallDialog(props: Readonly<IBaseProps>): React.JSX.Element {
  const { onHide, state } = props;
  const { callback, labelKey, labelChoices, options, text } = state;
  const { t } = useTranslation(["common", "gta5"]);
  const [picks, setPicks] = React.useState<IPicks>({ options: undefined, choiceByKey: {} });

  const choiceByKey = picks.options === options ? picks.choiceByKey : {};
  const choices = (options ?? []).map((opt) => ({ key: opt.key, choice: choiceByKey[opt.key] ?? opt.options[0] }));

  const pick = (optionKey: string, newValue: Option<string> | Options<string>) => {
    // the select is single-choice, so it always reports one option
    const choice = (newValue as Option<string>).value;
    setPicks((previous) => ({
      options,
      choiceByKey: { ...(previous.options === options ? previous.choiceByKey : {}), [optionKey]: choice },
    }));
  };

  const apply = () => {
    callback?.(null, choices);
  };

  return (
    <Modal id="gta5-installer" show={callback !== undefined} onHide={onHide}>
      <Modal.Header>
        <h4>{t("GTA5 Mod Installer")}</h4>
      </Modal.Header>
      <Modal.Body>
        <FlexLayout type="column">
          <FlexLayout.Fixed>
            <Alert bsStyle="info">
              {t("Sorry, Vortex can't automatically figure out how to install this mod, please select manually.")}
              <br />
              {t(text)}
            </Alert>
          </FlexLayout.Fixed>
          <FlexLayout.Flex className="gta5-selection-container">
            <Table>
              <thead>
                <tr>
                  <th>{t(labelKey)}</th>
                  <th>{t(labelChoices)}</th>
                </tr>
              </thead>
              <tbody>
                {choices.map((row, rowIdx) => (
                  <tr key={row.key}>
                    <td>{row.key}</td>
                    <td>
                      <Select
                        className="select-compact"
                        options={options[rowIdx].options.map((value) => ({ value, label: value }))}
                        value={row.choice}
                        onChange={(newValue) => pick(row.key, newValue)}
                        clearable={false}
                        autosize={false}
                        searchable={false}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </FlexLayout.Flex>
        </FlexLayout>
      </Modal.Body>
      <Modal.Footer>
        <Button onClick={apply}>{t("Continue")}</Button>
      </Modal.Footer>
    </Modal>
  );
}

export default InstallDialog;
