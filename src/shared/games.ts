import { Edition } from "./edition";

export interface IGameInfo {
  readonly edition: Edition;
  /** Vortex game id; the Enhanced id matches its Nexus domain */
  readonly gameId: string;
  readonly name: string;
  readonly steamAppId: string;
  /** the game exe; also where the archive keys are read from */
  readonly exe: string;
  readonly parameters: readonly string[];
  /** the name an ASI loader goes by for this edition: Legacy loads dinput8.dll, Enhanced xinput1_4.dll */
  readonly asiLoader: string;
  /** ASI loader file names an ASI-loading DLL may go by */
  readonly asiLoaders: readonly string[];
}

const ASI_LOADERS = ["dinput8.dll", "xinput1_4.dll", "dsound.dll", "version.dll", "winmm.dll", "winhttp.dll"];

export const GAMES: Record<Edition, IGameInfo> = {
  [Edition.Legacy]: {
    edition: Edition.Legacy,
    gameId: "gta5",
    name: "Grand Theft Auto V",
    steamAppId: "271590",
    exe: "GTA5.exe",
    parameters: ["-scOfflineOnly", "-nobattleye"],
    asiLoader: "dinput8.dll",
    asiLoaders: ASI_LOADERS,
  },
  [Edition.Enhanced]: {
    edition: Edition.Enhanced,
    gameId: "gta5enhanced",
    name: "Grand Theft Auto V Enhanced",
    steamAppId: "3240220",
    exe: "GTA5_Enhanced.exe",
    parameters: ["-nobattleye"],
    asiLoader: "xinput1_4.dll",
    asiLoaders: ASI_LOADERS,
  },
};

/** The game a Vortex game id belongs to, if it's one of ours. */
export function gameById(gameId: string | undefined): IGameInfo | undefined {
  return Object.values(GAMES).find((game) => game.gameId === gameId);
}
