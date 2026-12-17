import {
  ARENA_H,
  ARENA_W,
  BASE_MOVE_RANGE,
  COFFEE_INTERACT_CENTER,
  PLAYER_RADIUS,
  STATIC_OBSTACLES,
  TRUCE_MOVE_BONUS,
  WEAPONS,
  circleIntersectsRect,
  hasLineOfSight,
  type ActionMode,
  type BossPlan,
  type CoffeePuddle,
  type MovableProp,
  type PlayerState,
  type ReplayBossFrame,
  type ReplayFrame,
  type RoomStateSnapshot,
  type Vec2,
  type WeaponId,
  type WindState,
} from '@office-mayhem/shared';

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  bornAt: number;
  duration: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  bornAt: number;
  duration: number;
}

export interface PlanningDraft {
  mode: ActionMode;
  moveTo: Vec2;
  weapon: WeaponId;
  aimAngle: number;
  aimPower: number;
  isDraggingAim: boolean;
}

const AVATAR_STYLES = [
  { skin: '#fbcaa0', skinShade: '#e3a576', hair: '#6b3a19', hairHi: '#9a5828', curly: true, bun: false, glasses: true, headphones: false, beard: false },
  { skin: '#f8c398', skinShade: '#de9d6e', hair: '#7c3f1d', hairHi: '#a95c30', curly: false, bun: true, glasses: false, headphones: false, beard: false },
  { skin: '#f3b78b', skinShade: '#d49263', hair: '#4a2a14', hairHi: '#784623', curly: false, bun: false, glasses: false, headphones: true, beard: true },
  { skin: '#fde2c4', skinShade: '#e5be96', hair: '#9a3412', hairHi: '#c2410c', curly: true, bun: false, glasses: true, headphones: false, beard: false },
  { skin: '#d9986b', skinShade: '#b5744a', hair: '#1f2937', hairHi: '#4b5563', curly: false, bun: false, glasses: false, headphones: false, beard: true },
  { skin: '#f9c8a2', skinShade: '#df9f72', hair: '#581c87', hairHi: '#9333ea', curly: false, bun: true, glasses: true, headphones: false, beard: false },
  { skin: '#eab389', skinShade: '#c68a5e', hair: '#374151', hairHi: '#6b7280', curly: true, bun: false, glasses: false, headphones: true, beard: false },
  { skin: '#fae0c8', skinShade: '#dfb897', hair: '#b45309', hairHi: '#d97706', curly: false, bun: true, glasses: true, headphones: false, beard: false },
];

export class OfficeRenderer {
  private ctx: CanvasRenderingContext2D;
  private bgImg: HTMLImageElement;
  private bgLoaded = false;
  public floatingTexts: FloatingText[] = [];
  public particles: Particle[] = [];
  public shakeUntil = 0;

  constructor(private canvas: HTMLCanvasElement) {
    // 2x HiDPI backing resolution (720x1080) for crisp 16-bit sprites & UI
    this.canvas.width = ARENA_W * 2;
    this.canvas.height = ARENA_H * 2;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D non supportato');
    this.ctx = context;

    this.bgImg = new Image();
    this.bgImg.onload = () => {
      this.bgLoaded = true;
    };
    this.bgImg.src = './assets/office-bg.jpg';
  }

  public addFloatingText(x: number, y: number, text: string, color: string) {
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      bornAt: performance.now(),
      duration: 1250,
    });
  }

  public burstParticles(x: number, y: number, color: string, count = 10) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 25 + Math.random() * 55;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        color,
        size: 2.5 + Math.random() * 2.5,
        bornAt: now,
        duration: 450 + Math.random() * 250,
      });
    }
  }

  public triggerShake(ms = 220) {
    this.shakeUntil = performance.now() + ms;
  }

  public render(
    state: RoomStateSnapshot,
    myPlayerId: string | null,
    draft: PlanningDraft,
    replayFrame: ReplayFrame | null,
    now: number
  ) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(2, 2);

    if (now < this.shakeUntil) {
      ctx.translate((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5);
    }

    // 1. 16-bit Illustrated Pixel-Art Office Background!
    if (this.bgLoaded) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.bgImg, 0, 0, ARENA_W, ARENA_H);
    } else {
      ctx.fillStyle = '#8fa0b8';
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    }

    // Subtle glowing Coffee Pact marker inside Sala Caffè
    ctx.save();
    ctx.strokeStyle = `rgba(245, 158, 11, ${0.42 + Math.sin(now * 0.005) * 0.22})`;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(COFFEE_INTERACT_CENTER.x, COFFEE_INTERACT_CENTER.y, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 2. Coffee Puddles
    for (const pud of state.puddles) {
      this.drawPuddle(ctx, pud);
    }

    // 3. Movable Props (knockable chairs, plants, paper stacks)
    const propFrames = replayFrame ? replayFrame.props : null;
    for (const prop of state.props) {
      const pf = propFrames?.find((p) => p.id === prop.id);
      this.drawProp(ctx, {
        ...prop,
        x: pf ? pf.x : prop.x,
        y: pf ? pf.y : prop.y,
        knocked: pf ? pf.knocked : prop.knocked,
        angle: pf ? pf.angle : prop.angle,
      });
    }

    // 4. Boss Planning Warning Corridor
    if (state.phase === 'planning' && state.bossPlan.active) {
      this.drawBossPlanningArrow(ctx, state.bossPlan, now);
    }

    // 5. Planning Overlays (Movement Radius + Dashed White Trajectory Arc)
    const me = state.players.find((p) => p.id === myPlayerId) ?? null;
    if (state.phase === 'planning' && me && !me.ko) {
      this.drawPlanningOverlays(ctx, me, draft, state.wind, now);
    }

    // 6. Coffee Pact Handshake & Golden Tether
    this.drawTruceTethers(ctx, state.players, replayFrame, now);

    // 7. Chibi Players sorted by Y for true 3/4 depth!
    const sortedPlayers = [...state.players].sort((a, b) => {
      const ra = replayFrame?.players.find((rp) => rp.id === a.id);
      const rb = replayFrame?.players.find((rp) => rp.id === b.id);
      return (ra ? ra.y : a.y) - (rb ? rb.y : b.y);
    });
    for (const p of sortedPlayers) {
      const rf = replayFrame?.players.find((rp) => rp.id === p.id);
      this.drawPlayer(ctx, p, rf ?? null, p.id === myPlayerId, draft, now);
    }

    // 8. Projectiles
    if (replayFrame) {
      for (const proj of replayFrame.projectiles) {
        this.drawProjectile(ctx, proj.weapon, proj.x, proj.y, proj.angle, now);
      }
    }

    // 9. Boss Patrol + Glowing Yellow Vision Cone
    if (replayFrame?.boss?.active) {
      this.drawBoss(ctx, replayFrame.boss, state.bossPlan, now);
    }

    // 10. Animated AC Wind Streaks
    this.drawWindStreaks(ctx, state.wind, now);

    // 11. Particles & Comic Callouts
    this.drawParticles(ctx, now);
    this.drawFloatingTexts(ctx, now);

    ctx.restore();
  }

  private drawPuddle(ctx: CanvasRenderingContext2D, pud: CoffeePuddle) {
    ctx.save();
    ctx.fillStyle = 'rgba(85, 42, 12, 0.78)';
    ctx.beginPath();
    ctx.ellipse(pud.x, pud.y, pud.radius, pud.radius * 0.72, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3b1704';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = 'rgba(180, 108, 32, 0.5)';
    ctx.beginPath();
    ctx.ellipse(pud.x - 5, pud.y - 4, pud.radius * 0.42, pud.radius * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawProp(ctx: CanvasRenderingContext2D, prop: MovableProp) {
    ctx.save();
    ctx.translate(prop.x, prop.y);
    ctx.rotate(prop.angle);

    if (prop.kind === 'chair') {
      ctx.fillStyle = 'rgba(15,23,42,0.32)';
      ctx.beginPath();
      ctx.ellipse(0, 8, 9, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-2, 3, 4, 6);
      // Rounded blue swivel chair
      this.roundRect(ctx, -8, -7, 16, 12, 4);
      ctx.fillStyle = '#2563eb';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#60a5fa';
      ctx.fillRect(-5, -5, 10, 4);
    } else if (prop.kind === 'plant') {
      if (prop.knocked) {
        ctx.fillStyle = '#5c3a21';
        ctx.beginPath();
        ctx.ellipse(-10, 5, 6, 3.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(15,23,42,0.3)';
      ctx.beginPath();
      ctx.ellipse(0, 9, 10, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      this.roundRect(ctx, -7, -1, 14, 10, 2);
      ctx.fillStyle = '#c27841';
      ctx.fill();
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.arc(-5, -6, 6, 0, Math.PI * 2);
      ctx.arc(5, -6, 6, 0, Math.PI * 2);
      ctx.arc(0, -10, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(-4, -8, 3, 0, Math.PI * 2);
      ctx.arc(3, -8, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      this.roundRect(ctx, -7, -6, 14, 12, 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-5, -2, 10, 2);
      ctx.fillRect(-5, 2, 7, 2);
    }

    ctx.restore();
  }

  private drawBossPlanningArrow(ctx: CanvasRenderingContext2D, bossPlan: BossPlan, now: number) {
    ctx.save();
    const alpha = 0.34 + Math.sin(now * 0.008) * 0.18;
    ctx.strokeStyle = `rgba(220, 38, 38, ${alpha})`;
    ctx.lineWidth = 18;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(bossPlan.startX, bossPlan.startY);
    ctx.lineTo(bossPlan.endX, bossPlan.endY);
    ctx.stroke();

    ctx.fillStyle = '#fef08a';
    ctx.strokeStyle = '#7f1d1d';
    ctx.lineWidth = 3;
    ctx.font = 'bold 9.5px monospace';
    ctx.textAlign = 'center';
    ctx.strokeText('👔 CORRIDOIO DEL CAPO 👔', ARENA_W / 2, bossPlan.startY - 11);
    ctx.fillText('👔 CORRIDOIO DEL CAPO 👔', ARENA_W / 2, bossPlan.startY - 11);
    ctx.restore();
  }

  private drawPlanningOverlays(
    ctx: CanvasRenderingContext2D,
    me: PlayerState,
    draft: PlanningDraft,
    wind: WindState,
    now: number
  ) {
    const moveRange = BASE_MOVE_RANGE * (me.truceBuffActive ? TRUCE_MOVE_BONUS : 1);

    if (draft.mode !== 'toilet') {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(me.x, me.y, moveRange, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      const moved = Math.hypot(draft.moveTo.x - me.x, draft.moveTo.y - me.y) > 4;
      if (moved) {
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(me.x, me.y);
        ctx.lineTo(draft.moveTo.x, draft.moveTo.y);
        ctx.stroke();

        ctx.fillStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.beginPath();
        ctx.arc(draft.moveTo.x, draft.moveTo.y, PLAYER_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#e0f2fe';
        ctx.setLineDash([]);
        ctx.stroke();
        ctx.restore();
      }
    }

    if (draft.mode === 'throw') {
      const origin = draft.moveTo;
      const spec = WEAPONS[draft.weapon];
      const speed = spec.speed * (0.55 + 0.45 * draft.aimPower);
      let vx = Math.cos(draft.aimAngle) * speed;
      let vy = Math.sin(draft.aimAngle) * speed;
      let px = origin.x + Math.cos(draft.aimAngle) * (PLAYER_RADIUS + 4);
      let py = origin.y + Math.sin(draft.aimAngle) * (PLAYER_RADIUS + 4);
      let bouncesLeft = spec.bounces;
      let traveled = 0;
      const maxRange = spec.maxRange * (0.45 + 0.55 * draft.aimPower);
      const dt = 1 / 20;

      const pts: Vec2[] = [{ x: px, y: py }];
      let endPoint: Vec2 = { x: px, y: py };

      for (let i = 0; i < 34; i++) {
        vx += wind.vx * spec.windFactor * dt * 2.2;
        vy += wind.vy * spec.windFactor * dt * 2.2;
        const nx = px + vx * dt;
        const ny = py + vy * dt;
        traveled += Math.hypot(nx - px, ny - py);
        if (traveled > maxRange) break;

        let hitX = nx < 14 + spec.radius || nx > ARENA_W - 14 - spec.radius;
        let hitY = ny < 14 + spec.radius || ny > ARENA_H - 14 - spec.radius;
        for (const obs of STATIC_OBSTACLES) {
          if (!obs.blocksProjectiles) continue;
          if (circleIntersectsRect(nx, ny, spec.radius, obs.x, obs.y, obs.w, obs.h)) {
            if (circleIntersectsRect(nx, py, spec.radius, obs.x, obs.y, obs.w, obs.h)) hitX = true;
            if (circleIntersectsRect(px, ny, spec.radius, obs.x, obs.y, obs.w, obs.h)) hitY = true;
            if (!hitX && !hitY) {
              hitX = true;
              hitY = true;
            }
            break;
          }
        }

        if (hitX || hitY) {
          if (bouncesLeft > 0) {
            bouncesLeft--;
            if (hitX) vx = -vx * 0.92;
            if (hitY) vy = -vy * 0.92;
            pts.push({ x: px, y: py });
            continue;
          } else {
            endPoint = { x: px, y: py };
            break;
          }
        }

        px = nx;
        py = ny;
        endPoint = { x: px, y: py };
        pts.push({ x: px, y: py });
      }

      ctx.save();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.7)';
      ctx.lineWidth = 4.6;
      ctx.setLineDash([7, 6]);
      ctx.lineDashOffset = -(now * 0.03);
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      ctx.strokeStyle = draft.weapon === 'rubber_band' ? '#fde047' : '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Impact paper-starburst reticle
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(endPoint.x, endPoint.y, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawTruceTethers(
    ctx: CanvasRenderingContext2D,
    players: PlayerState[],
    replayFrame: ReplayFrame | null,
    now: number
  ) {
    const drawn = new Set<string>();
    for (const p of players) {
      if (!p.trucePartnerId || p.truceTurnsLeft <= 0) continue;
      const key = [p.id, p.trucePartnerId].sort().join(':');
      if (drawn.has(key)) continue;
      drawn.add(key);

      const partner = players.find((x) => x.id === p.trucePartnerId);
      if (!partner) continue;

      const r1 = replayFrame?.players.find((rp) => rp.id === p.id);
      const r2 = replayFrame?.players.find((rp) => rp.id === partner.id);
      const x1 = r1 ? r1.x : p.x;
      const y1 = r1 ? r1.y : p.y;
      const x2 = r2 ? r2.x : partner.x;
      const y2 = r2 ? r2.y : partner.y;

      ctx.save();
      ctx.strokeStyle = `rgba(250, 204, 21, ${0.7 + Math.sin(now * 0.008) * 0.25})`;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 18 + Math.sin(now * 0.008) * 2;
      ctx.font = '15px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🤝', mx, my);
      ctx.restore();
    }
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    p: PlayerState,
    rf: {
      x: number;
      y: number;
      hp: number;
      ko: boolean;
      slipped: boolean;
      pretendingWork: boolean;
      inToilet: boolean;
      caughtByBoss: boolean;
    } | null,
    isMe: boolean,
    draft: PlanningDraft,
    now: number
  ) {
    const x = rf ? rf.x : p.x;
    const y = rf ? rf.y : p.y;
    const hp = rf ? rf.hp : p.hp;
    const ko = rf ? rf.ko : p.ko;
    const pretending = rf ? rf.pretendingWork : p.pretendingWork;
    const inToilet = rf ? rf.inToilet : p.inToilet;
    const slipped = rf ? rf.slipped : false;
    const style = AVATAR_STYLES[p.avatarIndex % AVATAR_STYLES.length];
    const isBlue = p.team === 'blue';
    const shirtMain = isBlue ? '#60a5fa' : '#ef4444';
    const shirtShade = isBlue ? '#2563eb' : '#b91c1c';
    const bob = !ko ? Math.sin(now * 0.006 + p.avatarIndex) * 0.8 : 0;

    ctx.save();
    ctx.translate(x, y);

    if (!p.connected && !p.isBot) ctx.globalAlpha = 0.55;

    // Glowing cyan ground ring under active local player (like Image 2!)
    if (isMe && !ko) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 12, 17, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Soft ground shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, 13, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(0, bob);
    if (slipped) {
      ctx.rotate(Math.sin(now * 0.04) * 0.45);
    }

    // Legs & Shoes (dynamic stance)
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.8;
    ctx.fillStyle = '#334155';
    this.roundRect(ctx, -8, 5, 6.5, 7, 2);
    ctx.fill();
    ctx.stroke();
    this.roundRect(ctx, 1.5, 5, 6.5, 7, 2);
    ctx.fill();
    ctx.stroke();
    // Shoes
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-8.5, 10, 7, 3);
    ctx.fillRect(1.5, 10, 7, 3);

    // Arms
    ctx.fillStyle = shirtMain;
    this.roundRect(ctx, -13.5, -3, 5, 8, 2);
    ctx.fill();
    ctx.stroke();
    this.roundRect(ctx, 8.5, -3, 5, 8, 2);
    ctx.fill();
    ctx.stroke();
    // Hands
    ctx.fillStyle = style.skin;
    ctx.beginPath();
    ctx.arc(-11, 4.5, 2.5, 0, Math.PI * 2);
    ctx.arc(11, 4.5, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Rounded Chibi Torso (shirt + collar + lanyard badge)
    this.roundRect(ctx, -9.5, -5, 19, 12, 4);
    ctx.fillStyle = shirtMain;
    ctx.fill();
    ctx.fillStyle = shirtShade;
    ctx.fillRect(-8.5, 2, 17, 4.5);
    ctx.stroke();
    // Collar + lanyard
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-3, -4.5, 6, 2.5);
    ctx.fillRect(-1.5, -2, 3, 5.5);

    // Rounded Chibi Head with 2-tone shading
    ctx.beginPath();
    ctx.arc(0, -13.5, 10.5, 0, Math.PI * 2);
    ctx.fillStyle = style.skin;
    ctx.fill();
    // Lower chin shadow
    ctx.beginPath();
    ctx.arc(0, -12.5, 9.5, 0.25, Math.PI - 0.25);
    ctx.fillStyle = style.skinShade;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -13.5, 10.5, 0, Math.PI * 2);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Lush Hair (curly puffs or bun or sleek)
    ctx.fillStyle = style.hair;
    if (style.curly) {
      ctx.beginPath();
      ctx.arc(-6, -21, 5.2, 0, Math.PI * 2);
      ctx.arc(0, -23, 5.8, 0, Math.PI * 2);
      ctx.arc(6, -21, 5.2, 0, Math.PI * 2);
      ctx.arc(-9, -16, 4, 0, Math.PI * 2);
      ctx.arc(9, -16, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Hair highlight
      ctx.fillStyle = style.hairHi;
      ctx.beginPath();
      ctx.arc(-2, -23.5, 2.4, 0, Math.PI * 2);
      ctx.arc(4, -21.5, 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(0, -16, 10.5, Math.PI * 0.95, Math.PI * 2.05);
      ctx.fill();
      ctx.stroke();
      if (style.bun) {
        ctx.beginPath();
        ctx.arc(7, -23, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = style.hairHi;
      ctx.fillRect(-5, -23, 7, 2.5);
    }

    // Blue Headphones
    if (style.headphones) {
      ctx.fillStyle = '#2563eb';
      this.roundRect(ctx, -12.5, -16.5, 3.8, 7.5, 1.5);
      ctx.fill();
      ctx.stroke();
      this.roundRect(ctx, 8.7, -16.5, 3.8, 7.5, 1.5);
      ctx.fill();
      ctx.stroke();
    }

    // Expressive Face
    if (ko) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(-5, -14.5); ctx.lineTo(-2, -11.5);
      ctx.moveTo(-2, -14.5); ctx.lineTo(-5, -11.5);
      ctx.moveTo(2, -14.5); ctx.lineTo(5, -11.5);
      ctx.moveTo(5, -14.5); ctx.lineTo(2, -11.5);
      ctx.stroke();
      const sAngle = now * 0.01;
      ctx.fillStyle = '#facc15';
      ctx.fillRect(Math.cos(sAngle) * 12 - 2, -27 + Math.sin(sAngle) * 3, 4, 4);
      ctx.fillRect(Math.cos(sAngle + Math.PI) * 12 - 2, -27 + Math.sin(sAngle + Math.PI) * 3, 4, 4);
    } else {
      // Cute dark eyes with white glint
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(-3.6, -13, 1.8, 0, Math.PI * 2);
      ctx.arc(3.6, -13, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-4.3, -14.2, 1.1, 1.1);
      ctx.fillRect(2.9, -14.2, 1.1, 1.1);
      // Rosy cheeks
      ctx.fillStyle = 'rgba(244, 114, 182, 0.55)';
      ctx.beginPath();
      ctx.arc(-6.4, -10.5, 1.6, 0, Math.PI * 2);
      ctx.arc(6.4, -10.5, 1.6, 0, Math.PI * 2);
      ctx.fill();
      // Smile
      ctx.strokeStyle = '#7c2d12';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(0, -10.2, 2.4, 0.15, Math.PI - 0.15);
      ctx.stroke();

      if (style.glasses) {
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.3;
        ctx.strokeRect(-6.5, -15.3, 5.4, 4.4);
        ctx.strokeRect(1.1, -15.3, 5.4, 4.4);
        ctx.beginPath();
        ctx.moveTo(-1.1, -13.2);
        ctx.lineTo(1.1, -13.2);
        ctx.stroke();
      }
      if (style.beard) {
        ctx.fillStyle = style.hair;
        ctx.beginPath();
        ctx.arc(0, -10.5, 7.5, 0.25, Math.PI - 0.25);
        ctx.fill();
      }
    }

    // Equipped weapon in hand during planning
    if (isMe && !rf && !ko && draft.mode === 'throw') {
      this.drawProjectile(ctx, draft.weapon, -14, -4, 0, now);
    }

    // Pretending to work laptop
    if (pretending) {
      this.roundRect(ctx, -9, 1, 18, 9, 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-7, 2.5, 14, 5.5);
    }

    // Toilet phone speech bubble
    if (inToilet) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(10, -8, 5, 8);
      this.roundRect(ctx, 10, -25, 17, 11, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(13, -20, 2, 2);
      ctx.fillRect(17, -20, 2, 2);
      ctx.fillRect(21, -20, 2, 2);
    }

    // Crisp Rounded White-Bordered Heart HP Pill (💙 100/100 or ❤️ 70/100)
    const hpPct = Math.max(0, hp / p.maxHp);
    const barW = 44;
    this.roundRect(ctx, -barW / 2, -37, barW, 11, 5);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    this.roundRect(ctx, -barW / 2 + 1.5, -35.5, barW - 3, 8, 3.5);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    if (hpPct > 0) {
      this.roundRect(ctx, -barW / 2 + 1.5, -35.5, Math.max(5, (barW - 3) * hpPct), 8, 3.5);
      ctx.fillStyle = isBlue ? '#2563eb' : '#dc2626';
      ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${hp}/${p.maxHp}`, 3.5, -29.2);

    // Heart icon on left of HP pill
    ctx.fillStyle = isBlue ? '#38bdf8' : '#f43f5e';
    ctx.beginPath();
    ctx.arc(-barW / 2 + 1, -32.5, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Name tag pill below feet
    ctx.font = 'bold 7.5px monospace';
    const label = p.name.slice(0, 9);
    const tw = ctx.measureText(label).width + 8;
    this.roundRect(ctx, -tw / 2, 15, tw, 10, 3);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fill();
    ctx.fillStyle = isMe ? '#fef08a' : '#f8fafc';
    ctx.fillText(label, 0, 22.5);

    ctx.restore();
  }

  private drawProjectile(
    ctx: CanvasRenderingContext2D,
    weapon: WeaponId,
    x: number,
    y: number,
    angle: number,
    now: number
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle + now * 0.015);

    if (weapon === 'paper') {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-3, -2); ctx.lineTo(1, 1); ctx.lineTo(3, -2);
      ctx.stroke();
    } else if (weapon === 'rubber_band') {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.5, 4, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    } else if (weapon === 'stapler') {
      this.roundRect(ctx, -7, -4, 14, 8, 2);
      ctx.fillStyle = '#ef4444';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-5, 1, 10, 2);
    } else if (weapon === 'coffee') {
      this.roundRect(ctx, -5, -6, 10, 12, 2);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#b45309';
      ctx.fillRect(-4, -1, 8, 5);
    }

    ctx.restore();
  }

  private drawBoss(ctx: CanvasRenderingContext2D, boss: ReplayBossFrame, plan: BossPlan, now: number) {
    ctx.save();

    // Glowing Yellow-Gold Vision Cone (matching Image 2!)
    const rays = 28;
    ctx.beginPath();
    ctx.moveTo(boss.x, boss.y - 8);
    for (let i = 0; i <= rays; i++) {
      const a = boss.angle - plan.visionHalfAngle + (plan.visionHalfAngle * 2 * i) / rays;
      let r = plan.visionRange;
      for (let step = 16; step <= plan.visionRange; step += 12) {
        const tx = boss.x + Math.cos(a) * step;
        const ty = boss.y + Math.sin(a) * step;
        if (!hasLineOfSight({ x: boss.x, y: boss.y }, { x: tx, y: ty })) {
          r = step - 6;
          break;
        }
      }
      ctx.lineTo(boss.x + Math.cos(a) * r, boss.y - 8 + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = boss.alerted ? 'rgba(239, 68, 68, 0.45)' : 'rgba(253, 224, 71, 0.46)';
    ctx.fill();
    ctx.strokeStyle = boss.alerted ? '#ef4444' : '#facc15';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 2x Chibi Boss (bald shiny head, side hair, angry brows, mustache, white shirt, red tie!)
    ctx.translate(boss.x, boss.y + Math.sin(now * 0.025) * 1.5);
    ctx.fillStyle = 'rgba(15,23,42,0.38)';
    ctx.beginPath();
    ctx.ellipse(0, 14, 13, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    // Striding legs
    const stride = Math.sin(now * 0.03) * 2.5;
    ctx.fillStyle = '#334155';
    this.roundRect(ctx, -7.5 + stride, 5, 6.5, 8, 2);
    ctx.fill();
    ctx.stroke();
    this.roundRect(ctx, 1 - stride, 5, 6.5, 8, 2);
    ctx.fill();
    ctx.stroke();

    // White shirt + red tie
    this.roundRect(ctx, -10.5, -6, 21, 13, 4);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-2, -4, 4, 10);

    // Bald head
    ctx.beginPath();
    ctx.arc(0, -15, 11, 0, Math.PI * 2);
    ctx.fillStyle = '#f5be95';
    ctx.fill();
    ctx.stroke();
    // Shiny bald highlight
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.ellipse(-3, -21, 4, 1.8, -0.3, 0, Math.PI * 2);
    ctx.fill();
    // Side hair tufts
    ctx.fillStyle = '#475569';
    ctx.fillRect(-11.5, -17, 3.5, 6);
    ctx.fillRect(8, -17, 3.5, 6);
    // Angry eyebrows + eyes + thick mustache
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-6, -17, 5, 2.2);
    ctx.fillRect(1, -17, 5, 2.2);
    ctx.beginPath();
    ctx.arc(-3.5, -13.5, 1.6, 0, Math.PI * 2);
    ctx.arc(3.5, -13.5, 1.6, 0, Math.PI * 2);
    ctx.fill();
    // Thick mustache
    ctx.fillStyle = '#3f2e21';
    this.roundRect(ctx, -6, -11, 12, 3.6, 1.5);
    ctx.fill();

    ctx.restore();
  }

  private drawWindStreaks(ctx: CanvasRenderingContext2D, wind: WindState, now: number) {
    const mag = Math.hypot(wind.vx, wind.vy);
    if (mag <= 1) return;
    const ux = wind.vx / mag;
    const uy = wind.vy / mag;
    ctx.save();
    ctx.strokeStyle = 'rgba(224, 242, 254, 0.42)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const phase = ((now * 0.04 + i * 95) % 420) - 30;
      const baseX = ((i * 73 + 40) % (ARENA_W - 40)) + 20;
      const baseY = ((i * 117 + 60) % (ARENA_H - 60)) + 30;
      const sx = (baseX + ux * phase + ARENA_W) % ARENA_W;
      const sy = (baseY + uy * phase + ARENA_H) % ARENA_H;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + ux * 18, sy + uy * 18);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawParticles(ctx: CanvasRenderingContext2D, now: number) {
    this.particles = this.particles.filter((pt) => now - pt.bornAt < pt.duration);
    const dt = 1 / 60;
    for (const pt of this.particles) {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, 1 - (now - pt.bornAt) / pt.duration);
      ctx.fillRect(pt.x, pt.y, pt.size, pt.size);
    }
    ctx.globalAlpha = 1;
  }

  private drawFloatingTexts(ctx: CanvasRenderingContext2D, now: number) {
    this.floatingTexts = this.floatingTexts.filter((ft) => now - ft.bornAt < ft.duration);
    ctx.save();
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    for (const ft of this.floatingTexts) {
      const t = (now - ft.bornAt) / ft.duration;
      const y = ft.y - t * 26;
      ctx.globalAlpha = Math.max(0, 1 - t * t);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#0f172a';
      ctx.strokeText(ft.text, ft.x, y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, y);
    }
    ctx.restore();
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
