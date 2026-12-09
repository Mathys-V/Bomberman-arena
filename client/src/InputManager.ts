import { ActionType, Direction } from "./types/game";

/**
 * Message généré par l'InputManager lors d'une action utilisateur.
 */
export interface GameMessage {
  type: ActionType;
  payload: { direction?: Direction; slot?: number };
}

/**
 * Options de configuration pour la capture clavier.
 */
export interface InputManagerOptions {
  readonly moveCooldownMs?: number;
  readonly stepIntervalMs?: number;
  readonly continuousHold?: boolean;
  readonly startEnabled?: boolean;
  readonly canUseBonus?: (slot: number) => boolean;
}

const MOVE_CODE_SET = new Set([
  "ArrowUp",
  "KeyW",
  "ArrowDown",
  "KeyS",
  "ArrowLeft",
  "KeyA",
  "ArrowRight",
  "KeyD",
]);

/**
 * Gestionnaire des entrées utilisateur (clavier).
 * Gère les appuis simples, les virages rapides et le maintien continu fluide d'une touche
 * sans subir le délai de répétition du système d'exploitation.
 */
export class InputManager {
  private readonly onMessageGenerated: (message: GameMessage) => void;
  private readonly keydownHandler: (event: KeyboardEvent) => void;
  private readonly keyupHandler: (event: KeyboardEvent) => void;
  private readonly blurHandler: () => void;
  private readonly visibilityHandler: () => void;
  private readonly continuousHold: boolean;
  private readonly canUseBonus?: (slot: number) => boolean;
  private readonly heldMoveCodes: string[];
  private stepIntervalMs: number;
  private enabled: boolean;
  private lastMoveTimestamp: number;
  private lastEmittedDirection: Direction | null;
  private holdTimer: ReturnType<typeof setInterval> | null;

  /**
   * Initialise l'InputManager avec la fonction de rappel appelée à chaque action.
   *
   * @param onMessageGenerated Callback recevant le message généré.
   * @param options Options de réactivité, maintien continu et d'activation initiale.
   */
  constructor(
    onMessageGenerated: (message: GameMessage) => void,
    options: InputManagerOptions = {},
  ) {
    this.onMessageGenerated = onMessageGenerated;
    this.stepIntervalMs = options.stepIntervalMs ?? options.moveCooldownMs ?? 0;
    this.continuousHold = options.continuousHold ?? false;
    this.canUseBonus = options.canUseBonus;
    this.enabled = options.startEnabled ?? true;
    this.heldMoveCodes = [];
    this.lastMoveTimestamp = 0;
    this.lastEmittedDirection = null;
    this.holdTimer = null;

    this.keydownHandler = (event: KeyboardEvent) => {
      this.handleKeyDown(event);
    };
    this.keyupHandler = (event: KeyboardEvent) => {
      this.handleKeyUp(event);
    };
    this.blurHandler = () => {
      this.clearHeldKeys();
    };
    this.visibilityHandler = () => {
      if (typeof document !== "undefined" && document.hidden) {
        this.clearHeldKeys();
      }
    };
    this.initListeners();
  }

  /**
   * Met à jour dynamiquement l'intervalle entre deux pas (ex: après un bonus Vitesse).
   *
   * @param intervalMs Nouvel intervalle en millisecondes.
   */
  public setStepInterval(intervalMs: number): void {
    this.stepIntervalMs = Math.max(60, intervalMs);
    if (this.continuousHold && this.heldMoveCodes.length > 0) {
      this.restartHoldTimer();
    }
  }

  /**
   * Active ou met en pause l'interception des touches de jeu.
   *
   * @param enabled true pour écouter les contrôles, false pour les suspendre.
   */
  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.clearHeldKeys();
    }
  }

  /**
   * Indique si l'InputManager est actuellement actif.
   *
   * @returns État d'activation courant.
   */
  public isEnabled(): boolean {
    return this.enabled;
  }

  /**
   * Détache proprement tous les écouteurs clavier globaux pour éviter toute fuite.
   */
  public destroy(): void {
    this.clearHeldKeys();
    window.removeEventListener("keydown", this.keydownHandler);
    window.removeEventListener("keyup", this.keyupHandler);
    window.removeEventListener("blur", this.blurHandler);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.visibilityHandler);
    }
  }

  private initListeners(): void {
    window.addEventListener("keydown", this.keydownHandler);
    window.addEventListener("keyup", this.keyupHandler);
    window.addEventListener("blur", this.blurHandler);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.visibilityHandler);
    }
  }

  private clearHeldKeys(): void {
    this.heldMoveCodes.length = 0;
    if (this.holdTimer) {
      clearInterval(this.holdTimer);
      this.holdTimer = null;
    }
  }

  private restartHoldTimer(): void {
    if (this.holdTimer) {
      clearInterval(this.holdTimer);
      this.holdTimer = null;
    }
    if (!this.continuousHold || this.stepIntervalMs <= 0) {
      return;
    }
    this.holdTimer = setInterval(() => {
      this.emitTopHeldDirection();
    }, this.stepIntervalMs);
  }

  private emitTopHeldDirection(): void {
    if (!this.enabled || this.heldMoveCodes.length === 0) {
      return;
    }
    const topCode = this.heldMoveCodes[this.heldMoveCodes.length - 1];
    const message = this.mapCodeToMessage(topCode);
    if (message?.payload.direction) {
      this.lastMoveTimestamp = Date.now();
      this.lastEmittedDirection = message.payload.direction;
      this.onMessageGenerated(message);
    }
  }

  private isTypingInFormField(target: EventTarget | null): boolean {
    if (!target || typeof HTMLElement === "undefined") {
      return false;
    }
    if (!(target instanceof HTMLElement)) {
      return false;
    }
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }

  private mapCodeToMessage(code: string): GameMessage | null {
    const digitMatch = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (digitMatch) {
      return {
        type: "USE_BONUS",
        payload: { slot: Number(digitMatch[1]) },
      };
    }

    switch (code) {
      case "ArrowUp":
      case "KeyW":
        return { type: "PLAYER_MOVE", payload: { direction: "UP" } };
      case "ArrowDown":
      case "KeyS":
        return { type: "PLAYER_MOVE", payload: { direction: "DOWN" } };
      case "ArrowLeft":
      case "KeyA":
        return { type: "PLAYER_MOVE", payload: { direction: "LEFT" } };
      case "ArrowRight":
      case "KeyD":
        return { type: "PLAYER_MOVE", payload: { direction: "RIGHT" } };
      case "Space":
        return { type: "PLACE_BOMB", payload: {} };
      default:
        return null;
    }
  }

  private handleKeyUp(event: KeyboardEvent): void {
    if (!MOVE_CODE_SET.has(event.code)) {
      return;
    }
    const idx = this.heldMoveCodes.indexOf(event.code);
    if (idx !== -1) {
      this.heldMoveCodes.splice(idx, 1);
    }
    if (this.heldMoveCodes.length === 0 && this.holdTimer) {
      clearInterval(this.holdTimer);
      this.holdTimer = null;
    }
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.enabled || this.isTypingInFormField(event.target)) {
      return;
    }

    const message = this.mapCodeToMessage(event.code);
    if (!message) {
      return;
    }

    if (
      ["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
        event.code,
      ) ||
      /^Numpad[1-9]$/.test(event.code) ||
      /^Digit[1-9]$/.test(event.code)
    ) {
      event.preventDefault();
    }

    if (message.type === "PLACE_BOMB") {
      if (!event.repeat) {
        this.onMessageGenerated(message);
      }
      return;
    }

    if (message.type === "USE_BONUS") {
      const slot = message.payload.slot;
      if (
        !event.repeat &&
        slot !== undefined &&
        (!this.canUseBonus || this.canUseBonus(slot))
      ) {
        this.onMessageGenerated(message);
      }
      return;
    }

    if (this.continuousHold) {
      this.handleContinuousMoveKeyDown(event, message);
      return;
    }

    if (this.stepIntervalMs > 0) {
      const now = Date.now();
      if (now - this.lastMoveTimestamp < this.stepIntervalMs) {
        return;
      }
      this.lastMoveTimestamp = now;
    }

    this.onMessageGenerated(message);
  }

  private handleContinuousMoveKeyDown(
    event: KeyboardEvent,
    message: GameMessage,
  ): void {
    // En mode maintien continu, on ignore les répétitions irrégulières du navigateur
    if (event.repeat) {
      return;
    }

    const existingIdx = this.heldMoveCodes.indexOf(event.code);
    if (existingIdx !== -1) {
      this.heldMoveCodes.splice(existingIdx, 1);
    }
    this.heldMoveCodes.push(event.code);

    const dir = message.payload.direction ?? null;
    const now = Date.now();
    const elapsed = now - this.lastMoveTimestamp;
    const isTurn =
      dir !== null &&
      this.lastEmittedDirection !== null &&
      dir !== this.lastEmittedDirection;

    const minDelay = isTurn
      ? Math.floor(this.stepIntervalMs * 0.45)
      : this.stepIntervalMs;

    if (elapsed >= minDelay || this.lastMoveTimestamp === 0) {
      this.lastMoveTimestamp = now;
      this.lastEmittedDirection = dir;
      this.onMessageGenerated(message);
    }

    this.restartHoldTimer();
  }
}
