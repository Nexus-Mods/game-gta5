# GTA V support

Adds Vortex support for Grand Theft Auto V, Legacy and Enhanced. You can use it to install ASI plugins and scripts,
replacers, OIV packages, game archives and add-on packs.

The two editions are separate games in Vortex, "Grand Theft Auto V" and "Grand Theft Auto V Enhanced", each with its
own mods and profiles.

OpenIV is not needed: Vortex builds the modded game archives itself, and RageOpenV loads them.

## What you need

Vortex checks the game folder for the tools your mods need and warns when one is missing. Each warning has a Fix
button. Tools that Fix installs are added as mods, so a purge removes them again.

- **RageOpenV and an ASI loader**: without them the game ignores the mods folder. Fix installs whichever is missing,
  RageOpenV by Chiheb-Bacha and the Ultimate ASI Loader by ThirteenAG, from their GitHub releases.
- **ScriptHookV**: only needed when a plugin in the game folder runs on it; the warning says which. Fix installs the
  latest version from dev-c.com, or opens the page in Vortex's browser if the download fails. After a game update,
  the warning stays until dev-c.com releases a ScriptHookV for the new version.
- **ScriptHookVDotNet**: only needed when the scripts folder has .NET scripts. Fix installs ScriptHookVDotNet Enhanced
  from its GitHub releases.
- **No OpenIV plugins**: OpenIV.asi and OpenRPF.asi conflict with RageOpenV. Fix renames them to OpenIV.asi.disabled
  and OpenRPF.asi.disabled; a purge leaves them renamed, so rename them back to use OpenIV again.

The checks run when you switch to the game, and all but the OpenIV plugin check also after each deployment.

## How mods are installed

The extension looks at what a mod contains and gives it one of these mod types, shown in the Mod Type column. If a
mod was detected wrongly, you can change its type there.

- **Add-on packs** (mods with a dlc.rpf) get the "gta5dlc" type and deploy to mods\update\x64\dlcpacks. Vortex adds
  them to the game's DLC list.
- **OIV packages** and **replacers** (loose files that replace files inside the game's archives) get the default
  type. Vortex works out where each replacer file belongs and asks you when a file could go to several places.
- **Game archives** (.rpf files in a mods, update or x64 folder) get the "gta5rpf" type and deploy to the mods folder.
- **ASI plugins, ScriptHookV and scripts** get the "gta5asi" type and deploy to the game folder. A mod that also ships
  add-on packs gets this type too, and its packs still deploy to dlcpacks.

When a mod ships a Legacy and an Enhanced variant, only the one for your edition is installed. Readmes and
screenshots are skipped. If some files of a mod don't fit anywhere, a notification lists them.

## How deployment works

Deploy as you would for any other game. After the files are deployed, Vortex applies the OIV packages and replacers
to copies of the game's archives in the mods folder. The game's own archives are never changed.

- If Vortex has to replace a file another tool made, it asks first, then moves the file aside and puts it back when
  you purge. If you cancel, the game archives are not built and your OIV packages and replacers are not applied.
- If a change can't be applied, a notification lists it.
- The first build downloads the archive decryption keys from CodeWalker's GitHub repository, so it needs an internet
  connection.

Purging removes everything Vortex deployed or built.

## Online play

Mods in GTA Online can get your account banned, and there is nothing we can do about that. We do not support or
condone using them online.

Vortex starts the Legacy edition in offline mode, and both editions without BattlEye. If you want to play online,
purge your mods first. Your next deployment puts them all back.
