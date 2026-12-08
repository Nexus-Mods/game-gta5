import { describe, expect, it } from "vitest";

import { Edition } from "./edition";
import { HookStatus, scriptHookStatus } from "./scriptHook";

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
