import {
  ARENA_H,
  ARENA_W,
  BASE_MOVE_RANGE,
  BLUE_SPAWNS,
  COFFEE_INTERACT_CENTER,
  COFFEE_INTERACT_RADIUS,
  DEFAULT_MAX_TURNS,
  MAX_PLAYERS,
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
  type ActionSubmitResponse,
  type BossPlan,
  type CoffeePuddle,
  type MovableProp,
  type PlayerState,
  type PlayerTurnInput,
  type RoomJoinedResponse,
  type RoomPhase,
  type RoomStateSnapshot,
  type TeamId,
  type ToiletMessage,
  type TurnResolution,
  type WeaponId,
  type WindState,
} from '@office-mayhem/shared';

const WIND_PRESETS: WindState[] = [
  { vx: 22, vy: 8, label: 'AC Est →' },
  { vx: -24, vy: 6, label: '← AC Ovest' },
  { vx: 14, vy: 18, label: 'AC Sud-Est ↘' },
  { vx: -16, vy: -14, label: '↖ AC Nord-Ovest' },
  { vx: 0, vy: 22, label: 'AC Sud ↓' },
];

const BOT_NAMES = ['Rag. Rossi', 'Dott. Bianchi', 'Stagista Luca', 'Contabile Sara', 'IT Marco', 'HR Elena'];

export class LocalRoomEngine {
  private phase: RoomPhase = 'lobby';
  private turn = 0;
  private maxTurns = DEFAULT_MAX_TURNS;
  private phaseEndsAt = 0;
  private scores: Record<TeamId, number> = { blue: 0, orange: 0 };
  private wind: WindState = WIND_PRESETS[0];
  private bossPlan: BossPlan = this.buildBossPlan(0);
  private players: PlayerState[] = [];
  private inputs = new Map<string, PlayerTurnInput>();
  private props: MovableProp[] = createInitialProps();
  private puddles: CoffeePuddle[] = [];
  private winner: TeamId | 'draw' | null = null;
  private lastResolution: TurnResolution | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private code = 'LOCAL';
  private humanId = 'player_local';

  private stateListeners: Array<(s: RoomStateSnapshot) => void> = [];
  private msgListeners: Array<(m: ToiletMessage) => void> = [];

  public onState(cb: (s: RoomStateSnapshot) => void) {
    this.stateListeners.push(cb);
  }

  public onToiletMessage(cb: (m: ToiletMessage) => void) {
    this.msgListeners.push(cb);
  }

  private emitState() {
    const snap = this.snapshot();
    for (const cb of this.stateListeners) cb(snap);
  }

  private createStats() {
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

  private createAmmo(): Record<WeaponId, number> {
    return {
      paper: WEAPONS.paper.initialAmmo,
      rubber_band: WEAPONS.rubber_band.initialAmmo,
      stapler: WEAPONS.stapler.initialAmmo,
      coffee: WEAPONS.coffee.initialAmmo,
    };
  }

  private buildBossPlan(turn: number): BossPlan {
    const isBossTurn = turn === 2 || turn === 5 || turn === 7 || (turn > 7 && turn % 3 === 1);
    if (!isBossTurn) {
      return { active: false, startX: 0, startY: 0, endX: 0, endY: 0, visionRange: 175, visionHalfAngle: 0.62, warningText: '' };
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

  private snapshot(): RoomStateSnapshot {
    return {
      code: this.code,
      phase: this.phase,
      turn: this.turn,
      maxTurns: this.maxTurns,
      phaseEndsAt: this.phaseEndsAt,
      serverNow: Date.now(),
      scores: { ...this.scores },
      wind: { ...this.wind },
      bossPlan: { ...this.bossPlan },
      players: this.players.map((p) => ({ ...p, ammo: { ...p.ammo }, stats: { ...p.stats } })),
      props: this.props.map((pr) => ({ ...pr })),
      puddles: this.puddles.map((pd) => ({ ...pd })),
      pactProposals: [],
      winner: this.winner,
      lastResolution: this.lastResolution,
    };
  }

  public createRoom(name: string, maxTurns: number): RoomJoinedResponse {
    if (this.timer) clearTimeout(this.timer);
    this.maxTurns = clamp(Math.round(maxTurns || DEFAULT_MAX_TURNS), 4, 15);
    this.phase = 'lobby';
    this.code = 'LOCAL';
    this.players = [
      {
        id: this.humanId,
        name: name.trim().slice(0, 16) || 'Tu',
        team: 'blue',
        avatarIndex: 0,
        connected: true,
        isHost: true,
        isBot: false,
        x: BLUE_SPAWNS[0].x,
        y: BLUE_SPAWNS[0].y,
        hp: PLAYER_MAX_HP,
        maxHp: PLAYER_MAX_HP,
        ko: false,
        ammo: this.createAmmo(),
        ready: false,
        inToilet: false,
        pretendingWork: false,
        trucePartnerId: null,
        truceTurnsLeft: 0,
        truceBuffActive: false,
        toiletMuted: false,
        toiletMessagesLeft: 0,
        stats: this.createStats(),
      },
    ];
    // Add 3 Bots automatically for a lively 2v2 office battle right away!
    this.addBot();
    this.addBot();
    this.addBot();
    const state = this.snapshot();
    setTimeout(() => this.emitState(), 0);
    return { ok: true, code: this.code, playerId: this.humanId, playerToken: 'local', state };
  }

  public switchTeam(team: TeamId) {
    const me = this.players.find((p) => p.id === this.humanId);
    if (!me || this.phase !== 'lobby') return;
    me.team = team;
    this.emitState();
  }

  public addBot() {
    if (this.phase !== 'lobby' || this.players.length >= MAX_PLAYERS) return;
    const blueCount = this.players.filter((p) => p.team === 'blue').length;
    const orangeCount = this.players.filter((p) => p.team === 'orange').length;
    const team: TeamId = blueCount <= orangeCount ? 'blue' : 'orange';
    const botIdx = this.players.filter((p) => p.isBot).length;
    const spawns = team === 'blue' ? BLUE_SPAWNS : ORANGE_SPAWNS;
    const sp = spawns[botIdx % spawns.length];

    this.players.push({
      id: `bot_${botIdx + 1}`,
      name: BOT_NAMES[botIdx % BOT_NAMES.length],
      team,
      avatarIndex: this.players.length % 8,
      connected: true,
      isHost: false,
      isBot: true,
      x: sp.x,
      y: sp.y,
      hp: PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      ko: false,
      ammo: this.createAmmo(),
      ready: false,
      inToilet: false,
      pretendingWork: false,
      trucePartnerId: null,
      truceTurnsLeft: 0,
      truceBuffActive: false,
      toiletMuted: false,
      toiletMessagesLeft: 0,
      stats: this.createStats(),
    });
    this.emitState();
  }

  public removeBot() {
    if (this.phase !== 'lobby') return;
    const revIdx = [...this.players].reverse().findIndex((p) => p.isBot);
    if (revIdx === -1) return;
    this.players.splice(this.players.length - 1 - revIdx, 1);
    this.emitState();
  }

  public startGame(): ActionSubmitResponse {
    if (this.players.length < 2) {
      return { ok: false, error: 'Aggiungi almeno un Bot per iniziare!' };
    }
    const hasBlue = this.players.some((p) => p.team === 'blue');
    const hasOrange = this.players.some((p) => p.team === 'orange');
    if (!hasBlue || !hasOrange) {
      this.players.forEach((p, idx) => (p.team = idx % 2 === 0 ? 'blue' : 'orange'));
    }

    this.scores = { blue: 0, orange: 0 };
    this.props = createInitialProps();
    this.puddles = [];
    this.winner = null;
    this.lastResolution = null;
    let bIdx = 0;
    let oIdx = 0;
    for (const p of this.players) {
      const sp = p.team === 'blue' ? BLUE_SPAWNS[bIdx++ % BLUE_SPAWNS.length] : ORANGE_SPAWNS[oIdx++ % ORANGE_SPAWNS.length];
      p.x = sp.x;
      p.y = sp.y;
      p.hp = PLAYER_MAX_HP;
      p.ko = false;
      p.ammo = this.createAmmo();
      p.ready = false;
      p.inToilet = false;
      p.pretendingWork = false;
      p.trucePartnerId = null;
      p.truceTurnsLeft = 0;
      p.truceBuffActive = false;
      p.stats = this.createStats();
    }

    this.beginPlanning(1);
    return { ok: true };
  }

  private beginPlanning(turn: number) {
    if (this.timer) clearTimeout(this.timer);
    this.phase = 'planning';
    this.turn = turn;
    this.inputs.clear();
    this.wind = WIND_PRESETS[turn % WIND_PRESETS.length];
    this.bossPlan = this.buildBossPlan(turn);
    this.phaseEndsAt = Date.now() + PLANNING_SECONDS * 1000;

    let bIdx = 0;
    let oIdx = 0;
    for (const p of this.players) {
      p.ready = false;
      p.pretendingWork = false;
      if (p.inToilet) {
        p.inToilet = false;
        p.x = 52;
        p.y = 198;
      }
      if (p.ko) {
        const sp = p.team === 'blue' ? BLUE_SPAWNS[bIdx++ % BLUE_SPAWNS.length] : ORANGE_SPAWNS[oIdx++ % ORANGE_SPAWNS.length];
        p.x = sp.x;
        p.y = sp.y;
        p.hp = PLAYER_MAX_HP;
        p.ko = false;
      }
      if (p.truceTurnsLeft > 0) {
        p.truceTurnsLeft -= 1;
        if (p.truceTurnsLeft === 0) {
          p.trucePartnerId = null;
          p.truceBuffActive = false;
        }
      }
    }

    for (const p of this.players) {
      if (p.isBot) {
        this.inputs.set(p.id, this.botInput(p));
        p.ready = true;
      }
    }

    this.emitState();
    this.timer = setTimeout(() => this.resolveTurn(), PLANNING_SECONDS * 1000);
  }

  private botInput(bot: PlayerState): PlayerTurnInput {
    if (this.bossPlan.active && Math.random() < 0.45) {
      return { mode: 'pretend_work', moveTo: { x: bot.x, y: bot.y }, weapon: 'paper', aimAngle: 0, aimPower: 0.5 };
    }
    const enemies = this.players.filter((p) => p.team !== bot.team && !p.ko);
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
      : Math.PI / 2;
    const weapons: WeaponId[] = ['paper', 'rubber_band'];
    if (bot.ammo.stapler > 0) weapons.push('stapler');
    if (bot.ammo.coffee > 0) weapons.push('coffee');
    return {
      mode: 'throw',
      moveTo,
      weapon: weapons[Math.floor(Math.random() * weapons.length)],
      aimAngle,
      aimPower: clamp(0.65 + Math.random() * 0.35, 0.4, 1),
    };
  }

  public submitAction(input: PlayerTurnInput): ActionSubmitResponse {
    if (this.phase !== 'planning') return { ok: false, error: 'Non è il momento di pianificare!' };
    const me = this.players.find((p) => p.id === this.humanId);
    if (!me) return { ok: false, error: 'Giocatore non trovato.' };

    this.inputs.set(me.id, {
      ...input,
      moveTo: input.mode === 'toilet' ? { x: me.x, y: me.y } : sanitizeMoveTarget(me, input.moveTo),
    });
    me.ready = true;
    this.emitState();
    this.resolveTurn();
    return { ok: true };
  }

  private resolveTurn() {
    if (this.phase !== 'planning') return;
    if (this.timer) clearTimeout(this.timer);
    this.phase = 'resolving';
    this.phaseEndsAt = Date.now() + RESOLVING_MS;

    const { resolution, updatedPuddles } = simulateTurn({
      turn: this.turn,
      players: this.players,
      inputs: this.inputs,
      props: this.props,
      puddles: this.puddles,
      wind: this.wind,
      bossPlan: this.bossPlan,
      scores: this.scores,
    });
    this.puddles = updatedPuddles;
    this.lastResolution = resolution;
    this.emitState();

    this.timer = setTimeout(() => {
      if (this.turn >= this.maxTurns) {
        this.phase = 'finished';
        this.phaseEndsAt = 0;
        this.winner =
          this.scores.blue > this.scores.orange
            ? 'blue'
            : this.scores.orange > this.scores.blue
              ? 'orange'
              : 'draw';
        this.emitState();
      } else {
        this.beginPlanning(this.turn + 1);
      }
    }, RESOLVING_MS);
  }

  public sendToiletMessage(toPlayerId: string, rawText: string): ActionSubmitResponse {
    const me = this.players.find((p) => p.id === this.humanId);
    const target = this.players.find((p) => p.id === toPlayerId);
    if (!me || !target) return { ok: false, error: 'Destinatario non valido.' };
    if (me.toiletMessagesLeft <= 0) me.toiletMessagesLeft = 2;
    const text = rawText.trim().slice(0, 80);
    if (!text) return { ok: false, error: 'Scrivi un messaggio!' };
    me.toiletMessagesLeft -= 1;

    const msg: ToiletMessage = {
      id: `m_${Date.now()}`,
      fromPlayerId: me.id,
      fromName: me.name,
      toPlayerId: target.id,
      text,
      timestamp: Date.now(),
    };
    for (const cb of this.msgListeners) cb(msg);

    // Fun automatic bot reply!
    if (target.isBot) {
      setTimeout(() => {
        const reply: ToiletMessage = {
          id: `r_${Date.now()}`,
          fromPlayerId: target.id,
          fromName: target.name,
          toPlayerId: me.id,
          text: 'Ricevuto! Ci vediamo in Sala Caffè ☕',
          timestamp: Date.now(),
        };
        for (const cb of this.msgListeners) cb(reply);
      }, 700);
    }
    this.emitState();
    return { ok: true };
  }

  public proposeCoffeePact(targetPlayerId: string): ActionSubmitResponse {
    const me = this.players.find((p) => p.id === this.humanId);
    const target = this.players.find((p) => p.id === targetPlayerId);
    if (!me || !target) return { ok: false, error: 'Giocatore non trovato.' };
    if (
      dist(me, COFFEE_INTERACT_CENTER) > COFFEE_INTERACT_RADIUS ||
      dist(target, COFFEE_INTERACT_CENTER) > COFFEE_INTERACT_RADIUS
    ) {
      return { ok: false, error: 'Entrambi dovete essere nella Sala Caffè!' };
    }
    me.trucePartnerId = target.id;
    me.truceTurnsLeft = 2;
    me.truceBuffActive = true;
    target.trucePartnerId = me.id;
    target.truceTurnsLeft = 2;
    target.truceBuffActive = true;
    this.scores[me.team] += 5;
    this.scores[target.team] += 5;
    this.emitState();
    return { ok: true };
  }
}
