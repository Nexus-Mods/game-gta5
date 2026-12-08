export interface IGitHubRelease {
  readonly assets?: ReadonlyArray<{ readonly name: string; readonly browser_download_url: string }>;
}

/** The download link of the zip in a GitHub release response; undefined for an error response or a release without one. */
export function zipAssetUrl(release: IGitHubRelease): string | undefined {
  return release.assets?.find((asset) => asset.name.toLowerCase().endsWith(".zip"))?.browser_download_url;
}
