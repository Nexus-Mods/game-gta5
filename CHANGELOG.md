# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.5]

### Changed

- Files a mod leaves out beside its main content, such as optional alternatives, show as an info notice that says why, not as a warning.

### Fixed

- The game loads when a mod replaces a file of 16 MB or more in its archives, such as the blood textures of Improvements in Gore.
- Mods with an add-on pack and scripts, such as Dismemberment Ultimate, install the images and other data files in their script folders.

## [0.1.4]

### Fixed

- Replacers for files in any of the game's archives install, such as a new night sky for x64a.rpf, and replacers for files a game update changed go to the updated copy without asking.

## [0.1.3]

### Fixed

- Script mods such as Menyoo install with all their data files, including the text lists and images in their own folders.

## [0.1.2]

### Fixed

- The game keeps loading its own DLC packs when Vortex deploys an add-on pack, so the prologue can be finished.

## [0.1.1]

### Changed

- The extension declares its Nexus Mods game, Grand Theft Auto V Enhanced.

## [0.1.0]

### Added

- Support for GTA V Enhanced.
- A RageOpenV check that warns when RageOpenV or an ASI loader is missing. Fix installs what's missing from its
  official release as a mod.
- An OpenIV plugin check that warns when OpenIV.asi or OpenRPF.asi sits beside RageOpenV. Fix renames each to
  `<name>.disabled`.
- A ScriptHookVDotNet check that warns when .NET scripts are deployed without it. Fix installs ScriptHookVDotNet
  Enhanced from its latest GitHub release.
- A "File not made by Vortex" dialog asks before Vortex moves aside a file another tool made. The file is put back on
  purge.
- A notification lists the mod changes Vortex couldn't apply, and another lists the files of a mod that weren't
  installed.

### Changed

- Mods deploy without OpenIV; RageOpenV loads them in both editions. Purge removes the game archives Vortex built.
- Archives that ship a Legacy and an Enhanced variant install only the one for your edition.
- A lone ASI loader installs under the name your edition loads.
- Mods that ship ASI plugins or scripts next to add-on packs install to the game folder, plugins and scripts included.
- Add-on packs installed with 0.0.18 keep loading after the upgrade, with no reinstall.
- The game launches with `-nobattleye`.
- The ScriptHookV check warns only when a deployed plugin runs on ScriptHookV, and names those plugins. On Enhanced, a
  hook made for a game build is accepted on that build's later revisions.
- The ScriptHookV Fix installs the latest version from dev-c.com and opens the page in Vortex's browser only when
  that fails.
- The ScriptHookV, RageOpenV and ScriptHookVDotNet checks run on game activation and after each deployment.

### Removed

- The OpenIV and OpenIV.asi checks, the "deploy before you play" prompt and the Vortex texture in the game's menu.

### Fixed

- A download started by a Fix installs once, even with automatic installs turned on.
- ScriptHookV installs without its bundled ASI loaders (`dinput8.dll`, `xinput1_4.dll`), so it no longer conflicts
  with the Ultimate ASI Loader.
