import { EventBus, GameEvents } from "../core/EventBus";
import {
  parseBombExploded,
  parseBombPlaced,
  parseBonusCollected,
  parseBonusActivated,
  parseBonusSpawned,
  parseGameOver,
  parseGameStarted,
  parseGridUpdated,
  parseLobbyUpdated,
  parsePlayerEliminated,
  parsePositionUpdated,
  parseServerError,
} from "../types/game";

/**
 * Association entre un analyseur de message et le nom d'événement cible sur l'EventBus.
 */
interface DispatchRule<E extends keyof GameEvents> {
  readonly event: E;
  readonly parse: (raw: unknown) => GameEvents[E] | null;
}

const DISPATCH_RULES: readonly DispatchRule<keyof GameEvents>[] = [
  { event: "player:moved", parse: parsePositionUpdated },
  { event: "player:eliminated", parse: parsePlayerEliminated },
  { event: "bomb:placed", parse: parseBombPlaced },
  { event: "bomb:exploded", parse: parseBombExploded },
  { event: "bonus:spawned", parse: parseBonusSpawned },
  { event: "bonus:collected", parse: parseBonusCollected },
  { event: "bonus:activated", parse: parseBonusActivated },
  { event: "game:started", parse: parseGameStarted },
  { event: "grid:updated", parse: parseGridUpdated },
  { event: "lobby:updated", parse: parseLobbyUpdated },
  { event: "game:over", parse: parseGameOver },
  { event: "server:error", parse: parseServerError },
] as readonly DispatchRule<keyof GameEvents>[];

/**
 * Répartiteur de messages réseau côté client (Pattern Dispatcher / SOLID SRP).
 * Analyse les trames JSON brutes (`unknown`) reçues du WebSocket ou du Mock
 * et publie les événements typés correspondants sur l'EventBus.
 */
export class MessageDispatcher {
  private readonly eventBus: EventBus;

  /**
   * Initialise le répartiteur avec le bus d'événements cible.
   *
   * @param eventBus Instance du bus d'événements du client.
   */
  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;
  }

  /**
   * Analyse une donnée brute reçue du réseau et émet l'événement associé sur l'EventBus.
   *
   * @param rawData Donnée brute issue de `JSON.parse` ou du mock.
   * @returns true si le message a été reconnu et distribué, false sinon.
   */
  public dispatch(rawData: unknown): boolean {
    for (const rule of DISPATCH_RULES) {
      const parsed = rule.parse(rawData);
      if (parsed !== null) {
        this.emitRule(rule.event, parsed);
        return true;
      }
    }

    return false;
  }

  /**
   * Émet de façon typée un événement validé sur le bus.
   */
  private emitRule<E extends keyof GameEvents>(
    event: E,
    payload: GameEvents[E],
  ): void {
    this.eventBus.emit(event, payload);
  }
}
