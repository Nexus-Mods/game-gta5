import { readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { resolve } from "node:path";

import { rolldown } from "rolldown";

/**
 * Modules Vortex provides at runtime stay as bare requires; bundling one ships a
 * second copy of a singleton (React especially) that breaks at runtime.
 * `externals.json` lists the packages this extension uses that Vortex's
 * `src/main/package.json` also ships.
 */
function getExternals() {
  const provided = JSON.parse(readFileSync(resolve(import.meta.dirname, "externals.json"), "utf8"));
  const ids = [...new Set([...builtinModules.filter((m) => !m.startsWith("_")), ...provided, "electron"])];

  // Match the package itself and any subpath, so `react/jsx-runtime` stays external too.
  return ids.map((id) => new RegExp(`^${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|/)`));
}

/**
 * Vortex resolves `vortex-api` in every version but `@nexusmods/vortex-api` only
 * from 2.2.0, so the bundle asks for the unscoped name.
 */
function vortexApiPlugin() {
  return {
    name: "vortex-api",
    resolveId(id) {
      if (id === "@nexusmods/vortex-api" || id === "vortex-api") {
        return { id: "vortex-api", external: true };
      }
    },
  };
}

/** Copies the files Vortex expects alongside the bundle. */
function copyAssetsPlugin() {
  return {
    name: "copy-assets",
    generateBundle() {
      const assets = [
        "gameart.png",
        "5mods.svg",
        "assembly.xml",
        "namemap-legacy.json",
        "namemap-enhanced.json",
        "style.scss",
      ];
      for (const fileName of assets) {
        this.emitFile({ type: "asset", fileName, source: readFileSync(resolve(import.meta.dirname, "assets", fileName)) });
      }
    },
  };
}

const bundle = await rolldown({
  input: resolve(import.meta.dirname, "src", "index.tsx"),
  platform: "node",
  external: getExternals(),
  resolve: { tsconfigFilename: resolve(import.meta.dirname, "tsconfig.json") },
  plugins: [vortexApiPlugin(), copyAssetsPlugin()],
});

await bundle.write({
  file: resolve(import.meta.dirname, "dist", "index.js"),
  format: "cjs",
  sourcemap: true,
  exports: "auto",
});

await bundle.close();
