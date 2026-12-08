import { describe, expect, it } from "vitest";

import { Edition } from "./edition";
import { HookStatus, scriptHookDownloadUrl, scriptHookStatus } from "./scriptHook";

describe("scriptHookStatus", () => {
  it("reports a hook that is missing", () => {
    expect(scriptHookStatus(undefined, "1.0.3889.0", Edition.Legacy)).toBe(HookStatus.Missing);
  });

  it("accepts the hook built for the Legacy game version", () => {
    expect(scriptHookStatus("3889.0.1158.13", "1.0.3889.0", Edition.Legacy)).toBe(HookStatus.Current);
  });

  it("reports a hook built for an older Legacy game version as outdated", () => {
    expect(scriptHookStatus("3788.0.1013.34", "1.0.3889.0", Edition.Legacy)).toBe(HookStatus.Outdated);
  });

  it("accepts the hook built for the Enhanced game build, whatever the revision", () => {
    expect(scriptHookStatus("3889.0.1158.13", "1.0.1158.16", Edition.Enhanced)).toBe(HookStatus.Current);
  });

  it("reports a hook built for an older Enhanced game build as outdated", () => {
    expect(scriptHookStatus("3788.0.1013.34", "1.0.1158.16", Edition.Enhanced)).toBe(HookStatus.Outdated);
  });
});

describe("scriptHookDownloadUrl", () => {
  const PAGE = "https://www.dev-c.com/gtav/scripthookv/";
  const downloadRow = (file: string, label: string) => `<td><a href="/files/${file}" target="_blank">${label}</a></td>`;

  it("finds the ScriptHookV zip linked from its download page", () => {
    const html = downloadRow("ScriptHookV_3889.0_1158.13.zip", "Download") + downloadRow("ScriptHookV_SDK_1.0.617.1a.zip", "Download SDK");

    expect(scriptHookDownloadUrl(html, PAGE)).toBe("https://www.dev-c.com/files/ScriptHookV_3889.0_1158.13.zip");
  });

  it("finds nothing on a page without a ScriptHookV zip", () => {
    expect(scriptHookDownloadUrl(downloadRow("ScriptHookV_SDK_1.0.617.1a.zip", "Download SDK"), PAGE)).toBeUndefined();
  });
});
