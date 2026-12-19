import { PLAYER_SLOTS, normalizePlayerId } from "../core/ArenaConfig";
import { EventBus } from "../core/EventBus";
import {
  BonusActivatedEvent,
  BonusCollectedEvent,
  BonusType,
  GameOverEvent,
  GameStartedEvent,
  LobbyPlayerInfo,
  LobbyUpdateEvent,
  PlayerEliminatedEvent,
  ServerErrorEvent,
} from "../types/game";

/**
 * Callbacks d'actions utilisateur transmis par l'interface vers le coordinateur applicatif.
 */
export interface UiActions {
  readonly onJoinLobby: (
    playerName: string,
    useMock: boolean,
    botCount: number,
  ) => void;
  readonly onBotCountChange?: (botCount: number) => void;
  readonly onToggleReady: (isReady: boolean) => void;
  readonly onStartGame: () => Promise<void>;
  readonly onRemoteGameStarted?: (event: GameStartedEvent) => Promise<void>;
  readonly onReplay: () => Promise<void>;
  readonly onReturnToLobby?: () => void;
  readonly onReturnToMenu: () => void;
}

interface HudBonusItem {
  readonly bonusId: string;
  readonly type: BonusType;
}

interface HudPlayerState {
  readonly id: string;
  readonly name: string;
  alive: boolean;
}

/**
 * Contrôleur de l'interface DOM (Menu Principal, Lobby, HUD en partie et Modale Fin de Partie).
 * Totalement découplé du réseau et de PixiJS grâce à l'EventBus et aux callbacks UiActions.
 */
export class GameUiController {
  private readonly eventBus: EventBus;
  private readonly actions: UiActions;
  private readonly doc: Document;
  private readonly unsubscribers: Array<() => void>;
  private readonly hudPlayers: Map<string, HudPlayerState>;
  private readonly bonusInventory: HudBonusItem[];

  private homeScreen: HTMLElement | null = null;
  private lobbyScreen: HTMLElement | null = null;
  private gameScreen: HTMLElement | null = null;
  private gameOverModal: HTMLElement | null = null;

  private pseudoInput: HTMLInputElement | null = null;
  private joinBtn: HTMLButtonElement | null = null;
  private errorMsg: HTMLElement | null = null;
  private modeOnlineBtn: HTMLButtonElement | null = null;
  private modeMockBtn: HTMLButtonElement | null = null;
  private modeDescription: HTMLElement | null = null;

  private lobbyBackBtn: HTMLButtonElement | null = null;
  private addBotBtn: HTMLButtonElement | null = null;
  private playerNameDisplay: HTMLElement | null = null;
  private lobbyRoomBadge: HTMLElement | null = null;
  private lobbyPlayersList: HTMLElement | null = null;
  private readyBtn: HTMLButtonElement | null = null;
  private readyStatus: HTMLElement | null = null;
  private playButton: HTMLButtonElement | null = null;
  private launchStatus: HTMLElement | null = null;

  private hudPlayersContainer: HTMLElement | null = null;
  private hudNetworkBadge: HTMLElement | null = null;
  private hudBombsStat: HTMLElement | null = null;
  private hudFlameStat: HTMLElement | null = null;
  private hudSpeedStat: HTMLElement | null = null;
  private bonusInventoryContainer: HTMLElement | null = null;
  private quitGameBtn: HTMLButtonElement | null = null;

  private gameOverTitle: HTMLElement | null = null;
  private gameOverSubtitle: HTMLElement | null = null;
  private replayBtn: HTMLButtonElement | null = null;
  private backLobbyBtn: HTMLButtonElement | null = null;
  private backMenuBtn: HTMLButtonElement | null = null;

  private isMockMode: boolean;
  private botCount: number = 1;
  private isReady: boolean = false;
  private isStarting: boolean = false;
  private networkStatus: "connected" | "disconnected" | "error" =
    "disconnected";
  private localPlayerId: string = "p1";
  private localPlayerName: string = "Joueur 1";
  private bombsCount: number = 1;
  private flameRange: number = 2;
  private speedLevel: number = 1;

  /**
   * Initialise le contrôleur UI sur le document fourni.
   *
   * @param eventBus Bus d'événements du client.
   * @param actions Callbacks vers la couche de session.
   * @param initialMockMode Active par défaut le mode hors-ligne si true.
   * @param doc Document DOM cible (injectable pour les tests).
   */
  constructor(
    eventBus: EventBus,
    actions: UiActions,
    initialMockMode: boolean = false,
    doc: Document = document,
  ) {
    this.eventBus = eventBus;
    this.actions = actions;
    this.isMockMode = initialMockMode;
    this.doc = doc;
    this.unsubscribers = [];
    this.hudPlayers = new Map();
    this.bonusInventory = [];
  }

  /**
   * Met à jour l'identifiant du joueur local affiché dans le HUD.
   */
  public setLocalPlayerId(playerId: string): void {
    this.localPlayerId = normalizePlayerId(playerId);
  }

  /**
   * Retourne si le mode hors-ligne (Mock) est sélectionné.
   */
  public getIsMockMode(): boolean {
    return this.isMockMode;
  }

  /**
   * Retourne le nombre de bots IA sélectionnés (1 à 3).
   */
  public getBotCount(): number {
    return this.botCount;
  }

  public hasBonusAtSlot(slot: number): boolean {
    return Number.isInteger(slot) && slot >= 1 && slot <= this.bonusInventory.length;
  }

  /**
   * Lie les références DOM, les écouteurs d'interactions et les abonnements EventBus.
   */
  public mount(): void {
    this.queryDomElements();
    this.bindDomListeners();
    this.bindEventBus();
    this.applyModeVisualState();
    this.applyBotCountVisualState();
    this.resetStats();
  }

  /**
   * Détache les abonnements EventBus lors de la destruction.
   */
  public destroy(): void {
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
  }

  private queryDomElements(): void {
    this.homeScreen = this.doc.querySelector("#home-screen");
    this.lobbyScreen = this.doc.querySelector("#lobby-screen");
    this.gameScreen = this.doc.querySelector("#game-screen");
    this.gameOverModal = this.doc.querySelector("#game-over-modal");

    this.pseudoInput = this.doc.querySelector("#pseudo-input");
    this.joinBtn = this.doc.querySelector("#join-btn");
    this.errorMsg = this.doc.querySelector("#error-msg");
    this.modeOnlineBtn = this.doc.querySelector("#mode-online-btn");
    this.modeMockBtn = this.doc.querySelector("#mode-mock-btn");
    this.modeDescription = this.doc.querySelector("#mode-description");

    this.lobbyBackBtn = this.doc.querySelector("#lobby-back-btn");
    this.addBotBtn = this.doc.querySelector("#add-bot-btn");
    this.playerNameDisplay = this.doc.querySelector("#player-name");
    this.lobbyRoomBadge = this.doc.querySelector("#lobby-room-badge");
    this.lobbyPlayersList = this.doc.querySelector("#lobby-players-list");
    this.readyBtn = this.doc.querySelector("#ready-btn");
    this.readyStatus = this.doc.querySelector("#ready-status");
    this.playButton = this.doc.querySelector("#play-button");
    this.launchStatus = this.doc.querySelector("#launch-status");

    this.hudPlayersContainer = this.doc.querySelector("#hud-players");
    this.hudNetworkBadge = this.doc.querySelector("#hud-network-status");
    this.hudBombsStat = this.doc.querySelector("#hud-stat-bombs");
    this.hudFlameStat = this.doc.querySelector("#hud-stat-flame");
    this.hudSpeedStat = this.doc.querySelector("#hud-stat-speed");
    this.bonusInventoryContainer = this.doc.querySelector("#bonus-inventory");
    this.quitGameBtn = this.doc.querySelector("#quit-game-btn");

    this.gameOverTitle = this.doc.querySelector("#game-over-title");
    this.gameOverSubtitle = this.doc.querySelector("#game-over-subtitle");
    this.replayBtn = this.doc.querySelector("#replay-btn");
    this.backLobbyBtn = this.doc.querySelector("#back-lobby-btn");
    this.backMenuBtn = this.doc.querySelector("#back-menu-btn");
  }

  private bindDomListeners(): void {
    this.modeOnlineBtn?.addEventListener("click", () => {
      this.isMockMode = false;
      this.applyModeVisualState();
    });

    this.modeMockBtn?.addEventListener("click", () => {
      this.isMockMode = true;
      this.applyModeVisualState();
    });

    this.joinBtn?.addEventListener("click", (event) => {
      event.preventDefault();
      this.handleJoinSubmit();
    });

    this.pseudoInput?.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        this.handleJoinSubmit();
      }
    });

    this.lobbyBackBtn?.addEventListener("click", () => {
      this.returnToHome();
    });

    this.addBotBtn?.addEventListener("click", () => {
      if (this.botCount < 3) {
        this.botCount += 1;
        this.applyBotCountVisualState();
        this.actions.onBotCountChange?.(this.botCount);
      }
    });

    this.readyBtn?.addEventListener("click", () => {
      this.isReady = !this.isReady;
      this.renderReadyState();
      this.actions.onToggleReady(this.isReady);
    });

    this.playButton?.addEventListener("click", () => {
      void this.triggerStartGame();
    });

    this.quitGameBtn?.addEventListener("click", () => {
      this.returnToLobby();
    });

    this.replayBtn?.addEventListener("click", () => {
      void this.triggerReplay();
    });

    this.backLobbyBtn?.addEventListener("click", () => {
      this.returnToLobby();
    });

    this.backMenuBtn?.addEventListener("click", () => {
      this.returnToHome();
    });
  }

  private bindEventBus(): void {
    this.unsubscribers.push(
      this.eventBus.on("lobby:updated", (event) => {
        this.renderLobbyUpdate(event);
      }),
      this.eventBus.on("network:status", (status) => {
        this.networkStatus = status;
        this.renderNetworkStatus(status);
      }),
      this.eventBus.on("bonus:collected", (event) => {
        this.handleBonusCollected(event);
      }),
      this.eventBus.on("bonus:activated", (event) => {
        this.handleBonusActivated(event);
      }),
      this.eventBus.on("player:eliminated", (event) => {
        this.handlePlayerEliminated(event);
      }),
      this.eventBus.on("game:started", (event) => {
        this.handleRemoteGameStarted(event);
      }),
      this.eventBus.on("game:over", (event) => {
        this.renderGameOver(event);
      }),
      this.eventBus.on("server:error", (event) => {
        this.handleServerError(event);
      }),
    );
  }

  private applyModeVisualState(): void {
    this.modeOnlineBtn?.classList.toggle("is-active", !this.isMockMode);
    this.modeMockBtn?.classList.toggle("is-active", this.isMockMode);
    this.applyBotCountVisualState();

    if (this.modeDescription) {
      this.modeDescription.textContent = this.isMockMode
        ? "Mode Hors-Ligne : affronte 1 à 3 Bots IA tactiques avec bombes, bonus et destructions."
        : "Mode Réseau : connexion temps réel au serveur WebSocket Node.js (2 à 4 joueurs).";
    }
  }

  private applyBotCountVisualState(): void {
    const canAddMore = this.isMockMode && this.botCount < 3;
    this.addBotBtn?.classList.toggle("hidden", !canAddMore);
  }

  private handleJoinSubmit(): void {
    const pseudo = this.pseudoInput?.value.trim() ?? "";
    if (pseudo.length < 2) {
      if (this.errorMsg) {
        this.errorMsg.textContent =
          "Le pseudo doit comporter au moins 2 caractères.";
        this.errorMsg.classList.remove("hidden");
      }
      return;
    }

    if (this.errorMsg) {
      this.errorMsg.textContent = "";
      this.errorMsg.classList.add("hidden");
    }

    this.localPlayerName = pseudo;
    if (this.playerNameDisplay) {
      this.playerNameDisplay.textContent = pseudo;
    }

    this.isReady = false;
    this.renderReadyState();
    this.seedInitialLobbyPlayers();
    this.applyModeVisualState();

    this.homeScreen?.classList.add("hidden");
    this.lobbyScreen?.classList.remove("hidden");

    this.actions.onJoinLobby(pseudo, this.isMockMode, this.botCount);
  }

  private seedInitialLobbyPlayers(): void {
    const initial: LobbyPlayerInfo[] = [
      { id: this.localPlayerId, name: this.localPlayerName, ready: false },
    ];
    this.renderLobbyPlayersList(initial);
  }

  private renderReadyState(): void {
    if (this.readyStatus) {
      this.readyStatus.textContent = this.isReady ? "Prêt !" : "Non prêt";
    }
    this.readyBtn?.classList.toggle("ready-active", this.isReady);
  }

  private renderLobbyUpdate(event: LobbyUpdateEvent): void {
    if (this.lobbyRoomBadge) {
      const modeLabel = this.isMockMode ? "Hors-ligne" : "En ligne";
      this.lobbyRoomBadge.textContent = `Salon : ${event.lobbyId} (${modeLabel})`;
    }

    if (event.players.length > 0) {
      this.renderLobbyPlayersList(event.players);
      this.syncHudPlayersFromLobby(event.players);
    }
  }

  private renderLobbyPlayersList(players: readonly LobbyPlayerInfo[]): void {
    if (!this.lobbyPlayersList) {
      return;
    }

    this.lobbyPlayersList.replaceChildren();
    for (let i = 0; i < players.length; i += 1) {
      const p = players[i];
      const slot = PLAYER_SLOTS[i % PLAYER_SLOTS.length];
      const item = this.doc.createElement("li");
      item.className = "lobby-player-item";

      const dot = this.doc.createElement("span");
      dot.className = "player-color-dot";
      dot.style.backgroundColor = slot.colorHex;

      const nameSpan = this.doc.createElement("span");
      nameSpan.className = "lobby-player-name";
      nameSpan.textContent = p.name;

      const badge = this.doc.createElement("span");
      badge.className = p.ready
        ? "lobby-badge lobby-badge-ready"
        : "lobby-badge lobby-badge-waiting";
      badge.textContent = p.ready ? "Prêt" : "En attente";

      item.append(dot, nameSpan, badge);

      if (this.isMockMode && i >= 2) {
        const removeBtn = this.doc.createElement("button");
        removeBtn.type = "button";
        removeBtn.className = "remove-bot-btn";
        removeBtn.title = "Retirer ce bot";
        removeBtn.setAttribute("aria-label", `Retirer ${p.name}`);
        removeBtn.textContent = "×";
        removeBtn.addEventListener("click", () => {
          if (this.botCount > 1) {
            this.botCount -= 1;
            this.applyBotCountVisualState();
            this.actions.onBotCountChange?.(this.botCount);
          }
        });
        item.appendChild(removeBtn);
      }

      this.lobbyPlayersList.appendChild(item);
    }
  }

  private syncHudPlayersFromLobby(players: readonly LobbyPlayerInfo[]): void {
    this.hudPlayers.clear();
    for (const p of players) {
      const id = normalizePlayerId(p.id);
      this.hudPlayers.set(id, { id, name: p.name, alive: true });
    }
    this.renderHudPlayers();
  }

  private renderHudPlayers(): void {
    if (!this.hudPlayersContainer) {
      return;
    }

    if (this.hudPlayers.size === 0) {
      this.hudPlayers.set("p1", {
        id: "p1",
        name: this.localPlayerName,
        alive: true,
      });
      this.hudPlayers.set("p2", {
        id: "p2",
        name: this.isMockMode ? "Bot Rouge" : "Joueur 2",
        alive: true,
      });
    }

    this.hudPlayersContainer.replaceChildren();
    let idx = 0;
    for (const player of this.hudPlayers.values()) {
      const slot = PLAYER_SLOTS[idx % PLAYER_SLOTS.length];
      idx += 1;

      const pill = this.doc.createElement("div");
      pill.className = player.alive
        ? "hud-player-pill"
        : "hud-player-pill is-eliminated";

      const dot = this.doc.createElement("span");
      dot.className = "player-color-dot";
      dot.style.backgroundColor = slot.colorHex;

      const label = this.doc.createElement("span");
      label.textContent = player.alive ? player.name : `${player.name} (KO)`;

      pill.append(dot, label);
      this.hudPlayersContainer.appendChild(pill);
    }
  }

  private renderNetworkStatus(
    status: "connected" | "disconnected" | "error",
  ): void {
    if (!this.hudNetworkBadge) {
      return;
    }

    this.hudNetworkBadge.className = "hud-network-badge";
    if (this.isMockMode) {
      this.hudNetworkBadge.classList.add("is-mock");
      this.hudNetworkBadge.textContent = "Hors-ligne (Mock)";
      return;
    }

    if (status === "connected") {
      this.hudNetworkBadge.classList.add("is-online");
      this.hudNetworkBadge.textContent = "Serveur Connecté";
    } else if (status === "error") {
      this.hudNetworkBadge.classList.add("is-error");
      this.hudNetworkBadge.textContent = "Erreur WebSocket";
    } else {
      this.hudNetworkBadge.classList.add("is-offline");
      this.hudNetworkBadge.textContent = "Déconnecté";
    }
  }

  private handleBonusCollected(event: BonusCollectedEvent): void {
    if (normalizePlayerId(event.playerId) !== this.localPlayerId) {
      return;
    }

    if (this.bonusInventory.some((item) => item.bonusId === event.bonusId)) {
      return;
    }

    const slot = event.slot ?? this.bonusInventory.length + 1;
    this.bonusInventory.splice(slot - 1, 0, {
      bonusId: event.bonusId,
      type: event.type,
    });
    this.renderBonusInventory();
    this.pulseBonusCard(slot);
  }

  private handleBonusActivated(event: BonusActivatedEvent): void {
    if (normalizePlayerId(event.playerId) !== this.localPlayerId) {
      return;
    }

    this.bonusInventory.splice(event.slot - 1, 1);
    this.renderBonusInventory();

    if (event.type === "BOMB_UP") {
      this.bombsCount += 1;
    } else if (event.type === "FIRE_UP") {
      this.flameRange = Math.min(this.flameRange + 1, 5);
    } else if (event.type === "SPEED_UP") {
      this.speedLevel = Math.min(this.speedLevel + 1, 3);
    } else if (event.type === "SKULL") {
      this.flameRange = Math.max(this.flameRange - 1, 1);
    }

    this.renderStats();
  }

  private pulseBonusCard(slot: number): void {
    const card = this.bonusInventoryContainer?.querySelector<HTMLElement>(
      `[data-slot="${slot}"]`,
    );
    if (!card) {
      return;
    }
    card.classList.remove("is-active");
    window.requestAnimationFrame(() => card.classList.add("is-active"));
    window.setTimeout(() => card.classList.remove("is-active"), 700);
  }

  private renderBonusInventory(): void {
    if (!this.bonusInventoryContainer) {
      return;
    }

    this.bonusInventoryContainer.replaceChildren();
    if (this.bonusInventory.length === 0) {
      const empty = this.doc.createElement("p");
      empty.className = "bonus-inventory-empty";
      empty.textContent = "Aucun bonus ramassé";
      this.bonusInventoryContainer.appendChild(empty);
      return;
    }

    const bonusLabels: Record<BonusType, { label: string; icon: string }> = {
      BOMB_UP: { label: "Bombe supplémentaire", icon: "hud-icon-bomb" },
      FIRE_UP: { label: "Portée de flamme", icon: "hud-icon-fire" },
      SPEED_UP: { label: "Vitesse", icon: "hud-icon-speed" },
      SKULL: { label: "Malus crâne", icon: "hud-icon-skull" },
    };

    this.bonusInventory.forEach((bonus, index) => {
      const slot = index + 1;
      const details = bonusLabels[bonus.type];
      const card = this.doc.createElement("div");
      card.className = `bonus-card bonus-card-${bonus.type.toLowerCase()}`;
      card.dataset.slot = String(slot);
      card.setAttribute(
        "aria-label",
        `${details.label}, touche ${slot} pour activer`,
      );

      const key = this.doc.createElement("kbd");
      key.className = "bonus-card-key";
      key.textContent = String(slot);

      const icon = this.doc.createElement("span");
      icon.className = `bonus-card-icon hud-boost-icon ${details.icon}`;
      icon.setAttribute("aria-hidden", "true");

      const copy = this.doc.createElement("span");
      copy.className = "bonus-card-copy";
      copy.textContent = details.label;

      card.append(key, icon, copy);
      this.bonusInventoryContainer?.appendChild(card);
    });
  }

  private handlePlayerEliminated(event: PlayerEliminatedEvent): void {
    const id = normalizePlayerId(event.playerId);
    const entry = this.hudPlayers.get(id);
    if (entry) {
      entry.alive = false;
      this.renderHudPlayers();
    }
  }

  private resetStats(): void {
    this.bombsCount = 1;
    this.flameRange = 2;
    this.speedLevel = 1;
    this.bonusInventory.length = 0;
    this.renderBonusInventory();
    this.renderStats();
  }

  private renderStats(): void {
    if (this.hudBombsStat) {
      this.hudBombsStat.textContent = String(this.bombsCount);
    }
    if (this.hudFlameStat) {
      this.hudFlameStat.textContent = String(this.flameRange);
    }
    if (this.hudSpeedStat) {
      this.hudSpeedStat.textContent = String(this.speedLevel);
    }
  }

  private async triggerStartGame(): Promise<void> {
    if (this.isStarting) {
      return;
    }

    this.isStarting = true;
    this.setPlayButtonLoading(true);
    if (this.launchStatus) {
      delete this.launchStatus.dataset.error;
      this.launchStatus.textContent = "Préparation de l’arène…";
    }

    try {
      this.resetStats();
      for (const player of this.hudPlayers.values()) {
        player.alive = true;
      }

      if (this.gameScreen) {
        this.gameScreen.hidden = false;
      }
      this.lobbyScreen?.classList.add("hidden");
      this.homeScreen?.classList.add("hidden");
      this.hideGameOverModal();
      this.renderHudPlayers();
      this.renderNetworkStatus(
        this.isMockMode ? "connected" : this.networkStatus,
      );

      await this.actions.onStartGame();
    } catch (error) {
      console.error("Impossible de démarrer la partie.", error);
      if (this.launchStatus) {
        this.launchStatus.dataset.error = "true";
        this.launchStatus.textContent =
          "Le jeu n’a pas pu démarrer. Vérifiez le chargement puis réessayez.";
      }
      this.lobbyScreen?.classList.remove("hidden");
      if (this.gameScreen) {
        this.gameScreen.hidden = true;
      }
    } finally {
      this.isStarting = false;
      this.setPlayButtonLoading(false);
    }
  }

  private setPlayButtonLoading(loading: boolean): void {
    if (!this.playButton) {
      return;
    }
    this.playButton.disabled = loading;
    const labelSpan = this.playButton.querySelector("span");
    if (labelSpan) {
      labelSpan.textContent = loading ? "Chargement…" : "Lancer la partie";
    }
  }

  private renderGameOver(event: GameOverEvent): void {
    if (!this.gameOverModal) {
      return;
    }

    const winnerNorm = event.winnerId
      ? normalizePlayerId(event.winnerId)
      : null;

    let titleText = "ÉGALITÉ !";
    if (winnerNorm === this.localPlayerId) {
      titleText = "VICTOIRE !";
    } else if (winnerNorm !== null) {
      titleText = "DÉFAITE";
    }

    if (this.gameOverTitle) {
      this.gameOverTitle.textContent = titleText;
      this.gameOverTitle.dataset.outcome =
        winnerNorm === this.localPlayerId ? "victory" : "defeat";
    }

    if (this.gameOverSubtitle) {
      this.gameOverSubtitle.textContent = this.formatGameOverReason(
        event.reason,
        winnerNorm,
      );
    }

    this.gameOverModal.hidden = false;
  }

  private formatGameOverReason(
    reason: string | undefined,
    winnerNorm: string | null,
  ): string {
    if (reason && reason !== "LAST_SURVIVOR" && reason !== "DRAW") {
      return reason;
    }
    if (winnerNorm) {
      return `Vainqueur : ${this.hudPlayers.get(winnerNorm)?.name ?? winnerNorm}`;
    }
    return "Aucun survivant dans l'arène.";
  }

  private handleRemoteGameStarted(event: GameStartedEvent): void {
    const needsArenaMount = this.gameScreen?.hidden ?? false;
    const modalWasVisible =
      this.gameOverModal !== null && !this.gameOverModal.hidden;
    if (!needsArenaMount && !modalWasVisible) {
      return;
    }

    this.resetStats();
    for (const player of this.hudPlayers.values()) {
      player.alive = true;
    }
    if (this.gameScreen) {
      this.gameScreen.hidden = false;
    }
    this.lobbyScreen?.classList.add("hidden");
    this.homeScreen?.classList.add("hidden");
    this.hideGameOverModal();
    this.renderHudPlayers();
    this.renderNetworkStatus(
      this.isMockMode ? "connected" : this.networkStatus,
    );
    if (this.launchStatus) {
      delete this.launchStatus.dataset.error;
      this.launchStatus.textContent = "";
    }

    if (needsArenaMount) {
      void this.actions.onRemoteGameStarted?.(event);
    }
  }

  private handleServerError(event: ServerErrorEvent): void {
    const isLobbyStartError =
      event.code === "NOT_ENOUGH_PLAYERS" ||
      event.code === "PLAYERS_NOT_READY";
    if (!isLobbyStartError) {
      return;
    }

    if (this.gameScreen && !this.gameScreen.hidden) {
      this.returnToLobby();
    }
    if (this.launchStatus) {
      this.launchStatus.dataset.error = "true";
      this.launchStatus.textContent = event.message;
    }
  }

  private hideGameOverModal(): void {
    if (!this.gameOverModal) {
      return;
    }
    this.gameOverModal.hidden = true;
  }

  private async triggerReplay(): Promise<void> {
    this.hideGameOverModal();
    this.resetStats();
    for (const player of this.hudPlayers.values()) {
      player.alive = true;
    }
    this.renderHudPlayers();
    await this.actions.onReplay();
  }

  private returnToLobby(): void {
    this.actions.onReturnToLobby?.();
    this.hideGameOverModal();
    if (this.gameScreen) {
      this.gameScreen.hidden = true;
    }
    this.homeScreen?.classList.add("hidden");
    this.lobbyScreen?.classList.remove("hidden");
    if (this.launchStatus) {
      this.launchStatus.textContent = "";
    }
  }

  private returnToHome(): void {
    this.actions.onReturnToMenu();
    this.hideGameOverModal();
    if (this.gameScreen) {
      this.gameScreen.hidden = true;
    }
    this.lobbyScreen?.classList.add("hidden");
    this.homeScreen?.classList.remove("hidden");
    if (this.errorMsg) {
      this.errorMsg.textContent = "";
      this.errorMsg.classList.add("hidden");
    }
    if (this.launchStatus) {
      this.launchStatus.textContent = "";
    }
  }
}
