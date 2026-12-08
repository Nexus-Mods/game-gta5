import type { EventEmitter } from "node:events";

/**
 * Whether a download failed because its link led to a web page instead of a file. Current Vortex reports it as a
 * VortexError of kind download:is-html, older Vortex as an error named DownloadIsHTML.
 */
export function isPageDownload(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const kind = (err as Error & { data?: { kind?: unknown } }).data?.kind;
  return kind === "download:is-html" || err.name === "DownloadIsHTML";
}

/**
 * Starts a download with Vortex's downloader; resolves with its id once it finishes. The caller installs it, so
 * Vortex's own install-on-download setting is held off.
 */
export function startDownload(
  events: Pick<EventEmitter, "emit">,
  urls: string[],
  modInfo: Record<string, unknown>,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    events.emit(
      "start-download",
      urls,
      modInfo,
      undefined,
      (err: Error | null, downloadId: string) => (err ? reject(err) : resolve(downloadId)),
      undefined,
      { allowInstall: false },
    );
  });
}
