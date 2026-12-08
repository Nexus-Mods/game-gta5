import { EventEmitter } from "node:events";

import { describe, expect, it } from "vitest";

import { isPageDownload, startDownload } from "./downloads";

describe("startDownload", () => {
  it("leaves installing the download to the caller", async () => {
    const events = new EventEmitter();
    let options: unknown;
    events.on("start-download", (_urls, _modInfo, _fileName, callback, _redownload, startOptions) => {
      options = startOptions;
      callback(null, "download-id");
    });

    await expect(startDownload(events, ["https://example.com/mod.zip"], {})).resolves.toBe("download-id");
    expect(options).toEqual({ allowInstall: false });
  });
});

describe("isPageDownload", () => {
  it.each([
    ["current Vortex", Object.assign(new Error("not a file"), { data: { kind: "download:is-html", url: "https://example.com" } })],
    ["older Vortex", Object.assign(new Error("not a file"), { name: "DownloadIsHTML" })],
  ])("recognises a link that led to a web page, as %s reports it", (_host, err) => {
    expect(isPageDownload(err)).toBe(true);
  });

  it("tells other download failures apart", () => {
    expect(isPageDownload(new Error("ECONNRESET"))).toBe(false);
  });
});
