// tslint:disable
/* eslint-disable */
function getRequestedPlayersCount(): number {
  const requested = Number(
    new URLSearchParams(window.location.search).get('players') ?? '1',
  );
  return Number.isInteger(requested) && requested > 0 ? requested : 1;
}

export class FakePlaygroundSDK {
  private isInitialized = false;
  private onGameEvent: ((event: any) => void) | null = null;
  private onPlayerPresence: ((presence: any) => void) | null = null;
  private onLobbyStatus: ((status: any) => void) | null = null;
  private lobbyId = 'fake-lobby-123';
  private gameId = 'fake-game-456';
  private myPlayerId = 'player-1';
  private isHost = true;
  private players: any[] = [];
  private channel!: BroadcastChannel;
  private playersCount = 1;

  constructor() {
    const injectedPlayerId = (window as any).__PLAYER_ID__;
    if (injectedPlayerId) {
      this.myPlayerId = injectedPlayerId;
      this.isHost = injectedPlayerId === 'player-1';
      this.channel = new BroadcastChannel(`playground-lobby-${this.lobbyId}`);
      this.channel.onmessage = (event) =>
        this._handleChannelMessage(event.data);
    }
  }

  async init(
    onGameEvent: (event: any) => void,
    onPlayerPresence: (presence: any) => void,
    onLobbyStatus?: (status: any) => void,
  ): Promise<void> {
    if (this.isInitialized) return;
    const injectedPlayerId = (window as any).__PLAYER_ID__;
    if (!injectedPlayerId && getRequestedPlayersCount() > 1) {
      return new Promise(() => {});
    }
    this.onGameEvent = onGameEvent;
    this.onPlayerPresence = onPlayerPresence;
    if (onLobbyStatus) this.onLobbyStatus = onLobbyStatus;
    this.isInitialized = true;
    this.playersCount = (window as any).__PLAYERS_COUNT__ || 1;
    window.parent.postMessage({type: 'PREVIEW_READY'}, '*');
    if (this.isHost) {
      this.players = [
        {
          playerId: 'player-1',
          displayName: 'Player 1',
          isCurrentPlayer: true,
          isHost: true,
          score: 0,
        },
      ];
      this.onPlayerPresence?.({
        action: 'JOIN',
        status: 'SUCCESS',
        player: this.players[0],
      });
    }
  }

  createLobby(cb: (info: any) => void): void {
    setTimeout(() => cb({lobbyId: this.lobbyId, gameId: this.gameId, players: this.players}), 50);
  }
  getLobby(arg1: any, arg2?: any): void {
    const cb = typeof arg1 === 'function' ? arg1 : arg2;
    if (typeof cb === 'function') setTimeout(() => cb({lobbyId: this.lobbyId, players: this.players}), 50);
  }
  updatePlayerPresence(_a: any, arg2?: any, arg3?: any): void {
    const cb = typeof arg2 === 'function' ? arg2 : arg3;
    if (typeof cb === 'function') setTimeout(() => cb(true), 50);
  }
  startGame(): void {
    this.onLobbyStatus?.({status: 'GAME_IN_PROGRESS', lobbyId: this.lobbyId});
  }
  sendGameEvent(eventData: any): void {
    this.channel?.postMessage({type: 'GAME_EVENT', event: eventData, from: this.myPlayerId});
  }
  scoreUpdated(scoreData: any): void {
    const me = this.players.find((p) => p.playerId === this.myPlayerId);
    if (me) me.score = scoreData.value || 0;
  }
  levelComplete(_level: number | string, _options?: {isFinal?: boolean}): void {}
  gameOver(): void {
    this.onLobbyStatus?.({status: 'GAME_ENDED', lobbyId: this.lobbyId});
  }
  pauseStateChanged(_isPaused: boolean): void {}
  showLeaderboard(): void {}
  private _handleChannelMessage(data: any) {
    if (data?.type === 'GAME_EVENT' && data.from !== this.myPlayerId) {
      this.onGameEvent?.(data.event);
    }
  }
}
