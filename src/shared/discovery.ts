import { selectors, type types } from "@nexusmods/vortex-api";

import { gameById, type IGameInfo } from "./games";

/** One of our games with the folder Vortex discovered it in, or undefined for other or undiscovered games. */
export function discoveredGame(state: types.IState, gameId: string | undefined): { game: IGameInfo; gamePath: string } | undefined {
  const game = gameById(gameId);
  const gamePath = game === undefined ? undefined : selectors.discoveryByGame(state, game.gameId)?.path;
  return gamePath === undefined ? undefined : { game, gamePath };
}
