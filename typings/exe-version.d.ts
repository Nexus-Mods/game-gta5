// Vortex provides this module at runtime and it ships no types of its own.
declare module "exe-version" {
  export function getFileVersion(exePath: string): string;
  export default getFileVersion;
}
