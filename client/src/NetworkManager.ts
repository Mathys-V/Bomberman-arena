import { INetworkManager } from "./network/INetworkManager";

/**
 * États possibles de la connexion WebSocket.
 */
export type NetworkConnectionStatus = "connected" | "disconnected" | "error";

/**
 * Gestionnaire de communication WebSocket réel avec le serveur Node.js.
 * Implémente INetworkManager pour permettre l'interchangeabilité avec le Mock.
 */
export class NetworkManager implements INetworkManager {
  private socket: WebSocket | null = null;
  private readonly serverUrl: string;
  private readonly onStatusChange?: (status: NetworkConnectionStatus) => void;
  private readonly pendingMessages: string[] = [];
  private messageCallback: ((data: unknown) => void) | null = null;

  /**
   * Initialise le gestionnaire avec l'URL du serveur WebSocket.
   *
   * @param serverUrl URL de connexion WebSocket (défaut : ws://localhost:8080).
   * @param onStatusChange Callback optionnel notifié des changements d'état réseau.
   */
  constructor(
    serverUrl: string = "ws://localhost:8080",
    onStatusChange?: (status: NetworkConnectionStatus) => void,
  ) {
    this.serverUrl = serverUrl;
    this.onStatusChange = onStatusChange;
  }

  /**
   * Établit la connexion WebSocket avec le serveur.
   */
  public connect(): void {
    console.log(`Tentative de connexion au serveur : ${this.serverUrl}...`);
    this.socket = new WebSocket(this.serverUrl);

    this.socket.onopen = () => {
      console.log("Connexion WebSocket établie avec succès !");
      this.onStatusChange?.("connected");
      while (
        this.pendingMessages.length > 0 &&
        this.socket?.readyState === WebSocket.OPEN
      ) {
        const queued = this.pendingMessages.shift();
        if (queued) {
          this.socket.send(queued);
          console.log("Message envoyé au serveur :", queued);
        }
      }
    };

    this.socket.onclose = () => {
      console.log("Déconnecté du serveur WebSocket.");
      this.onStatusChange?.("disconnected");
    };

    this.socket.onerror = (error: Event) => {
      console.error("Erreur de connexion WebSocket :", error);
      this.onStatusChange?.("error");
    };

    if (this.messageCallback) {
      this.attachOnMessage(this.messageCallback);
    }
  }

  /**
   * Sérialise et transmet un objet message au serveur si le socket est ouvert.
   *
   * @param message Objet à envoyer en JSON.
   */
  public sendMessage(message: object): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      const jsonString = JSON.stringify(message);
      this.socket.send(jsonString);
      console.log("Message envoyé au serveur :", jsonString);
    } else if (this.socket?.readyState === WebSocket.CONNECTING) {
      this.pendingMessages.push(JSON.stringify(message));
    } else {
      console.warn("Message ignoré : le WebSocket n'est pas connecté.");
    }
  }

  /**
   * Enregistre la fonction de rappel appelée lors de la réception d'un message.
   *
   * @param callback Fonction recevant les données JSON analysées.
   */
  public listen(callback: (data: unknown) => void): void {
    this.messageCallback = callback;
    if (!this.socket) {
      console.warn("Impossible d'écouter : le WebSocket n'est pas connecté.");
      return;
    }

    this.attachOnMessage(callback);
  }

  /**
   * Branche le gestionnaire d'événements `onmessage` sur la socket courante.
   *
   * @param callback Fonction recevant les données JSON analysées.
   */
  private attachOnMessage(callback: (data: unknown) => void): void {
    if (!this.socket) {
      return;
    }

    this.socket.onmessage = (event: MessageEvent) => {
      try {
        const data = JSON.parse(event.data) as unknown;
        console.log("Message reçu du serveur :", data);
        callback(data);
      } catch (error) {
        console.error("Erreur lors de la lecture du message serveur :", error);
      }
    };
  }

  /**
   * Ferme la connexion WebSocket si elle est active.
   */
  public disconnect(): void {
    this.messageCallback = null;
    this.pendingMessages.length = 0;
    if (this.socket) {
      this.socket.onopen = null;
      this.socket.onclose = null;
      this.socket.onerror = null;
      this.socket.onmessage = null;
      if (
        this.socket.readyState === WebSocket.OPEN ||
        this.socket.readyState === WebSocket.CONNECTING
      ) {
        this.socket.close();
      }
      this.socket = null;
    }
  }
}
