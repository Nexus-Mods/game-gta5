import * as React from "react";
import { Alert } from "react-bootstrap";
import { useTranslation } from "react-i18next";

import { Dashlet } from "@nexusmods/vortex-api";

function GTA5Dashlet(): React.JSX.Element {
  const { t } = useTranslation(["common", "gta5-support"]);
  return (
    <Dashlet title={t("Grand Theft Auto V")} className="dashlet-gta5">
      <Alert bsStyle="warning">
        {t(
          "Vortex only starts the game in offline mode, using mods in online mode is against the games EULA "
            + "and may lead to a ban! ",
        )}
        {t('Please ensure you "Purge" mods before starting the game outside Vortex.')}
      </Alert>
    </Dashlet>
  );
}

export default GTA5Dashlet;
