import "./styles.css";
import { InputManager } from "./InputManager";
import { NetworkManager } from "./NetworkManager";
import {
  createDefaultGrid,
  GRID_HEIGHT,
  GRID_WIDTH,
  gridMatrixToStrings,
  normalizePlayerId,
} from "./core/ArenaConfig";
import { EventBus } from "./core/EventBus";
import { INetworkManager } from "./network/INetworkManager";
import { MessageDispatcher } from "./network/MessageDispatcher";
import { MockNetworkManager } from "./network/MockNetworkManager";
import { ArenaRenderer } from "./render/ArenaRenderer";
import { ArenaAssetUrls } from "./render/SpriteAtlas";
import { GameStartedEvent, GridCoordinate } from "./types/game";
import { GameUiController } from "./ui/GameUiController";

const ARENA_ASSET_URLS: ArenaAssetUrls = {
  grass: new URL("./assets/Grass.png", import.meta.url).href,
  solidBlock: new URL("./assets/block_solid.png", import.meta.url).href,
  crateSheet: new URL("./assets/crate_sheet.png", import.meta.url).href,
  bombSheet: new URL("./assets/bomb_sheet.png", import.meta.url).href,
  explosionSheet: new URL("./assets/explosion_sheet.png", import.meta.url).href,
  deathSheet: new URL("./assets/death_sheet.png", import.meta.url).href,
  bonusSheet: new URL("./assets/bonus_sheet.png", import.meta.url).href,
  players: [
    new URL("./assets/bomberman.png", import.meta.url).href,
    new URL("./assets/bomberman_p2.png", import.meta.url).href,
    new URL("./assets/bomberman_p3.png", import.meta.url).href,
    new URL("./assets/bomberman_p4.png", import.meta.url).href,
  ],
};

/**
 * État encapsulé de la session active du client (évite tout export mutable `let`).
 */
export interface GameSession {
  networkManager: INetworkManager | null;
  inputManager: InputManager | null;
  renderer: ArenaRenderer | null;
  localPlayerId: string;
}

export const eventBus = new EventBus();
export const messageDispatcher = new MessageDispatcher(eventBus);

export const activeSession: GameSession = {
  networkManager: null,
  inputManager: null,
  renderer: null,
  localPlayerId: "p1",
};

/**
 * Crée l'instance réseau adaptée (Mock hors-ligne complet ou WebSocket Node.js).
 *
 * @param useMock Active la simulation hors-ligne.
 * @param botCount Nombre de bots IA (1 à 3) en mode hors-ligne.
 * @returns Instance conforme à INetworkManager.
 */
export function createNetworkManager(
  useMock: boolean,
  botCount: number = 1,
): INetworkManager {
  if (useMock) {
    const defaultGrid = createDefaultGrid();
    return new MockNetworkManager(
      gridMatrixToStrings(defaultGrid),
      2000,
      2,
      {
        fullSimulation: true,
        p1Start: { x: 0, y: 0 },
        p2Start: { x: GRID_WIDTH - 1, y: GRID_HEIGHT - 1 },
        botCount,
        bonusDropChance: 0.2,
      },
    );
  }

  const rawHost = window.location.hostname;
  const wsHost =
    rawHost && rawHost !== "tauri.localhost" ? rawHost : "localhost";
  const defaultWsUrl = `ws://${wsHost}:8080`;

  return new NetworkManager(
    import.meta.env.VITE_WS_URL || defaultWsUrl,
    (status) => {
      eventBus.emit("network:status", status);
    },
  );
}

/**
 * Arrête l'arène PixiJS et le clavier sans couper la connexion Lobby (retour au salon).
 */
export function teardownArenaView(): void {
  activeSession.inputManager?.destroy();
  activeSession.inputManager = null;

  activeSession.renderer?.destroy();
  activeSession.renderer = null;

  if (activeSession.networkManager instanceof MockNetworkManager) {
    activeSession.networkManager.stopBotSimulation();
  }
}

/**
 * Ferme et nettoie toutes les ressources réseau, clavier et PixiJS de la session en cours.
 */
export function teardownActiveSession(): void {
  teardownArenaView();
  activeSession.networkManager?.disconnect?.();
  activeSession.networkManager = null;
}

/**
 * Détermine l'identifiant du joueur local selon le mode choisi et l'URL.
 */
function resolveLocalPlayerId(useMock: boolean): string {
  const urlPlayer = new URLSearchParams(window.location.search).get("player");
  if (urlPlayer && urlPlayer.trim().length > 0) {
    return urlPlayer.trim();
  }
  if (useMock) {
    return "p1";
  }
  const bytes = new Uint32Array(1);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    bytes[0] = Date.now() & 0xffffffff;
  }
  const suffix = bytes[0].toString(36).slice(0, 4);
  return `player-${suffix}`;
}

/**
 * Initialise ou réinitialise la couche réseau lors de l'entrée dans le Lobby.
 */
function connectLobbySession(
  playerName: string,
  useMock: boolean,
  botCount: number,
): void {
  teardownActiveSession();
  activeSession.localPlayerId = resolveLocalPlayerId(useMock);
  uiController.setLocalPlayerId(activeSession.localPlayerId);

  const network = createNetworkManager(useMock, botCount);
  activeSession.networkManager = network;
  network.connect();
  network.listen((rawData: unknown) => {
    messageDispatcher.dispatch(rawData);
  });

  network.sendMessage({
    type: "JOIN_LOBBY",
    payload: { playerName, botCount },
    event: "JOIN_LOBBY",
    data: {
      playerId: activeSession.localPlayerId,
      name: playerName,
      playerName,
      botCount,
    },
  });
}

const BASE_PLAYER_STEP_MS = 140;
let localSpeedPickups = 0;
let localPlayerPosition: GridCoordinate = { x: 0, y: 0 };

interface LaunchArenaOptions {
  readonly emitStartGame?: boolean;
  readonly initialState?: GameStartedEvent;
}

function syncLocalPositionFromPlayers(
  players: GameStartedEvent["players"],
): void {
  const localSpawn = players.find(
    (p) => normalizePlayerId(p.playerId) === activeSession.localPlayerId,
  );
  if (localSpawn) {
    localPlayerPosition = { x: localSpawn.x, y: localSpawn.y };
  }
}

/**
 * Lance l'arène PixiJS, les contrôles clavier et démarre les bots tactiques en mode Mock.
 */
async function launchArenaSession(
  options: LaunchArenaOptions = {},
): Promise<void> {
  const gameBoard = document.querySelector<HTMLElement>("#game-board");
  if (!gameBoard) {
    throw new Error("#game-board introuvable");
  }

  teardownArenaView();
  localSpeedPickups = 0;
  localPlayerPosition = { x: 0, y: 0 };
  if (options.initialState) {
    syncLocalPositionFromPlayers(options.initialState.players);
  }

  const renderer = new ArenaRenderer(
    gameBoard,
    eventBus,
    activeSession.localPlayerId,
    ARENA_ASSET_URLS,
  );
  activeSession.renderer = renderer;
  await renderer.init();

  if (activeSession.renderer !== renderer) {
    renderer.destroy();
    return;
  }

  if (options.initialState) {
    renderer.applyInitialState(options.initialState);
  }

  activeSession.inputManager = new InputManager(
    (message) => {
      const bombCoords =
        message.type === "PLACE_BOMB"
          ? { x: localPlayerPosition.x, y: localPlayerPosition.y }
          : {};
      activeSession.networkManager?.sendMessage({
        ...message,
        event: message.type,
        data: {
          ...message.payload,
          ...bombCoords,
          playerId: activeSession.localPlayerId,
        },
      });
    },
    {
      stepIntervalMs: BASE_PLAYER_STEP_MS,
      continuousHold: true,
      canUseBonus: (slot) => uiController.hasBonusAtSlot(slot),
    },
  );

  if (options.emitStartGame === false) {
    return;
  }

  if (activeSession.networkManager instanceof MockNetworkManager) {
    activeSession.networkManager.sendMessage({
      type: "START_GAME",
      payload: {},
    });
    activeSession.networkManager.startBotSimulation(360);
  } else {
    activeSession.networkManager?.sendMessage({
      type: "START_GAME",
      payload: {},
      event: "START_GAME",
      data: { playerId: activeSession.localPlayerId },
    });
  }
}

const initialUrlMock =
  new URLSearchParams(window.location.search).get("mock") === "true";

let lastJoinedPlayerName = "Joueur 1";

eventBus.on("game:started", (event) => {
  localSpeedPickups = 0;
  activeSession.inputManager?.setStepInterval(BASE_PLAYER_STEP_MS);
  activeSession.inputManager?.setEnabled(true);
  activeSession.renderer?.setLocalMoveDuration(BASE_PLAYER_STEP_MS);
  syncLocalPositionFromPlayers(event.players);
});

eventBus.on("player:moved", (event) => {
  if (normalizePlayerId(event.playerId) === activeSession.localPlayerId) {
    localPlayerPosition = { x: event.x, y: event.y };
  }
});

eventBus.on("game:over", () => {
  activeSession.inputManager?.setEnabled(false);
});

eventBus.on("bonus:activated", (event) => {
  if (
    event.type === "SPEED_UP" &&
    normalizePlayerId(event.playerId) === activeSession.localPlayerId
  ) {
    localSpeedPickups = Math.min(localSpeedPickups + 1, 2);
    const fasterMs = Math.max(80, BASE_PLAYER_STEP_MS - localSpeedPickups * 30);
    activeSession.inputManager?.setStepInterval(fasterMs);
    activeSession.renderer?.setLocalMoveDuration(fasterMs);
  }
});

export const uiController = new GameUiController(
  eventBus,
  {
    onJoinLobby: (playerName: string, useMock: boolean, botCount: number) => {
      lastJoinedPlayerName = playerName;
      connectLobbySession(playerName, useMock, botCount);
    },
    onBotCountChange: (botCount: number) => {
      activeSession.networkManager?.sendMessage({
        type: "SET_BOT_COUNT",
        payload: { botCount },
        event: "SET_BOT_COUNT",
        data: { botCount },
      });
    },
    onToggleReady: (isReady: boolean) => {
      activeSession.networkManager?.sendMessage({
        type: "PLAYER_READY",
        payload: { ready: isReady },
        event: "PLAYER_READY",
        data: { playerId: activeSession.localPlayerId, ready: isReady },
      });
    },
    onStartGame: async () => {
      if (
        uiController.getIsMockMode() &&
        activeSession.networkManager instanceof MockNetworkManager
      ) {
        // Réinitialise une carte neuve avant chaque démarrage depuis le lobby
        connectLobbySession(
          lastJoinedPlayerName,
          true,
          uiController.getBotCount(),
        );
      }
      await launchArenaSession();
    },
    onRemoteGameStarted: async (event: GameStartedEvent) => {
      await launchArenaSession({ emitStartGame: false, initialState: event });
    },
    onReplay: async () => {
      if (uiController.getIsMockMode()) {
        connectLobbySession(
          lastJoinedPlayerName,
          true,
          uiController.getBotCount(),
        );
      }
      await launchArenaSession();
    },
    onReturnToLobby: () => {
      teardownArenaView();
      if (uiController.getIsMockMode()) {
        connectLobbySession(
          lastJoinedPlayerName,
          true,
          uiController.getBotCount(),
        );
      }
    },
    onReturnToMenu: () => {
      teardownActiveSession();
    },
  },
  initialUrlMock,
);

uiController.mount();
