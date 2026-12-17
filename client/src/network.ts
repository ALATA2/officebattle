import { io, type Socket } from 'socket.io-client';
import type {
  ActionSubmitResponse,
  AvatarConfig,
  CreateRoomPayload,
  JoinRoomPayload,
  PlayerTurnInput,
  RoomJoinedResponse,
  RoomStateSnapshot,
  TeamId,
  ToiletMessage,
} from '@office-mayhem/shared';
import { LocalRoomEngine } from './localRoom';

const TOKEN_KEY = 'office_mayhem_player_token';
const NAME_KEY = 'office_mayhem_nickname';
const ROOM_KEY = 'office_mayhem_room_code';
const AVATAR_KEY = 'office_mayhem_avatar';

function resolveServerUrl(): string | null {
  const envUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_SERVER_URL;
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.trim();
  }
  // On static GitHub Pages without an external server URL, run built-in LocalRoomEngine
  if (window.location.hostname.endsWith('github.io')) {
    return null;
  }
  return window.location.origin;
}

export class GameNetwork {
  public socket: Socket | null = null;
  public localEngine: LocalRoomEngine | null = null;
  public isStaticMode = false;
  public playerId: string | null = null;
  public roomCode: string | null = null;

  constructor() {
    const url = resolveServerUrl();
    if (!url) {
      this.isStaticMode = true;
      this.localEngine = new LocalRoomEngine();
    } else {
      this.socket = io(url, {
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionDelay: 800,
        reconnectionAttempts: 20,
      });
    }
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
    if (this.localEngine) this.localEngine.onState(cb);
    else this.socket?.on('room:state', cb);
  }

  public onToiletMessage(cb: (msg: ToiletMessage) => void) {
    if (this.localEngine) this.localEngine.onToiletMessage(cb);
    else this.socket?.on('toilet:message', cb);
  }

  public onReconnect(cb: () => void) {
    this.socket?.on('connect', cb);
  }

  public getSavedAvatar(): AvatarConfig | undefined {
    try {
      const raw = localStorage.getItem(AVATAR_KEY);
      return raw ? (JSON.parse(raw) as AvatarConfig) : undefined;
    } catch {
      return undefined;
    }
  }

  public saveAvatar(avatar: AvatarConfig) {
    localStorage.setItem(AVATAR_KEY, JSON.stringify(avatar));
  }

  public createRoom(name: string, maxTurns: number, avatar?: AvatarConfig): Promise<RoomJoinedResponse> {
    if (this.localEngine) {
      const res = this.localEngine.createRoom(name, maxTurns, avatar);
      if (res.ok && res.playerId && res.code) {
        this.playerId = res.playerId;
        this.roomCode = res.code;
      }
      return Promise.resolve(res);
    }
    return new Promise((resolve) => {
      const payload: CreateRoomPayload = {
        name,
        maxTurns,
        playerToken: this.getSavedToken(),
        avatar,
      };
      this.socket!.emit('room:create', payload, (res: RoomJoinedResponse) => {
        if (res.ok && res.playerId && res.code && res.playerToken) {
          this.playerId = res.playerId;
          this.roomCode = res.code;
          this.saveSession(res.playerToken, name, res.code);
        }
        resolve(res);
      });
    });
  }

  public joinRoom(code: string, name: string, avatar?: AvatarConfig): Promise<RoomJoinedResponse> {
    if (this.localEngine) {
      return Promise.resolve({
        ok: false,
        error: 'Su GitHub Pages sei in modalità Solo/Bot: clicca CREA STANZA per giocare subito! (Per il multiplayer online collega Render).',
      });
    }
    return new Promise((resolve) => {
      const payload: JoinRoomPayload = {
        code,
        name,
        playerToken: this.getSavedToken(),
        avatar,
      };
      this.socket!.emit('room:join', payload, (res: RoomJoinedResponse) => {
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
    if (this.localEngine) this.localEngine.switchTeam(team);
    else this.socket?.emit('room:switch_team', team);
  }

  public addBot() {
    if (this.localEngine) this.localEngine.addBot();
    else this.socket?.emit('room:add_bot');
  }

  public removeBot() {
    if (this.localEngine) this.localEngine.removeBot();
    else this.socket?.emit('room:remove_bot');
  }

  public startGame(): Promise<ActionSubmitResponse> {
    if (this.localEngine) return Promise.resolve(this.localEngine.startGame());
    return new Promise((resolve) => {
      this.socket!.emit('room:start', (res: ActionSubmitResponse) => resolve(res));
    });
  }

  public submitAction(input: PlayerTurnInput): Promise<ActionSubmitResponse> {
    if (this.localEngine) return Promise.resolve(this.localEngine.submitAction(input));
    return new Promise((resolve) => {
      this.socket!.emit('turn:submit', input, (res: ActionSubmitResponse) => resolve(res));
    });
  }

  public sendToiletMessage(toPlayerId: string, text: string): Promise<ActionSubmitResponse> {
    if (this.localEngine) return Promise.resolve(this.localEngine.sendToiletMessage(toPlayerId, text));
    return new Promise((resolve) => {
      this.socket!.emit('toilet:send', { toPlayerId, text }, (res: ActionSubmitResponse) => resolve(res));
    });
  }

  public toggleToiletMute() {
    this.socket?.emit('toilet:mute');
  }

  public proposeCoffeePact(targetPlayerId: string): Promise<ActionSubmitResponse> {
    if (this.localEngine) return Promise.resolve(this.localEngine.proposeCoffeePact(targetPlayerId));
    return new Promise((resolve) => {
      this.socket!.emit('coffee:propose', targetPlayerId, (res: ActionSubmitResponse) => resolve(res));
    });
  }

  public acceptCoffeePact(proposalId: string): Promise<ActionSubmitResponse> {
    if (this.localEngine) return Promise.resolve({ ok: true });
    return new Promise((resolve) => {
      this.socket!.emit('coffee:accept', proposalId, (res: ActionSubmitResponse) => resolve(res));
    });
  }
}
