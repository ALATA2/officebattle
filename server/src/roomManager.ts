import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  ARENA_H,
  ARENA_W,
  BASE_MOVE_RANGE,
  BLUE_SPAWNS,
  COFFEE_INTERACT_CENTER,
  COFFEE_INTERACT_RADIUS,
  DEFAULT_MAX_TURNS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  ORANGE_SPAWNS,
  PLANNING_SECONDS,
  PLAYER_MAX_HP,
  PLAYER_RADIUS,
  RESOLVING_MS,
  WEAPONS,
  clamp,
  createInitialProps,
  dist,
  isPositionWalkable,
  sanitizeMoveTarget,
  simulateTurn,
  type AvatarConfig,
  type BossPlan,
  type CoffeePactProposal,
  type CoffeePuddle,
  type MovableProp,
  type PlayerState,
  type PlayerTurnInput,
  type RoomPhase,
  type RoomStateSnapshot,
  type TeamId,
  type ToiletMessage,
  type TurnResolution,
  type WeaponId,
  type WindState,
} from '@office-mayhem/shared';

interface RoomInternal {
  code: string;
  phase: RoomPhase;
  turn: number;
  maxTurns: number;
  phaseEndsAt: number;
  scores: Record<TeamId, number>;
  wind: WindState;
  bossPlan: BossPlan;
  players: PlayerState[];
  tokenByPlayerId: Map<string, string>;
  playerIdByToken: Map<string, string>;
  socketByPlayerId: Map<string, string>;
  inputs: Map<string, PlayerTurnInput>;
  props: MovableProp[];
  puddles: CoffeePuddle[];
  pactProposals: CoffeePactProposal[];
  winner: TeamId | 'draw' | null;
  lastResolution: TurnResolution | null;
  timer: ReturnType<typeof setTimeout> | null;
  createdAt: number;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const WIND_PRESETS: WindState[] = [
  { vx: 22, vy: 8, label: 'AC Est →' },
  { vx: -24, vy: 6, label: '← AC Ovest' },
  { vx: 14, vy: 18, label: 'AC Sud-Est ↘' },
  { vx: -16, vy: -14, label: '↖ AC Nord-Ovest' },
  { vx: 0, vy: 22, label: 'AC Sud ↓' },
  { vx: 8, vy: -18, label: 'AC Nord ↑' },
];

const BOT_NAMES = ['Rag. Rossi', 'Dott. Bianchi', 'Stagista Luca', 'Contabile Sara', 'IT Marco', 'HR Elena'];

export class RoomManager {
  private rooms = new Map<string, RoomInternal>();
  private socketToRoom = new Map<string, { code: string; playerId: string }>();

  constructor(private io: Server) {}

  private generateCode(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = '';
      for (let i = 0; i < 5; i++) {
        code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return crypto.randomBytes(3).toString('hex').toUpperCase().slice(0, 5);
  }

  private createEmptyStats() {
    return {
      hits: 0,
      bounceHits: 0,
      damageDealt: 0,
      timesKO: 0,
      caughtByBoss: 0,
      propsKnocked: 0,
      coffeePacts: 0,
      toiletVisits: 0,
      pointsContributed: 0,
    };
  }

  private createInitialAmmo(): Record<WeaponId, number> {
    return {
      paper: WEAPONS.paper.initialAmmo,
      rubber_band: WEAPONS.rubber_band.initialAmmo,
      stapler: WEAPONS.stapler.initialAmmo,
      coffee: WEAPONS.coffee.initialAmmo,
    };
  }

  private pickBalancedTeam(room: RoomInternal): TeamId {
    const blueCount = room.players.filter((p) => p.team === 'blue').length;
    const orangeCount = room.players.filter((p) => p.team === 'orange').length;
    return blueCount <= orangeCount ? 'blue' : 'orange';
  }

  private getSpawnPosition(team: TeamId, index: number) {
    const list = team === 'blue' ? BLUE_SPAWNS : ORANGE_SPAWNS;
    return list[index % list.length];
  }

  private buildBossPlan(turn: number): BossPlan {
    // Boss patrols on turns 2, 5, 7 (and every 3rd turn after)
    const isBossTurn = turn === 2 || turn === 5 || turn === 7 || (turn > 7 && turn % 3 === 1);
    if (!isBossTurn) {
      return {
        active: false,
        startX: 0,
        startY: 0,
        endX: 0,
        endY: 0,
        visionRange: 175,
        visionHalfAngle: 0.62,
        warningText: '',
      };
    }
    const leftToRight = turn % 2 === 0;
    const corridorY = turn === 5 ? 266 : 102;
    return {
      active: true,
      startX: leftToRight ? 28 : ARENA_W - 28,
      startY: corridorY,
      endX: leftToRight ? ARENA_W - 28 : 28,
      endY: corridorY,
      visionRange: 175,
      visionHalfAngle: 0.62,
      warningText: leftToRight
        ? 'ATTENZIONE! Il Capo passa da SINISTRA a DESTRA!'
        : 'ATTENZIONE! Il Capo passa da DESTRA a SINISTRA!',
    };
  }

  private pickWind(turn: number): WindState {
    return WIND_PRESETS[(turn + Math.floor(Math.random() * WIND_PRESETS.length)) % WIND_PRESETS.length];
  }

  public getSnapshot(room: RoomInternal): RoomStateSnapshot {
    return {
      code: room.code,
      phase: room.phase,
      turn: room.turn,
      maxTurns: room.maxTurns,
      phaseEndsAt: room.phaseEndsAt,
      serverNow: Date.now(),
      scores: { ...room.scores },
      wind: { ...room.wind },
      bossPlan: { ...room.bossPlan },
      players: room.players.map((p) => ({
        ...p,
        ammo: { ...p.ammo },
        stats: { ...p.stats },
      })),
      props: room.props.map((pr) => ({ ...pr })),
      puddles: room.puddles.map((pd) => ({ ...pd })),
      pactProposals: room.pactProposals.map((pp) => ({ ...pp })),
      winner: room.winner,
      lastResolution: room.lastResolution,
    };
  }

  private broadcastState(room: RoomInternal) {
    this.io.to(room.code).emit('room:state', this.getSnapshot(room));
  }

  private clearTimer(room: RoomInternal) {
    if (room.timer) {
      clearTimeout(room.timer);
      room.timer = null;
    }
  }

  public createRoom(socket: Socket, name: string, maxTurns?: number, existingToken?: string, avatar?: AvatarConfig) {
    const cleanName = name.trim().slice(0, 16) || 'Collega';
    const code = this.generateCode();
    const turns = clamp(Math.round(maxTurns ?? DEFAULT_MAX_TURNS), 4, 15);
    const playerId = crypto.randomUUID();
    const token = existingToken || crypto.randomUUID();

    const spawn = this.getSpawnPosition('blue', 0);
    const hostPlayer: PlayerState = {
      id: playerId,
      name: cleanName,
      team: 'blue',
      avatarIndex: 0,
      avatar,
      connected: true,
      isHost: true,
      isBot: false,
      x: spawn.x,
      y: spawn.y,
      hp: PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      ko: false,
      ammo: this.createInitialAmmo(),
      ready: false,
      inToilet: false,
      pretendingWork: false,
      trucePartnerId: null,
      truceTurnsLeft: 0,
      truceBuffActive: false,
      toiletMuted: false,
      toiletMessagesLeft: 0,
      stats: this.createEmptyStats(),
    };

    const room: RoomInternal = {
      code,
      phase: 'lobby',
      turn: 0,
      maxTurns: turns,
      phaseEndsAt: 0,
      scores: { blue: 0, orange: 0 },
      wind: WIND_PRESETS[0],
      bossPlan: this.buildBossPlan(0),
      players: [hostPlayer],
      tokenByPlayerId: new Map([[playerId, token]]),
      playerIdByToken: new Map([[token, playerId]]),
      socketByPlayerId: new Map([[playerId, socket.id]]),
      inputs: new Map(),
      props: createInitialProps(),
      puddles: [],
      pactProposals: [],
      winner: null,
      lastResolution: null,
      timer: null,
      createdAt: Date.now(),
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(socket.id, { code, playerId });
    socket.join(code);

    return {
      ok: true,
      code,
      playerId,
      playerToken: token,
      state: this.getSnapshot(room),
    };
  }

  public joinRoom(socket: Socket, rawCode: string, name: string, existingToken?: string, avatar?: AvatarConfig) {
    const code = rawCode.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Stanza non trovata. Controlla il codice!' };
    }

    // Check reconnection via playerToken
    if (existingToken && room.playerIdByToken.has(existingToken)) {
      const existingPlayerId = room.playerIdByToken.get(existingToken)!;
      const existingPlayer = room.players.find((p) => p.id === existingPlayerId);
      if (existingPlayer) {
        existingPlayer.connected = true;
        if (avatar) existingPlayer.avatar = avatar;
        room.socketByPlayerId.set(existingPlayerId, socket.id);
        this.socketToRoom.set(socket.id, { code, playerId: existingPlayerId });
        socket.join(code);
        this.broadcastState(room);
        return {
          ok: true,
          code,
          playerId: existingPlayerId,
          playerToken: existingToken,
          state: this.getSnapshot(room),
        };
      }
    }

    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Partita già in corso! Chiedi la rivincita al termine.' };
    }

    if (room.players.length >= MAX_PLAYERS) {
      return { ok: false, error: `Stanza piena (max ${MAX_PLAYERS} giocatori).` };
    }

    const cleanName = name.trim().slice(0, 16) || `Collega ${room.players.length + 1}`;
    const playerId = crypto.randomUUID();
    const token = existingToken || crypto.randomUUID();
    const team = this.pickBalancedTeam(room);
    const teamIdx = room.players.filter((p) => p.team === team).length;
    const spawn = this.getSpawnPosition(team, teamIdx);

    const player: PlayerState = {
      id: playerId,
      name: cleanName,
      team,
      avatarIndex: room.players.length % 8,
      avatar,
      connected: true,
      isHost: false,
      isBot: false,
      x: spawn.x,
      y: spawn.y,
      hp: PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      ko: false,
      ammo: this.createInitialAmmo(),
      ready: false,
      inToilet: false,
      pretendingWork: false,
      trucePartnerId: null,
      truceTurnsLeft: 0,
      truceBuffActive: false,
      toiletMuted: false,
      toiletMessagesLeft: 0,
      stats: this.createEmptyStats(),
    };

    room.players.push(player);
    room.tokenByPlayerId.set(playerId, token);
    room.playerIdByToken.set(token, playerId);
    room.socketByPlayerId.set(playerId, socket.id);
    this.socketToRoom.set(socket.id, { code, playerId });
    socket.join(code);

    this.broadcastState(room);
    return {
      ok: true,
      code,
      playerId,
      playerToken: token,
      state: this.getSnapshot(room),
    };
  }

  public handleDisconnect(socket: Socket) {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return;
    this.socketToRoom.delete(socket.id);
    const room = this.rooms.get(ref.code);
    if (!room) return;

    const player = room.players.find((p) => p.id === ref.playerId);
    if (player && room.socketByPlayerId.get(player.id) === socket.id) {
      player.connected = false;
      room.socketByPlayerId.delete(player.id);

      // Reassign host if needed
      if (player.isHost) {
        const nextHuman = room.players.find((p) => !p.isBot && p.connected);
        if (nextHuman) {
          player.isHost = false;
          nextHuman.isHost = true;
        }
      }
      this.broadcastState(room);

      // If planning and everyone remaining connected is ready, resolve!
      if (room.phase === 'planning') {
        this.checkAllReady(room);
      }
    }

    // Clean up completely empty rooms after 10 minutes
    const anyConnected = room.players.some((p) => !p.isBot && p.connected);
    if (!anyConnected) {
      setTimeout(() => {
        const current = this.rooms.get(ref.code);
        if (current && !current.players.some((p) => !p.isBot && p.connected)) {
          this.clearTimer(current);
          this.rooms.delete(ref.code);
        }
      }, 10 * 60 * 1000);
    }
  }

  private getRoomAndPlayer(socket: Socket): { room: RoomInternal; player: PlayerState } | null {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return null;
    const room = this.rooms.get(ref.code);
    if (!room) return null;
    const player = room.players.find((p) => p.id === ref.playerId);
    if (!player) return null;
    return { room, player };
  }

  public switchTeam(socket: Socket, team: TeamId) {
    const ctx = this.getRoomAndPlayer(socket);
    if (!ctx || ctx.room.phase !== 'lobby') return;
    if (team !== 'blue' && team !== 'orange') return;
    const teamCount = ctx.room.players.filter((p) => p.team === team).length;
    if (teamCount >= 4) return;
    ctx.player.team = team;
    this.broadcastState(ctx.room);
  }

  public addBot(socket: Socket) {
    const ctx = this.getRoomAndPlayer(socket);
    if (!ctx || ctx.room.phase !== 'lobby' || !ctx.player.isHost) return;
    if (ctx.room.players.length >= MAX_PLAYERS) return;

    const team = this.pickBalancedTeam(ctx.room);
    const botIndex = ctx.room.players.filter((p) => p.isBot).length;
    const teamIdx = ctx.room.players.filter((p) => p.team === team).length;
    const spawn = this.getSpawnPosition(team, teamIdx);

    const bot: PlayerState = {
      id: `bot_${crypto.randomUUID().slice(0, 8)}`,
      name: BOT_NAMES[botIndex % BOT_NAMES.length],
      team,
      avatarIndex: ctx.room.players.length % 8,
      connected: true,
      isHost: false,
      isBot: true,
      x: spawn.x,
      y: spawn.y,
      hp: PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      ko: false,
      ammo: this.createInitialAmmo(),
      ready: false,
      inToilet: false,
      pretendingWork: false,
      trucePartnerId: null,
      truceTurnsLeft: 0,
      truceBuffActive: false,
      toiletMuted: false,
      toiletMessagesLeft: 0,
      stats: this.createEmptyStats(),
    };

    ctx.room.players.push(bot);
    this.broadcastState(ctx.room);
  }

  public removeBot(socket: Socket) {
    const ctx = this.getRoomAndPlayer(socket);
    if (!ctx || ctx.room.phase !== 'lobby' || !ctx.player.isHost) return;
    const idx = [...ctx.room.players].reverse().findIndex((p) => p.isBot);
    if (idx === -1) return;
    const realIdx = ctx.room.players.length - 1 - idx;
    ctx.room.players.splice(realIdx, 1);
    this.broadcastState(ctx.room);
  }

  public startGame(socket: Socket) {
    const ctx = this.getRoomAndPlayer(socket);
    if (!ctx || !ctx.player.isHost) return { ok: false, error: 'Solo chi ha creato la stanza può iniziare.' };
    const { room } = ctx;
    if (room.phase !== 'lobby' && room.phase !== 'finished') {
      return { ok: false, error: 'Partita già avviata.' };
    }
    if (room.players.length < MIN_PLAYERS) {
      return { ok: false, error: 'Servono almeno 2 giocatori (o aggiungi un Bot)!' };
    }

    // Ensure both teams have at least 1 player
    const hasBlue = room.players.some((p) => p.team === 'blue');
    const hasOrange = room.players.some((p) => p.team === 'orange');
    if (!hasBlue || !hasOrange) {
      room.players.forEach((p, idx) => {
        p.team = idx % 2 === 0 ? 'blue' : 'orange';
      });
    }

    this.resetMatchState(room);
    this.beginPlanningTurn(room, 1);
    return { ok: true };
  }

  private resetMatchState(room: RoomInternal) {
    this.clearTimer(room);
    room.scores = { blue: 0, orange: 0 };
    room.props = createInitialProps();
    room.puddles = [];
    room.pactProposals = [];
    room.winner = null;
    room.lastResolution = null;
    room.inputs.clear();

    let blueIdx = 0;
    let orangeIdx = 0;
    for (const p of room.players) {
      const sp = p.team === 'blue' ? this.getSpawnPosition('blue', blueIdx++) : this.getSpawnPosition('orange', orangeIdx++);
      p.x = sp.x;
      p.y = sp.y;
      p.hp = PLAYER_MAX_HP;
      p.ko = false;
      p.ammo = this.createInitialAmmo();
      p.ready = false;
      p.inToilet = false;
      p.pretendingWork = false;
      p.trucePartnerId = null;
      p.truceTurnsLeft = 0;
      p.truceBuffActive = false;
      p.toiletMessagesLeft = 0;
      p.stats = this.createEmptyStats();
    }
  }

  private beginPlanningTurn(room: RoomInternal, turn: number) {
    this.clearTimer(room);
    room.phase = 'planning';
    room.turn = turn;
    room.inputs.clear();
    room.pactProposals = [];
    room.wind = this.pickWind(turn);
    room.bossPlan = this.buildBossPlan(turn);
    room.phaseEndsAt = 0; // Untimed turn-based: waits until all players press LANCIA!

    // Respawn any KO'd players at team spawns & reset per-turn flags
    let blueIdx = 0;
    let orangeIdx = 0;
    for (const p of room.players) {
      p.ready = false;
      p.pretendingWork = false;
      if (p.inToilet) {
        // Stepping out of toilet at start of next turn to a safe spot outside WC doorway
        p.inToilet = false;
        p.x = 52;
        p.y = 198;
      }
      if (p.ko) {
        const sp = p.team === 'blue' ? this.getSpawnPosition('blue', blueIdx++) : this.getSpawnPosition('orange', orangeIdx++);
        p.x = sp.x;
        p.y = sp.y;
        p.hp = PLAYER_MAX_HP;
        p.ko = false;
      }
      // Decrement truce turns
      if (p.truceTurnsLeft > 0) {
        p.truceTurnsLeft -= 1;
        if (p.truceTurnsLeft === 0) {
          p.trucePartnerId = null;
          p.truceBuffActive = false;
        }
      }
    }

    // Generate bot actions immediately
    for (const p of room.players) {
      if (p.isBot) {
        room.inputs.set(p.id, this.computeBotInput(room, p));
        p.ready = true;
      }
    }

    this.broadcastState(room);
  }

  private computeBotInput(room: RoomInternal, bot: PlayerState): PlayerTurnInput {
    // If boss is coming, 45% chance bot pretends to work
    if (room.bossPlan.active && Math.random() < 0.45) {
      return {
        mode: 'pretend_work',
        moveTo: { x: bot.x, y: bot.y },
        weapon: 'paper',
        aimAngle: 0,
        aimPower: 0.5,
      };
    }

    // Pick random walkable destination toward center/enemy
    const enemies = room.players.filter((p) => p.team !== bot.team && !p.ko);
    const target = enemies[Math.floor(Math.random() * enemies.length)];

    let moveTo = { x: bot.x, y: bot.y };
    for (let i = 0; i < 8; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = 25 + Math.random() * (BASE_MOVE_RANGE - 25);
      const cx = clamp(bot.x + Math.cos(ang) * r, 24, ARENA_W - 24);
      const cy = clamp(bot.y + Math.sin(ang) * r, 24, ARENA_H - 24);
      if (isPositionWalkable(cx, cy, PLAYER_RADIUS)) {
        moveTo = sanitizeMoveTarget(bot, { x: cx, y: cy });
        break;
      }
    }

    const aimAngle = target
      ? Math.atan2(target.y - moveTo.y, target.x - moveTo.x) + (Math.random() - 0.5) * 0.25
      : bot.team === 'blue'
        ? Math.PI / 2
        : -Math.PI / 2;

    const availableWeapons: WeaponId[] = ['paper', 'rubber_band'];
    if (bot.ammo.stapler > 0) availableWeapons.push('stapler');
    if (bot.ammo.coffee > 0) availableWeapons.push('coffee');
    const weapon = availableWeapons[Math.floor(Math.random() * availableWeapons.length)];

    return {
      mode: 'throw',
      moveTo,
      weapon,
      aimAngle,
      aimPower: clamp(0.65 + Math.random() * 0.35, 0.4, 1),
    };
  }

  public submitAction(socket: Socket, input: PlayerTurnInput) {
    const ctx = this.getRoomAndPlayer(socket);
    if (!ctx) return { ok: false, error: 'Non sei in una stanza.' };
    const { room, player } = ctx;
    if (room.phase !== 'planning') {
      return { ok: false, error: 'Non è il momento di pianificare!' };
    }

    const mode = input.mode === 'pretend_work' || input.mode === 'toilet' ? input.mode : 'throw';
    const weapon: WeaponId = WEAPONS[input.weapon] ? input.weapon : 'paper';
    const safeMove =
      mode === 'toilet'
        ? { x: player.x, y: player.y }
        : sanitizeMoveTarget(player, {
            x: Number.isFinite(input.moveTo?.x) ? input.moveTo.x : player.x,
            y: Number.isFinite(input.moveTo?.y) ? input.moveTo.y : player.y,
          });

    room.inputs.set(player.id, {
      mode,
      moveTo: safeMove,
      weapon,
      aimAngle: Number.isFinite(input.aimAngle) ? input.aimAngle : 0,
      aimPower: clamp(Number.isFinite(input.aimPower) ? input.aimPower : 0.75, 0.25, 1),
    });

    player.ready = true;
    this.broadcastState(room);
    this.checkAllReady(room);
    return { ok: true };
  }

  private checkAllReady(room: RoomInternal) {
    if (room.phase !== 'planning') return;
    const activeHumans = room.players.filter((p) => !p.isBot && p.connected);
    if (activeHumans.length === 0) return;
    if (activeHumans.every((p) => p.ready)) {
      this.resolveCurrentTurn(room);
    }
  }

  private resolveCurrentTurn(room: RoomInternal) {
    if (room.phase !== 'planning') return;
    this.clearTimer(room);
    room.phase = 'resolving';
    room.phaseEndsAt = Date.now() + RESOLVING_MS;

    const { resolution, updatedPuddles } = simulateTurn({
      turn: room.turn,
      players: room.players,
      inputs: room.inputs,
      props: room.props,
      puddles: room.puddles,
      wind: room.wind,
      bossPlan: room.bossPlan,
      scores: room.scores,
    });

    room.puddles = updatedPuddles;
    room.lastResolution = resolution;

    this.broadcastState(room);

    room.timer = setTimeout(() => {
      if (room.turn >= room.maxTurns) {
        room.phase = 'finished';
        room.phaseEndsAt = 0;
        if (room.scores.blue > room.scores.orange) room.winner = 'blue';
        else if (room.scores.orange > room.scores.blue) room.winner = 'orange';
        else room.winner = 'draw';
        this.broadcastState(room);
      } else {
        this.beginPlanningTurn(room, room.turn + 1);
      }
    }, RESOLVING_MS);
  }

  public sendToiletMessage(socket: Socket, toPlayerId: string, rawText: string) {
    const ctx = this.getRoomAndPlayer(socket);
    if (!ctx) return { ok: false, error: 'Stanza non trovata.' };
    const { room, player } = ctx;

    // Allow sending while in toilet OR if player queued toilet mode this turn
    const queuedToilet = room.inputs.get(player.id)?.mode === 'toilet';
    if (!player.inToilet && !queuedToilet) {
      return { ok: false, error: 'Devi essere in Toilette per usare il telefono!' };
    }

    if (queuedToilet && player.toiletMessagesLeft <= 0 && !player.inToilet) {
      player.toiletMessagesLeft = 2;
    }

    if (player.toiletMessagesLeft <= 0) {
      return { ok: false, error: 'Hai esaurito i messaggi in questa pausa WC (max 2)!' };
    }

    const target = room.players.find((p) => p.id === toPlayerId && p.id !== player.id);
    if (!target) {
      return { ok: false, error: 'Destinatario non valido.' };
    }

    const text = rawText.trim().slice(0, 80);
    if (!text) {
      return { ok: false, error: 'Scrivi un messaggio breve (max 80 caratteri).' };
    }

    player.toiletMessagesLeft -= 1;

    const msg: ToiletMessage = {
      id: crypto.randomUUID(),
      fromPlayerId: player.id,
      fromName: player.name,
      toPlayerId: target.id,
      text,
      timestamp: Date.now(),
    };

    // Echo to sender so they see their sent message
    socket.emit('toilet:message', msg);

    // Deliver privately to recipient if connected & not muted
    if (!target.toiletMuted && !target.isBot) {
      const targetSocketId = room.socketByPlayerId.get(target.id);
      if (targetSocketId) {
        this.io.to(targetSocketId).emit('toilet:message', msg);
      }
    }

    this.broadcastState(room);
    return { ok: true };
  }

  public toggleToiletMute(socket: Socket) {
    const ctx = this.getRoomAndPlayer(socket);
    if (!ctx) return;
    ctx.player.toiletMuted = !ctx.player.toiletMuted;
    this.broadcastState(ctx.room);
  }

  public proposeCoffeePact(socket: Socket, targetPlayerId: string) {
    const ctx = this.getRoomAndPlayer(socket);
    if (!ctx || ctx.room.phase !== 'planning') {
      return { ok: false, error: 'Puoi proporre un patto solo durante la pianificazione.' };
    }
    const { room, player } = ctx;
    const target = room.players.find((p) => p.id === targetPlayerId && p.id !== player.id);
    if (!target) return { ok: false, error: 'Collega non trovato.' };

    if (
      dist(player, COFFEE_INTERACT_CENTER) > COFFEE_INTERACT_RADIUS ||
      dist(target, COFFEE_INTERACT_CENTER) > COFFEE_INTERACT_RADIUS
    ) {
      return { ok: false, error: 'Entrambi dovete essere vicini alla Macchina del Caffè!' };
    }

    if (player.truceTurnsLeft > 0 || target.truceTurnsLeft > 0) {
      return { ok: false, error: 'Uno dei due ha già una tregua attiva!' };
    }

    // Avoid duplicate proposal
    const exists = room.pactProposals.some(
      (pp) => pp.fromPlayerId === player.id && pp.toPlayerId === target.id
    );
    if (!exists) {
      room.pactProposals.push({
        id: crypto.randomUUID(),
        fromPlayerId: player.id,
        toPlayerId: target.id,
        createdAt: Date.now(),
      });
    }

    // If target is a bot, auto-accept immediately!
    if (target.isBot) {
      this.activateCoffeePact(room, player, target);
    }

    this.broadcastState(room);
    return { ok: true };
  }

  public acceptCoffeePact(socket: Socket, proposalId: string) {
    const ctx = this.getRoomAndPlayer(socket);
    if (!ctx || ctx.room.phase !== 'planning') {
      return { ok: false, error: 'Puoi accettare solo durante la pianificazione.' };
    }
    const { room, player } = ctx;
    const idx = room.pactProposals.findIndex(
      (pp) => pp.id === proposalId && pp.toPlayerId === player.id
    );
    if (idx === -1) return { ok: false, error: 'Proposta scaduta o non trovata.' };

    const proposal = room.pactProposals[idx];
    const fromPlayer = room.players.find((p) => p.id === proposal.fromPlayerId);
    if (!fromPlayer) return { ok: false, error: 'Giocatore non trovato.' };

    room.pactProposals.splice(idx, 1);
    this.activateCoffeePact(room, fromPlayer, player);
    this.broadcastState(room);
    return { ok: true };
  }

  private activateCoffeePact(room: RoomInternal, p1: PlayerState, p2: PlayerState) {
    // 2 because beginPlanningTurn decrements at start of next turn, so active for THIS turn's resolution + next planning movement
    p1.trucePartnerId = p2.id;
    p1.truceTurnsLeft = 2;
    p1.truceBuffActive = true;
    p1.stats.coffeePacts += 1;

    p2.trucePartnerId = p1.id;
    p2.truceTurnsLeft = 2;
    p2.truceBuffActive = true;
    p2.stats.coffeePacts += 1;

    // Tactical morale bonus
    room.scores[p1.team] += 5;
    room.scores[p2.team] += 5;
    p1.stats.pointsContributed += 5;
    p2.stats.pointsContributed += 5;

    // Clear proposals involving either player
    room.pactProposals = room.pactProposals.filter(
      (pp) =>
        pp.fromPlayerId !== p1.id &&
        pp.toPlayerId !== p1.id &&
        pp.fromPlayerId !== p2.id &&
        pp.toPlayerId !== p2.id
    );
  }
}
