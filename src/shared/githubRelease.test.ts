import { describe, expect, it } from "vitest";

import { zipAssetUrl } from "./githubRelease";

describe("zipAssetUrl", () => {
  const asset = (name: string) => ({ name, browser_download_url: `https://github.com/owner/repo/releases/download/v1/${name}` });

  it("picks the zip from a GitHub release's assets", () => {
    const release = { assets: [asset("checksums.txt"), asset("ScriptHookVDotNetEnhanced-v1.1.0.6.zip")] };

    expect(zipAssetUrl(release)).toBe("https://github.com/owner/repo/releases/download/v1/ScriptHookVDotNetEnhanced-v1.1.0.6.zip");
  });

  it("finds nothing in a release without a zip or in an error response", () => {
    expect(zipAssetUrl({ assets: [asset("checksums.txt")] })).toBeUndefined();
    expect(zipAssetUrl({})).toBeUndefined();
  });
});
