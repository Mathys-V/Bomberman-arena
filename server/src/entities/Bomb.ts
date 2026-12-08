import { Grid } from '../engine/Grid';

/**
 * Résultat d'une case impactée lors de l'explosion d'une bombe.
 */
export interface ExplosionTileResult {
    x: number;
    y: number;
    destroyedCrate: boolean;
}

/**
 * Entité représentant une bombe posée sur l'arène, son minuteur et sa propagation en croix.
 */
export class Bomb {
    public x: number;
    public y: number;
    public ownerId: string;
    public radius: number;
    public isExploded: boolean;

    /**
     * Crée une nouvelle bombe aux coordonnées données.
     *
     * @param x Coordonnée X sur la grille.
     * @param y Coordonnée Y sur la grille.
     * @param ownerId Identifiant du joueur ayant posé la bombe.
     * @param radius Portée de l'explosion en nombre de cases (défaut : 2).
     */
    constructor(x: number, y: number, ownerId: string, radius: number = 2) {
        this.x = x;
        this.y = y;
        this.ownerId = ownerId;
        this.radius = radius;
        this.isExploded = false;
    }

    /**
     * Déclenche le compte à rebours asynchrone avant l'explosion de la bombe.
     *
     * @param delayInMs Délai d'attente en millisecondes.
     * @param onExplode Callback exécuté au moment de l'explosion.
     */
    public startTimer(delayInMs: number, onExplode: () => void): void {
        setTimeout(() => {
            this.isExploded = true;
            onExplode();
        }, delayInMs);
    }

    /**
     * Calcule les coordonnées (x, y) touchées par l'explosion en croix,
     * en s'arrêtant avant les murs incassables (`1`) et après la première caisse (`2`).
     *
     * @param grid Grille de jeu courante.
     * @returns Liste des coordonnées impactées (incluant toujours le centre).
     */
    public getExplosionTiles(grid: Grid): { x: number, y: number }[] {
        const tiles: { x: number, y: number }[] = [];
        const layout = grid.getLayout();
        const { width, height } = grid;

        // On inclut toujours le centre
        tiles.push({ x: this.x, y: this.y });

        // Les 4 directions : Droite, Gauche, Bas, Haut
        const directions = [
            { dx: 1, dy: 0 },
            { dx: -1, dy: 0 },
            { dx: 0, dy: 1 },
            { dx: 0, dy: -1 }
        ];

        for (const dir of directions) {
            for (let i = 1; i <= this.radius; i++) {
                const checkX = this.x + (dir.dx * i);
                const checkY = this.y + (dir.dy * i);

                // 1. Vérification des limites de la carte
                if (checkX < 0 || checkX >= width || checkY < 0 || checkY >= height) {
                    break; // On arrête cette direction si on sort de la map
                }

                const tileType = layout[checkY][checkX];

                // 2. Gestion des collisions
                if (tileType === 1) {
                    // Mur incassable : l'explosion s'arrête avant cette case
                    break;
                } else if (tileType === 2) {
                    // Caisse : on l'ajoute pour la détruire, mais on arrête la propagation
                    tiles.push({ x: checkX, y: checkY });
                    break;
                } else {
                    // Case vide (0) : on l'ajoute et l'explosion continue
                    tiles.push({ x: checkX, y: checkY });
                }
            }
        }

        return tiles;
    }

    /**
     * Déclenche l'explosion de la bombe sur la grille et détruit les caisses touchées.
     *
     * @param grid Grille de jeu courante.
     * @returns Liste des cases impactées avec indication de destruction de caisse.
     */
    public explode(grid: Grid): ExplosionTileResult[] {
        const tiles = this.getExplosionTiles(grid);
        
        return tiles.map((tile) => ({
            x: tile.x,
            y: tile.y,
            destroyedCrate: grid.destroyCrate(tile.x, tile.y)
        }));
    }
}