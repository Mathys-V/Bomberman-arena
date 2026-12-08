/**
 * @jest-environment jsdom
 */

import { EventBus } from "../core/EventBus";
import { GameUiController, UiActions } from "./GameUiController";

function buildDomFixture(): void {
  document.body.innerHTML = `
    <section id="home-screen" class="home-screen" data-cy="menu-screen">
      <h1 id="page-title" data-cy="title">Bomberman <span>Arena</span></h1>
      <button id="mode-online-btn" class="mode-pill is-active" type="button">En ligne</button>
      <button id="mode-mock-btn" class="mode-pill" type="button">Hors-ligne</button>
      <p id="mode-description"></p>
      <form id="menu-form">
        <input id="pseudo-input" data-cy="pseudo-input" type="text" />
        <button id="join-btn" data-cy="join-btn" type="submit">Rejoindre</button>
        <div id="error-msg" data-cy="error-msg" class="error-message hidden"></div>
      </form>
    </section>

    <section id="lobby-screen" class="home-screen hidden" data-cy="lobby-screen">
      <button id="lobby-back-btn" type="button">← Retour</button>
      <span id="lobby-room-badge"></span>
      <h2 id="lobby-title" data-cy="lobby-title">Lobby - Salon d'attente</h2>
      <strong id="player-name" data-cy="player-name"></strong>
      <span id="ready-status" data-cy="ready-status">Non prêt</span>
      <ul id="lobby-players-list"></ul>
      <button id="add-bot-btn" class="add-bot-btn hidden" type="button">+</button>
      <button id="ready-btn" data-cy="ready-btn" type="button">Prêt</button>
      <button id="play-button" data-cy="start-game-btn" type="button"><span>Lancer la partie</span></button>
      <output id="launch-status"></output>
    </section>

    <section id="game-screen" class="game-screen" hidden>
      <header id="game-hud">
        <button id="quit-game-btn" type="button">← Retour</button>
        <span id="hud-network-status"></span>
        <div id="hud-players"></div>
        <div id="bonus-inventory"></div>
        <strong id="hud-stat-bombs">1</strong>
        <strong id="hud-stat-flame">2</strong>
        <strong id="hud-stat-speed">1</strong>
      </header>
      <div id="game-board"></div>
      <div id="game-over-modal" hidden>
        <h2 id="game-over-title"></h2>
        <p id="game-over-subtitle"></p>
        <button id="replay-btn" type="button">Rejouer</button>
        <button id="back-lobby-btn" type="button">← Lobby</button>
        <button id="back-menu-btn" type="button">← Menu</button>
      </div>
    </section>
  `;
}

describe("GameUiController", () => {
  let eventBus: EventBus;
  let actions: jest.Mocked<UiActions>;
  let controller: GameUiController;

  beforeEach(() => {
    buildDomFixture();
    eventBus = new EventBus();
    actions = {
      onJoinLobby: jest.fn(),
      onBotCountChange: jest.fn(),
      onToggleReady: jest.fn(),
      onStartGame: jest.fn().mockResolvedValue(undefined),
      onRemoteGameStarted: jest.fn().mockResolvedValue(undefined),
      onReplay: jest.fn().mockResolvedValue(undefined),
      onReturnToLobby: jest.fn(),
      onReturnToMenu: jest.fn(),
    };
    controller = new GameUiController(eventBus, actions, false, document);
    controller.mount();
  });

  afterEach(() => {
    controller.destroy();
  });

  it("affiche une erreur si le pseudo fait moins de 2 caractères", () => {
    const input = document.querySelector<HTMLInputElement>("#pseudo-input")!;
    const joinBtn = document.querySelector<HTMLButtonElement>("#join-btn")!;
    const errorMsg = document.querySelector<HTMLElement>("#error-msg")!;

    input.value = "A";
    joinBtn.click();

    expect(errorMsg.classList.contains("hidden")).toBe(false);
    expect(errorMsg.textContent).toContain("au moins 2 caractères");
    expect(actions.onJoinLobby).not.toHaveBeenCalled();

    input.value = "Lukas";
    joinBtn.click();
    expect(errorMsg.classList.contains("hidden")).toBe(true);
    expect(errorMsg.textContent).toBe("");
  });

  it("bascule entre mode En ligne et Hors-ligne avant de rejoindre", () => {
    const mockBtn = document.querySelector<HTMLButtonElement>("#mode-mock-btn")!;
    const onlineBtn = document.querySelector<HTMLButtonElement>("#mode-online-btn")!;
    const desc = document.querySelector<HTMLElement>("#mode-description")!;

    mockBtn.click();
    expect(controller.getIsMockMode()).toBe(true);
    expect(mockBtn.classList.contains("is-active")).toBe(true);
    expect(desc.textContent).toContain("Hors-Ligne");

    onlineBtn.click();
    expect(controller.getIsMockMode()).toBe(false);
    expect(onlineBtn.classList.contains("is-active")).toBe(true);
  });

  it("rejoint le lobby avec un pseudo valide ou via la touche Entrée", () => {
    const input = document.querySelector<HTMLInputElement>("#pseudo-input")!;
    const menu = document.querySelector<HTMLElement>("#home-screen")!;
    const lobby = document.querySelector<HTMLElement>("#lobby-screen")!;
    const nameDisplay = document.querySelector<HTMLElement>("#player-name")!;

    input.value = "Lukas";
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

    expect(menu.classList.contains("hidden")).toBe(true);
    expect(lobby.classList.contains("hidden")).toBe(false);
    expect(nameDisplay.textContent).toBe("Lukas");
    expect(actions.onJoinLobby).toHaveBeenCalledWith("Lukas", false, 1);

    // Passage en mode Mock puis ajout et suppression de bots via le bouton +
    document.querySelector<HTMLButtonElement>("#mode-mock-btn")!.click();
    const addBotBtn = document.querySelector<HTMLButtonElement>("#add-bot-btn")!;
    expect(addBotBtn.classList.contains("hidden")).toBe(false);

    addBotBtn.click();
    expect(controller.getBotCount()).toBe(2);
    expect(actions.onBotCountChange).toHaveBeenCalledWith(2);

    addBotBtn.click();
    expect(controller.getBotCount()).toBe(3);
    expect(addBotBtn.classList.contains("hidden")).toBe(true);

    // Réception de la liste lobby avec 4 joueurs et retrait d'un bot supplémentaire
    eventBus.emit("lobby:updated", {
      lobbyId: "mock_room",
      status: "waiting",
      players: [
        { id: "p1", name: "Lukas", ready: false },
        { id: "p2", name: "Bot Rouge", ready: true },
        { id: "p3", name: "Bot Vert", ready: true },
        { id: "p4", name: "Bot Or", ready: true },
      ],
    });
    const removeBtn = document.querySelector<HTMLButtonElement>(".remove-bot-btn");
    expect(removeBtn).not.toBeNull();
    removeBtn!.click();
    expect(controller.getBotCount()).toBe(2);

    document.querySelector<HTMLButtonElement>("#lobby-back-btn")!.click();
    expect(menu.classList.contains("hidden")).toBe(false);
    expect(lobby.classList.contains("hidden")).toBe(true);
    expect(actions.onReturnToMenu).toHaveBeenCalledTimes(1);
  });

  it("gère le bouton Prêt et la liste dynamique des joueurs du lobby", () => {
    const input = document.querySelector<HTMLInputElement>("#pseudo-input")!;
    input.value = "Lukas";
    document.querySelector<HTMLButtonElement>("#join-btn")!.click();

    const readyBtn = document.querySelector<HTMLButtonElement>("#ready-btn")!;
    const readyStatus = document.querySelector<HTMLElement>("#ready-status")!;

    readyBtn.click();
    expect(readyStatus.textContent).toBe("Prêt !");
    expect(readyBtn.classList.contains("ready-active")).toBe(true);
    expect(actions.onToggleReady).toHaveBeenCalledWith(true);

    readyBtn.click();
    expect(readyStatus.textContent).toBe("Non prêt");
    expect(readyBtn.classList.contains("ready-active")).toBe(false);

    eventBus.emit("lobby:updated", {
      lobbyId: "arena-1",
      status: "waiting",
      players: [
        { id: "p1", name: "Lukas", ready: false },
        { id: "p2", name: "Mathieu", ready: true },
      ],
    });

    const items = document.querySelectorAll("#lobby-players-list li");
    expect(items).toHaveLength(2);
    expect(items[1].textContent).toContain("Mathieu");
  });

  it("lance la partie, met à jour le HUD, affiche Game Over et permet de rejouer ou quitter", async () => {
    const input = document.querySelector<HTMLInputElement>("#pseudo-input")!;
    input.value = "Lukas";
    document.querySelector<HTMLButtonElement>("#join-btn")!.click();

    const playBtn = document.querySelector<HTMLButtonElement>("#play-button")!;
    playBtn.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(actions.onStartGame).toHaveBeenCalledTimes(1);
    const gameScreen = document.querySelector<HTMLElement>("#game-screen")!;
    expect(gameScreen.hidden).toBe(false);

    // Bonus collectés par le joueur local et un tiers
    eventBus.emit("bonus:collected", {
      bonusId: "b1",
      playerId: "p1",
      type: "BOMB_UP",
    });
    eventBus.emit("bonus:collected", {
      bonusId: "b2",
      playerId: "p1",
      type: "FIRE_UP",
    });
    eventBus.emit("bonus:collected", {
      bonusId: "b3",
      playerId: "p1",
      type: "SPEED_UP",
    });
    eventBus.emit("bonus:collected", {
      bonusId: "b4",
      playerId: "p2",
      type: "BOMB_UP",
    });

    expect(document.querySelector("#hud-stat-bombs")?.textContent).toBe("1");
    expect(document.querySelector("#hud-stat-flame")?.textContent).toBe("2");
    expect(document.querySelector("#hud-stat-speed")?.textContent).toBe("1");
    expect(document.querySelectorAll(".bonus-card")).toHaveLength(3);
    expect(document.querySelectorAll(".bonus-card-key")[1].textContent).toBe("2");

    eventBus.emit("bonus:activated", {
      playerId: "p1",
      slot: 1,
      type: "BOMB_UP",
    });
    eventBus.emit("bonus:activated", {
      playerId: "p1",
      slot: 1,
      type: "FIRE_UP",
    });
    eventBus.emit("bonus:activated", {
      playerId: "p1",
      slot: 1,
      type: "SPEED_UP",
    });

    expect(document.querySelector("#hud-stat-bombs")?.textContent).toBe("2");
    expect(document.querySelector("#hud-stat-flame")?.textContent).toBe("3");
    expect(document.querySelector("#hud-stat-speed")?.textContent).toBe("2");
    expect(document.querySelectorAll(".bonus-card")).toHaveLength(0);

    // Statut réseau & élimination
    eventBus.emit("network:status", "connected");
    expect(document.querySelector("#hud-network-status")?.textContent).toBe(
      "Serveur Connecté",
    );
    eventBus.emit("network:status", "error");
    expect(document.querySelector("#hud-network-status")?.textContent).toBe(
      "Erreur WebSocket",
    );
    eventBus.emit("player:eliminated", { playerId: "p2" });
    expect(document.querySelector("#hud-players")?.textContent).toContain("(KO)");

    // Fin de partie : victoire
    eventBus.emit("game:over", { winnerId: "p1", reason: "Victoire totale" });
    const modal = document.querySelector<HTMLElement>("#game-over-modal")!;
    expect(modal.hidden).toBe(false);
    expect(document.querySelector("#game-over-title")?.textContent).toBe(
      "VICTOIRE !",
    );

    // Rejouer
    document.querySelector<HTMLButtonElement>("#replay-btn")!.click();
    await Promise.resolve();
    expect(actions.onReplay).toHaveBeenCalledTimes(1);
    expect(modal.hidden).toBe(true);

    // Fin de partie : défaite puis retour au menu
    eventBus.emit("game:over", { winnerId: "p2" });
    expect(document.querySelector("#game-over-title")?.textContent).toBe(
      "DÉFAITE",
    );
    document.querySelector<HTMLButtonElement>("#back-menu-btn")!.click();
    expect(actions.onReturnToMenu).toHaveBeenCalledTimes(1);
    expect(gameScreen.hidden).toBe(true);
  });

  it("gère un match nul et un échec au démarrage de l'arène", async () => {
    controller.setLocalPlayerId("player1");
    eventBus.emit("game:over", { winnerId: null });
    expect(document.querySelector("#game-over-title")?.textContent).toBe(
      "ÉGALITÉ !",
    );

    actions.onStartGame.mockRejectedValueOnce(new Error("WebGL indisponible"));
    const input = document.querySelector<HTMLInputElement>("#pseudo-input")!;
    input.value = "Lukas";
    document.querySelector<HTMLButtonElement>("#join-btn")!.click();
    document.querySelector<HTMLButtonElement>("#play-button")!.click();
    await Promise.resolve();
    await Promise.resolve();

    const status = document.querySelector<HTMLElement>("#launch-status")!;
    expect(status.dataset.error).toBe("true");
  });

  it("permet de revenir au lobby depuis le HUD ou la modale de fin de partie", async () => {
    const input = document.querySelector<HTMLInputElement>("#pseudo-input")!;
    input.value = "Lukas";
    document.querySelector<HTMLButtonElement>("#join-btn")!.click();
    document.querySelector<HTMLButtonElement>("#play-button")!.click();
    await Promise.resolve();
    await Promise.resolve();

    const lobby = document.querySelector<HTMLElement>("#lobby-screen")!;
    const gameScreen = document.querySelector<HTMLElement>("#game-screen")!;

    document.querySelector<HTMLButtonElement>("#quit-game-btn")!.click();
    expect(actions.onReturnToLobby).toHaveBeenCalledTimes(1);
    expect(gameScreen.hidden).toBe(true);
    expect(lobby.classList.contains("hidden")).toBe(false);

    document.querySelector<HTMLButtonElement>("#play-button")!.click();
    await Promise.resolve();
    await Promise.resolve();
    eventBus.emit("game:over", { winnerId: "p1" });
    document.querySelector<HTMLButtonElement>("#back-lobby-btn")!.click();
    expect(actions.onReturnToLobby).toHaveBeenCalledTimes(2);
    expect(lobby.classList.contains("hidden")).toBe(false);
  });

  it("ouvre l'arène sur réception passive de game:started, gère SKULL, LAST_SURVIVOR et ERROR serveur", async () => {
    const input = document.querySelector<HTMLInputElement>("#pseudo-input")!;
    input.value = "Julie";
    document.querySelector<HTMLButtonElement>("#join-btn")!.click();

    const lobby = document.querySelector<HTMLElement>("#lobby-screen")!;
    const gameScreen = document.querySelector<HTMLElement>("#game-screen")!;

    // Client 2 reçoit GAME_STATE à distance pendant qu'il est au lobby
    eventBus.emit("game:started", {
      lobbyId: "default_room",
      players: [{ playerId: "p2", x: 12, y: 0 }],
      grid: [[0]],
    });
    expect(gameScreen.hidden).toBe(false);
    expect(lobby.classList.contains("hidden")).toBe(true);
    expect(actions.onRemoteGameStarted).toHaveBeenCalledTimes(1);

    // Bonus FIRE_UP puis malus SKULL sur joueur local
    eventBus.emit("bonus:collected", {
      bonusId: "b1",
      playerId: "p1",
      type: "FIRE_UP",
    });
    expect(document.querySelector("#hud-stat-flame")?.textContent).toBe("2");
    eventBus.emit("bonus:activated", {
      playerId: "p1",
      slot: 1,
      type: "FIRE_UP",
    });
    expect(document.querySelector("#hud-stat-flame")?.textContent).toBe("3");
    eventBus.emit("bonus:collected", {
      bonusId: "b2",
      playerId: "p1",
      type: "SKULL",
    });
    expect(document.querySelector("#hud-stat-flame")?.textContent).toBe("3");
    eventBus.emit("bonus:activated", {
      playerId: "p1",
      slot: 1,
      type: "SKULL",
    });
    expect(document.querySelector("#hud-stat-flame")?.textContent).toBe("2");

    // Traduction propre de LAST_SURVIVOR et DRAW
    eventBus.emit("game:over", { winnerId: "p1", reason: "LAST_SURVIVOR" });
    expect(document.querySelector("#game-over-subtitle")?.textContent).toContain(
      "Vainqueur :",
    );
    eventBus.emit("game:over", { winnerId: null, reason: "DRAW" });
    expect(document.querySelector("#game-over-subtitle")?.textContent).toContain(
      "Aucun survivant",
    );

    // Une nouvelle partie reçue depuis la modale ferme la modale proprement
    eventBus.emit("game:started", {
      lobbyId: "default_room",
      players: [{ playerId: "p2", x: 12, y: 0 }],
      grid: [[0]],
    });
    const modal = document.querySelector<HTMLElement>("#game-over-modal")!;
    expect(modal.hidden).toBe(true);

    // Erreur serveur au démarrage ramène au lobby avec le message d'erreur
    eventBus.emit("server:error", {
      code: "PLAYERS_NOT_READY",
      message: "Tous les joueurs doivent être prêts.",
    });
    expect(gameScreen.hidden).toBe(true);
    expect(document.querySelector("#launch-status")?.textContent).toBe(
      "Tous les joueurs doivent être prêts.",
    );
  });
});
