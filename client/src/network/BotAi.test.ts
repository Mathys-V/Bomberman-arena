import {
  BotWorldState,
  computeDangerSet,
  decideBotAction,
} from "./BotAi";

describe("BotAi", () => {
  it("calcule la croix de danger en s'arrêtant aux murs (#) et caisses (B)", () => {
    const map = [
      ".....".split(""),
      ".#.#.".split(""),
      "..B..".split(""),
      ".....".split(""),
      ".....".split(""),
    ];
    const danger = computeDangerSet(map, [{ x: 2, y: 0, radius: 3 }]);

    expect(danger.has("2,0")).toBe(true);
    expect(danger.has("0,0")).toBe(true);
    expect(danger.has("4,0")).toBe(true);
    expect(danger.has("2,1")).toBe(true);
    expect(danger.has("2,2")).toBe(true); // touche la caisse B
    expect(danger.has("2,3")).toBe(false); // bloqué après la caisse B
  });

  it("fuit prioritairement vers la case sûre la plus proche lorsqu'il est menacé", () => {
    const map = [
      ".....".split(""),
      ".#.#.".split(""),
      ".....".split(""),
    ];
    const world: BotWorldState = {
      map,
      bombs: [{ x: 2, y: 0, radius: 2 }],
      bonuses: [],
      enemies: [{ x: 4, y: 2 }],
    };

    const decision = decideBotAction({ x: 2, y: 0 }, 2, false, null, world);
    expect(decision.placeBomb).toBe(false);
    // Depuis (2,0) bloqué en bas par caisse? Non (2,1) est '.', mais (2,1) est dans la flamme -> fuite vers (1,0) ou (3,0)? Tous dans rayon 2!
    // (0,0) est sûr uniquement si distance > 2 -> BFS trouve (2,1) -> (2,2)? NON, (2,1) est '.'! (2,1) puis (2,2) est à distance 2 -> (2,2) aussi en danger, mais (2,2) permet (1,2) qui est sûr!
    // Au premier pas, LEFT mène à (1,0) -> (0,0) danger -> (0,1) SÛR! DOWN mène à (2,1) -> (2,2) -> (1,2) SÛR!
    expect(decision.move).not.toBeNull();
  });

  it("ne pose pas de bombe s'il est coincé dans un cul-de-sac sans fuite", () => {
    const map = [
      "#####".split(""),
      "#.B.#".split(""),
      "#####".split(""),
    ];
    const world: BotWorldState = {
      map,
      bombs: [],
      bonuses: [],
      enemies: [],
    };

    // En (1,1), caisse B à (2,1) juste à droite, mais bloqué par # haut/bas/gauche
    const decision = decideBotAction({ x: 1, y: 1 }, 2, true, null, world);
    expect(decision.placeBomb).toBe(false);
  });

  it("pose une bombe contre une caisse lorsqu'une sortie sûre est garantie", () => {
    const map = [
      "..B..".split(""),
      ".#.#.".split(""),
      ".....".split(""),
    ];
    const world: BotWorldState = {
      map,
      bombs: [],
      bonuses: [],
      enemies: [],
    };

    // En (1,0), caisse B à (2,0) et sortie sûre vers (0,0)->(0,1)
    const decision = decideBotAction({ x: 1, y: 0 }, 1, true, null, world);
    expect(decision.placeBomb).toBe(true);
  });

  it("ramasse les bonus proches en priorité et évite le danger adjacent", () => {
    const map = [
      ".....".split(""),
      ".#.#.".split(""),
      ".....".split(""),
    ];
    const world: BotWorldState = {
      map,
      bombs: [{ x: 0, y: 2, radius: 1 }], // (0,2), (1,2), (0,1) dangereux
      bonuses: [{ x: 3, y: 0 }],
      enemies: [],
    };

    const decision = decideBotAction({ x: 1, y: 0 }, 2, false, null, world);
    expect(decision.move).toBe("RIGHT");
    expect(decision.placeBomb).toBe(false);
  });

  it("attend sur place si toutes les cases voisines sont dans une zone d'explosion", () => {
    const waitWorld: BotWorldState = {
      map: ["#.#".split(""), "#.#".split(""), "#.#".split("")],
      bombs: [{ x: 1, y: 2, radius: 1 }],
      bonuses: [],
      enemies: [],
    };
    const decision = decideBotAction({ x: 1, y: 0 }, 1, false, null, waitWorld);
    expect(decision.move).toBeNull();
    expect(decision.placeBomb).toBe(false);
  });
});
