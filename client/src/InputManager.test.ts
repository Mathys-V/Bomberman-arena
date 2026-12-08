/**
 * @jest-environment jsdom
 */

import { InputManager } from "./InputManager";

describe("InputManager", () => {
  let mockCallback: jest.Mock;

  beforeEach(() => {
    mockCallback = jest.fn();
    new InputManager(mockCallback);
  });

  it("devrait envoyer un PLAYER_MOVE UP lors de l'appui sur ArrowUp ou KeyW", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowUp" }));
    expect(mockCallback).toHaveBeenCalledWith({
      type: "PLAYER_MOVE",
      payload: { direction: "UP" },
    });

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyW" }));
    expect(mockCallback).toHaveBeenCalledWith({
      type: "PLAYER_MOVE",
      payload: { direction: "UP" },
    });
  });

  it("devrait envoyer un PLAYER_MOVE DOWN lors de l'appui sur ArrowDown ou KeyS", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowDown" }));
    expect(mockCallback).toHaveBeenCalledWith({
      type: "PLAYER_MOVE",
      payload: { direction: "DOWN" },
    });

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyS" }));
    expect(mockCallback).toHaveBeenCalledWith({
      type: "PLAYER_MOVE",
      payload: { direction: "DOWN" },
    });
  });

  it("devrait envoyer un PLAYER_MOVE LEFT lors de l'appui sur ArrowLeft ou KeyA", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowLeft" }));
    expect(mockCallback).toHaveBeenCalledWith({
      type: "PLAYER_MOVE",
      payload: { direction: "LEFT" },
    });

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyA" }));
    expect(mockCallback).toHaveBeenCalledWith({
      type: "PLAYER_MOVE",
      payload: { direction: "LEFT" },
    });
  });

  it("devrait envoyer un PLAYER_MOVE RIGHT lors de l'appui sur ArrowRight ou KeyD", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowRight" }));
    expect(mockCallback).toHaveBeenCalledWith({
      type: "PLAYER_MOVE",
      payload: { direction: "RIGHT" },
    });

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD" }));
    expect(mockCallback).toHaveBeenCalledWith({
      type: "PLAYER_MOVE",
      payload: { direction: "RIGHT" },
    });
  });

  it("devrait envoyer un PLACE_BOMB lors de l'appui sur Espace", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
    expect(mockCallback).toHaveBeenCalledWith({
      type: "PLACE_BOMB",
      payload: {},
    });
  });

  it("utilise le bonus du slot correspondant à la touche chiffre", () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Numpad3" }));
    window.dispatchEvent(
      new KeyboardEvent("keydown", { code: "Digit2", repeat: true }),
    );

    expect(mockCallback).toHaveBeenNthCalledWith(1, {
      type: "USE_BONUS",
      payload: { slot: 1 },
    });
    expect(mockCallback).toHaveBeenNthCalledWith(2, {
      type: "USE_BONUS",
      payload: { slot: 3 },
    });
    expect(mockCallback).toHaveBeenCalledTimes(2);
  });

  it("n'envoie pas de demande pour une touche sans bonus", () => {
    const guardedCallback = jest.fn();
    const manager = new InputManager(guardedCallback, {
      canUseBonus: (slot) => slot === 2,
    });

    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit1" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Digit2" }));

    expect(guardedCallback).toHaveBeenCalledTimes(1);
    expect(guardedCallback).toHaveBeenCalledWith({
      type: "USE_BONUS",
      payload: { slot: 2 },
    });
    manager.destroy();
  });

  it("ne devrait rien émettre pour une touche non assignée", () => {
    mockCallback.mockClear();
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyQ" }));
    expect(mockCallback).not.toHaveBeenCalled();
  });

  it("supporte setEnabled, destroy, la temporisation et ignore les champs de saisie", () => {
    const throttledCb = jest.fn();
    const manager = new InputManager(throttledCb, { moveCooldownMs: 500 });

    const inputEl = document.createElement("input");
    document.body.appendChild(inputEl);
    inputEl.dispatchEvent(
      new KeyboardEvent("keydown", { code: "Space", bubbles: true }),
    );
    expect(throttledCb).not.toHaveBeenCalled();
    inputEl.remove();

    manager.setEnabled(false);
    expect(manager.isEnabled()).toBe(false);
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowUp" }));
    expect(throttledCb).not.toHaveBeenCalled();

    manager.setEnabled(true);
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowUp" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowUp" }));
    expect(throttledCb).toHaveBeenCalledTimes(1);

    manager.destroy();
    throttledCb.mockClear();
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
    expect(throttledCb).not.toHaveBeenCalled();
  });

  it("gère le maintien continu d'une touche (continuousHold), l'arrêt sur keyup et l'accélération", () => {
    jest.useFakeTimers();
    const holdCb = jest.fn();
    const manager = new InputManager(holdCb, {
      stepIntervalMs: 140,
      continuousHold: true,
    });

    // Appui initial : émission immédiate
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowRight" }));
    expect(holdCb).toHaveBeenCalledTimes(1);

    // Les répétitions OS sont ignorées
    window.dispatchEvent(
      new KeyboardEvent("keydown", { code: "ArrowRight", repeat: true }),
    );
    expect(holdCb).toHaveBeenCalledTimes(1);

    // Le maintien continu émet régulièrement toutes les 140ms
    jest.advanceTimersByTime(280);
    expect(holdCb).toHaveBeenCalledTimes(3);

    // Accélération (bonus Vitesse)
    manager.setStepInterval(90);
    jest.advanceTimersByTime(90);
    expect(holdCb).toHaveBeenCalledTimes(4);

    // Relâchement stoppe immédiatement le déplacement continu
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowRight" }));
    jest.advanceTimersByTime(300);
    expect(holdCb).toHaveBeenCalledTimes(4);

    // Blur vide aussi les touches maintenues
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowDown" }));
    window.dispatchEvent(new Event("blur"));
    jest.advanceTimersByTime(300);
    expect(holdCb).toHaveBeenCalledTimes(5);

    // Passage en onglet caché (visibilitychange) stoppe également le maintien
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowLeft" }));
    document.dispatchEvent(new Event("visibilitychange"));
    jest.advanceTimersByTime(300);
    expect(holdCb).toHaveBeenCalledTimes(6);
    Object.defineProperty(document, "hidden", { value: false, configurable: true });

    manager.destroy();
    jest.useRealTimers();
  });
});
