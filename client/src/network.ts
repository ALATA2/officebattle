import { io, type Socket } from 'socket.io-client';
import type {
  ActionSubmitResponse,
  CreateRoomPayload,
  JoinRoomPayload,
  PlayerTurnInput,
  RoomJoinedResponse,
  RoomStateSnapshot,
  TeamId,
  ToiletMessage,
} from '@office-mayhem/shared';

const TOKEN_KEY = 'office_mayhem_player_token';
const NAME_KEY = 'office_mayhem_nickname';
const ROOM_KEY = 'office_mayhem_room_code';

function resolveServerUrl(): string {
  const envUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_SERVER_URL;
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.trim();
  }
  // When running on web (same-origin or Vite dev proxy), connect to current origin
  return window.location.origin;
}

export class GameNetwork {
  public socket: Socket;
  public playerId: string | null = null;
  public roomCode: string | null = null;

  constructor() {
    this.socket = io(resolveServerUrl(), {
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionDelay: 800,
      reconnectionAttempts: 20,
    });
  }

  public getSavedToken(): string | undefined {
    return sessionStorage.getItem(TOKEN_KEY) || undefined;
  }

  public saveSession(token: string, name: string, code: string) {
    sessionStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(NAME_KEY, name);
    sessionStorage.setItem(ROOM_KEY, code);
  }

  public getSavedName(): string {
    return localStorage.getItem(NAME_KEY) || '';
  }

  public getSavedRoom(): string {
    return sessionStorage.getItem(ROOM_KEY) || '';
  }

  public clearSavedRoom() {
    sessionStorage.removeItem(ROOM_KEY);
    sessionStorage.removeItem(TOKEN_KEY);
  }

  public onState(cb: (state: RoomStateSnapshot) => void) {
    this.socket.on('room:state', cb);
  }

  public onToiletMessage(cb: (msg: ToiletMessage) => void) {
    this.socket.on('toilet:message', cb);
  }

  public onReconnect(cb: () => void) {
    this.socket.on('connect', cb);
  }

  public createRoom(name: string, maxTurns: number): Promise<RoomJoinedResponse> {
    return new Promise((resolve) => {
      const payload: CreateRoomPayload = {
        name,
        maxTurns,
        playerToken: this.getSavedToken(),
      };
      this.socket.emit('room:create', payload, (res: RoomJoinedResponse) => {
        if (res.ok && res.playerId && res.code && res.playerToken) {
          this.playerId = res.playerId;
          this.roomCode = res.code;
          this.saveSession(res.playerToken, name, res.code);
        }
        resolve(res);
      });
    });
  }

  public joinRoom(code: string, name: string): Promise<RoomJoinedResponse> {
    return new Promise((resolve) => {
      const payload: JoinRoomPayload = {
        code,
        name,
        playerToken: this.getSavedToken(),
      };
      this.socket.emit('room:join', payload, (res: RoomJoinedResponse) => {
        if (res.ok && res.playerId && res.code && res.playerToken) {
          this.playerId = res.playerId;
          this.roomCode = res.code;
          this.saveSession(res.playerToken, name, res.code);
        }
        resolve(res);
      });
    });
  }

  public switchTeam(team: TeamId) {
    this.socket.emit('room:switch_team', team);
  }

  public addBot() {
    this.socket.emit('room:add_bot');
  }

  public removeBot() {
    this.socket.emit('room:remove_bot');
  }

  public startGame(): Promise<ActionSubmitResponse> {
    return new Promise((resolve) => {
      this.socket.emit('room:start', (res: ActionSubmitResponse) => resolve(res));
    });
  }

  public submitAction(input: PlayerTurnInput): Promise<ActionSubmitResponse> {
    return new Promise((resolve) => {
      this.socket.emit('turn:submit', input, (res: ActionSubmitResponse) => resolve(res));
    });
  }

  public sendToiletMessage(toPlayerId: string, text: string): Promise<ActionSubmitResponse> {
    return new Promise((resolve) => {
      this.socket.emit('toilet:send', { toPlayerId, text }, (res: ActionSubmitResponse) => resolve(res));
    });
  }

  public toggleToiletMute() {
    this.socket.emit('toilet:mute');
  }

  public proposeCoffeePact(targetPlayerId: string): Promise<ActionSubmitResponse> {
    return new Promise((resolve) => {
      this.socket.emit('coffee:propose', targetPlayerId, (res: ActionSubmitResponse) => resolve(res));
    });
  }

  public acceptCoffeePact(proposalId: string): Promise<ActionSubmitResponse> {
    return new Promise((resolve) => {
      this.socket.emit('coffee:accept', proposalId, (res: ActionSubmitResponse) => resolve(res));
    });
  }
}
