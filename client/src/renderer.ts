import {
  AC_POSITION,
  ARENA_H,
  ARENA_W,
  BASE_MOVE_RANGE,
  COFFEE_INTERACT_CENTER,
  COFFEE_INTERACT_RADIUS,
  COFFEE_ZONE,
  PLAYER_RADIUS,
  STATIC_OBSTACLES,
  TOILET_ZONE,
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

const AVATAR_PALETTES = [
  { skin: '#fbd3b0', hair: '#2d1b0e', glasses: true },
  { skin: '#f5c29b', hair: '#c2410c', glasses: false },
  { skin: '#d99b6c', hair: '#111827', glasses: false },
  { skin: '#fde2c4', hair: '#eab308', glasses: true },
  { skin: '#a86b43', hair: '#1f2937', glasses: false },
  { skin: '#f6c8a8', hair: '#7c2d12', glasses: false },
  { skin: '#e8b38b', hair: '#475569', glasses: true },
  { skin: '#f9d5b8', hair: '#9333ea', glasses: false },
];

export class OfficeRenderer {
  private ctx: CanvasRenderingContext2D;
  public floatingTexts: FloatingText[] = [];
  public particles: Particle[] = [];
  public shakeUntil = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D non supportato');
    this.ctx = context;
    this.ctx.imageSmoothingEnabled = false;
  }

  public addFloatingText(x: number, y: number, text: string, color: string) {
    this.floatingTexts.push({
      x,
      y,
      text,
      color,
      bornAt: performance.now(),
      duration: 1200,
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
        size: 2 + Math.floor(Math.random() * 3),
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
    ctx.imageSmoothingEnabled = false;

    if (now < this.shakeUntil) {
      const sx = (Math.random() - 0.5) * 6;
      const sy = (Math.random() - 0.5) * 6;
      ctx.translate(sx, sy);
    }

    // 1. Floor & Zones
    this.drawOfficeFloor(ctx, now);
    this.drawZones(ctx, now);

    // 2. Coffee Puddles
    for (const pud of state.puddles) {
      this.drawPuddle(ctx, pud);
    }

    // 3. Static Obstacles (Desks, Dividers, Meeting Table, Printer, Coffee Machine, WC Walls)
    this.drawStaticObstacles(ctx, now);

    // 4. Movable Props (Chairs, Plants, Paper Stacks)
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

    // 5. Boss planning warning path (during planning phase)
    if (state.phase === 'planning' && state.bossPlan.active) {
      this.drawBossPlanningArrow(ctx, state.bossPlan, now);
    }

    // 6. Planning overlays for local player
    const me = state.players.find((p) => p.id === myPlayerId) ?? null;
    if (state.phase === 'planning' && me && !me.ko) {
      this.drawPlanningOverlays(ctx, me, draft, state.wind, now);
    }

    // 7. Truce tether between paired players
    this.drawTruceTethers(ctx, state.players, replayFrame, now);

    // 8. Players
    for (const p of state.players) {
      const rf = replayFrame?.players.find((rp) => rp.id === p.id);
      this.drawPlayer(ctx, p, rf ?? null, p.id === myPlayerId, now);
    }

    // 9. Projectiles (during resolution replay)
    if (replayFrame) {
      for (const proj of replayFrame.projectiles) {
        this.drawProjectile(ctx, proj.weapon, proj.x, proj.y, proj.angle, now);
      }
    }

    // 10. Boss (during resolution replay)
    if (replayFrame?.boss?.active) {
      this.drawBoss(ctx, replayFrame.boss, state.bossPlan);
    }

    // 11. AC Unit & Wind Gust Particles
    this.drawACAndWind(ctx, state.wind, now);

    // 12. Particles & Comic Floating Callouts
    this.drawParticles(ctx, now);
    this.drawFloatingTexts(ctx, now);

    ctx.restore();
  }

  private drawOfficeFloor(ctx: CanvasRenderingContext2D, _now: number) {
    // Outer wall frame
    ctx.fillStyle = '#2c2640';
    ctx.fillRect(0, 0, ARENA_W, ARENA_H);

    // Inner tiled office floor
    const tile = 24;
    for (let y = 12; y < ARENA_H - 12; y += tile) {
      for (let x = 12; x < ARENA_W - 12; x += tile) {
        const even = ((x / tile + y / tile) | 0) % 2 === 0;
        ctx.fillStyle = even ? '#e6dec8' : '#dcd3ba';
        ctx.fillRect(x, y, Math.min(tile, ARENA_W - 12 - x), Math.min(tile, ARENA_H - 12 - y));
      }
    }

    // Team territory subtle carpet strips
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.fillRect(88, 16, ARENA_W - 104, 78);
    ctx.fillStyle = 'rgba(251, 146, 60, 0.14)';
    ctx.fillRect(16, ARENA_H - 96, ARENA_W - 32, 80);

    // Inner wall border
    ctx.strokeStyle = '#181426';
    ctx.lineWidth = 4;
    ctx.strokeRect(12, 12, ARENA_W - 24, ARENA_H - 24);
  }

  private drawZones(ctx: CanvasRenderingContext2D, now: number) {
    // TOILETTE ZONE (top-left)
    const tz = TOILET_ZONE;
    for (let y = tz.y; y < tz.y + tz.h; y += 12) {
      for (let x = tz.x; x < tz.x + tz.w; x += 12) {
        const even = (((x - tz.x) / 12 + (y - tz.y) / 12) | 0) % 2 === 0;
        ctx.fillStyle = even ? '#bae6fd' : '#e0f2fe';
        ctx.fillRect(x, y, Math.min(12, tz.x + tz.w - x), Math.min(12, tz.y + tz.h - y));
      }
    }
    // Pixel toilet bowl in corner
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(20, 20, 16, 20);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, 16, 20);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillRect(24, 28, 8, 8);
    // Label WC
    ctx.fillStyle = '#0369a1';
    ctx.font = 'bold 9px monospace';
    ctx.fillText('WC 📱', 42, 32);

    // COFFEE ROOM (SALA CAFFÈ - enclosed room on middle-left)
    const cz = COFFEE_ZONE;
    for (let y = cz.y; y < cz.y + cz.h; y += 12) {
      for (let x = cz.x; x < cz.x + cz.w; x += 12) {
        const even = (((x - cz.x) / 12 + (y - cz.y) / 12) | 0) % 2 === 0;
        ctx.fillStyle = even ? '#fef3c7' : '#fde68a';
        ctx.fillRect(x, y, Math.min(12, cz.x + cz.w - x), Math.min(12, cz.y + cz.h - y));
      }
    }
    // Doorway threshold on right side of Sala Caffè (x=86, y=250..290)
    ctx.fillStyle = '#d97706';
    ctx.fillRect(86, 250, 8, 40);
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(88, 252, 4, 36);

    ctx.fillStyle = '#92400e';
    ctx.font = 'bold 8px monospace';
    ctx.fillText('SALA CAFFÈ', cz.x + 14, cz.y + 12);
    ctx.fillText('☕ PATTO', cz.x + 26, cz.y + cz.h - 6);

    ctx.save();
    ctx.strokeStyle = `rgba(217, 119, 6, ${0.42 + Math.sin(now * 0.005) * 0.22})`;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(COFFEE_INTERACT_CENTER.x, COFFEE_INTERACT_CENTER.y, COFFEE_INTERACT_RADIUS - 12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawPuddle(ctx: CanvasRenderingContext2D, pud: CoffeePuddle) {
    ctx.save();
    ctx.fillStyle = 'rgba(101, 52, 16, 0.72)';
    ctx.beginPath();
    ctx.ellipse(pud.x, pud.y, pud.radius, pud.radius * 0.78, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(161, 98, 7, 0.45)';
    ctx.beginPath();
    ctx.ellipse(pud.x - 5, pud.y - 4, pud.radius * 0.45, pud.radius * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawStaticObstacles(ctx: CanvasRenderingContext2D, now: number) {
    for (const obs of STATIC_OBSTACLES) {
      // Drop shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.fillRect(obs.x + 3, obs.y + 4, obs.w, obs.h);

      if (obs.kind === 'desk') {
        ctx.fillStyle = '#a16207';
        ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
        ctx.fillStyle = '#ca8a04';
        ctx.fillRect(obs.x + 2, obs.y + 2, obs.w - 4, obs.h - 6);
        // Pixel monitor + keyboard + sticky note
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(obs.x + 10, obs.y + 5, 16, 10);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(obs.x + 12, obs.y + 7, 12, 6);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(obs.x + 12, obs.y + 18, 12, 4);
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(obs.x + obs.w - 16, obs.y + 8, 8, 8);
      } else if (obs.kind === 'divider') {
        ctx.fillStyle = '#64748b';
        ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(obs.x + 2, obs.y + 2, obs.w - 4, obs.h - 4);
      } else if (obs.kind === 'meeting_table') {
        ctx.fillStyle = '#78350f';
        ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
        ctx.fillStyle = '#92400e';
        ctx.fillRect(obs.x + 4, obs.y + 4, obs.w - 8, obs.h - 8);
        // Papers on meeting table
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(obs.x + 14, obs.y + 12, 12, 14);
        ctx.fillRect(obs.x + 56, obs.y + 16, 12, 14);
        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 8px monospace';
        ctx.fillText('RIUNIONI', obs.x + 22, obs.y + 26);
      } else if (obs.kind === 'printer') {
        ctx.fillStyle = '#475569';
        ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(obs.x + 4, obs.y + 4, obs.w - 8, obs.h - 10);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(obs.x + 10, obs.y + 2, 18, 8);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(obs.x + obs.w - 10, obs.y + 10, 4, 4);
        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 7px monospace';
        ctx.fillText('PRNT', obs.x + 8, obs.y + 28);
      } else if (obs.kind === 'coffee_machine') {
        ctx.fillStyle = '#3f2e21';
        ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(obs.x + 3, obs.y + 4, obs.w - 6, 14);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(obs.x + 6, obs.y + 20, obs.w - 12, 18);
        // Animated steam
        const puff = Math.sin(now * 0.008) * 3;
        ctx.fillStyle = 'rgba(255,255,255,0.65)';
        ctx.fillRect(obs.x + 12 + puff, obs.y - 5, 4, 4);
        ctx.fillRect(obs.x + 16 - puff, obs.y - 10, 3, 3);
      } else {
        ctx.fillStyle = '#334155';
        ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
      }

      ctx.strokeStyle = '#181426';
      ctx.lineWidth = 2;
      ctx.strokeRect(obs.x, obs.y, obs.w, obs.h);
    }
  }

  private drawProp(ctx: CanvasRenderingContext2D, prop: MovableProp) {
    ctx.save();
    ctx.translate(prop.x, prop.y);
    ctx.rotate(prop.angle);

    if (prop.kind === 'chair') {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath();
      ctx.arc(2, 3, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = prop.knocked ? '#475569' : '#334155';
      ctx.fillRect(-7, -7, 14, 14);
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-8, -9, 16, 4);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-7, -7, 14, 14);
    } else if (prop.kind === 'plant') {
      if (prop.knocked) {
        // Spilled dirt
        ctx.fillStyle = '#5c3a21';
        ctx.fillRect(-12, -3, 10, 7);
      }
      ctx.fillStyle = '#b45309';
      ctx.fillRect(-6, -6, 12, 12);
      ctx.fillStyle = '#16a34a';
      ctx.fillRect(-9, -4, 7, 7);
      ctx.fillRect(2, -5, 7, 7);
      ctx.fillRect(-4, -10, 8, 7);
      ctx.fillStyle = '#4ade80';
      ctx.fillRect(-3, -4, 6, 6);
    } else {
      // Paper stack
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-7, -6, 14, 12);
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1;
      ctx.strokeRect(-7, -6, 14, 12);
      if (prop.knocked) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(5, -9, 7, 6);
        ctx.fillRect(-11, 4, 7, 5);
      }
    }

    ctx.restore();
  }

  private drawBossPlanningArrow(ctx: CanvasRenderingContext2D, bossPlan: BossPlan, now: number) {
    ctx.save();
    const alpha = 0.35 + Math.sin(now * 0.008) * 0.2;
    ctx.strokeStyle = `rgba(239, 68, 68, ${alpha})`;
    ctx.lineWidth = 16;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(bossPlan.startX, bossPlan.startY);
    ctx.lineTo(bossPlan.endX, bossPlan.endY);
    ctx.stroke();

    ctx.fillStyle = '#ef4444';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('👔 CORRIDOIO DEL CAPO 👔', ARENA_W / 2, bossPlan.startY - 12);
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

    // 1. Movement radius circle around current position
    if (draft.mode !== 'toilet') {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(me.x, me.y, moveRange, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Dotted path to moveTo + ghost
      const moved = Math.hypot(draft.moveTo.x - me.x, draft.moveTo.y - me.y) > 4;
      if (moved) {
        ctx.save();
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(me.x, me.y);
        ctx.lineTo(draft.moveTo.x, draft.moveTo.y);
        ctx.stroke();

        ctx.fillStyle = 'rgba(250, 204, 21, 0.35)';
        ctx.beginPath();
        ctx.arc(draft.moveTo.x, draft.moveTo.y, PLAYER_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#facc15';
        ctx.setLineDash([]);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 2. Trajectory preview if throwing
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

      ctx.save();
      for (let i = 0; i < 32; i++) {
        vx += wind.vx * spec.windFactor * dt * 2.2;
        vy += wind.vy * spec.windFactor * dt * 2.2;
        const nx = px + vx * dt;
        const ny = py + vy * dt;
        traveled += Math.hypot(nx - px, ny - py);
        if (traveled > maxRange) break;

        let hitX = nx < 12 + spec.radius || nx > ARENA_W - 12 - spec.radius;
        let hitY = ny < 12 + spec.radius || ny > ARENA_H - 12 - spec.radius;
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
            ctx.fillStyle = '#facc15';
            ctx.beginPath();
            ctx.arc(px, py, 4, 0, Math.PI * 2);
            ctx.fill();
            continue;
          } else {
            ctx.fillStyle = '#ef4444';
            ctx.fillRect(px - 3, py - 3, 6, 6);
            break;
          }
        }

        px = nx;
        py = ny;

        if (i % 2 === 0) {
          const pulse = 0.45 + 0.5 * (1 - i / 32);
          ctx.fillStyle = draft.weapon === 'rubber_band' ? `rgba(250, 204, 21, ${pulse})` : `rgba(255, 255, 255, ${pulse})`;
          ctx.beginPath();
          ctx.arc(px, py, draft.isDraggingAim ? 3.2 : 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Power ring around origin while dragging
      if (draft.isDraggingAim) {
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(origin.x, origin.y, 18 + Math.sin(now * 0.02) * 2, 0, Math.PI * 2 * draft.aimPower);
        ctx.stroke();
      }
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
      ctx.strokeStyle = `rgba(251, 191, 36, ${0.55 + Math.sin(now * 0.008) * 0.25})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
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
    now: number
  ) {
    const x = rf ? rf.x : p.x;
    const y = rf ? rf.y : p.y;
    const hp = rf ? rf.hp : p.hp;
    const ko = rf ? rf.ko : p.ko;
    const pretending = rf ? rf.pretendingWork : p.pretendingWork;
    const inToilet = rf ? rf.inToilet : p.inToilet;
    const slipped = rf ? rf.slipped : false;
    const palette = AVATAR_PALETTES[p.avatarIndex % AVATAR_PALETTES.length];
    const teamColor = p.team === 'blue' ? '#0284c7' : '#ea580c';
    const teamLight = p.team === 'blue' ? '#38bdf8' : '#fb923c';

    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));

    if (!p.connected && !p.isBot) {
      ctx.globalAlpha = 0.5;
    }

    // Highlight ring for local player
    if (isMe) {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_RADIUS + 3, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Truce golden halo
    if (p.truceTurnsLeft > 0) {
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_RADIUS + 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Shadow
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.ellipse(0, 10, 10, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (slipped) {
      ctx.rotate(Math.sin(now * 0.04) * 0.45);
    }

    // Body (shirt)
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-10, -4, 20, 15);
    ctx.fillStyle = teamColor;
    ctx.fillRect(-8, -2, 16, 11);
    ctx.fillStyle = teamLight;
    ctx.fillRect(-6, -2, 12, 4);

    // Head
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-8, -14, 16, 13);
    ctx.fillStyle = palette.skin;
    ctx.fillRect(-6, -12, 12, 9);

    // Hair
    ctx.fillStyle = palette.hair;
    ctx.fillRect(-7, -14, 14, 4);
    ctx.fillRect(-7, -12, 2, 4);
    ctx.fillRect(5, -12, 2, 4);

    // Eyes / Expression
    if (ko) {
      // X eyes
      ctx.fillStyle = '#111';
      ctx.fillRect(-4, -9, 2, 2);
      ctx.fillRect(2, -9, 2, 2);
      // Spinning dizzy stars
      const sAngle = now * 0.01;
      ctx.fillStyle = '#facc15';
      ctx.fillRect(Math.cos(sAngle) * 10 - 2, -19 + Math.sin(sAngle) * 3, 4, 4);
      ctx.fillRect(Math.cos(sAngle + Math.PI) * 10 - 2, -19 + Math.sin(sAngle + Math.PI) * 3, 4, 4);
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-4, -9, 2, 2);
      ctx.fillRect(2, -9, 2, 2);
      if (palette.glasses) {
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1;
        ctx.strokeRect(-5, -10, 4, 4);
        ctx.strokeRect(1, -10, 4, 4);
      }
    }

    // Pretending to work laptop overlay
    if (pretending) {
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-7, 2, 14, 7);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-5, 3, 10, 4);
    }

    // In toilet badge
    if (inToilet) {
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(-10, -24, 20, 9);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 7px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('WC', 0, -17);
    }

    // Ready checkmark in planning
    if (p.ready && !rf) {
      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(10, -12, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 8px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('✓', 10, -9);
    }

    // HP Bar
    const hpPct = Math.max(0, hp / p.maxHp);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-13, -21, 26, 4);
    ctx.fillStyle = hpPct > 0.5 ? '#4ade80' : hpPct > 0.25 ? '#facc15' : '#ef4444';
    ctx.fillRect(-12, -20, Math.round(24 * hpPct), 2);

    // Name tag
    ctx.font = 'bold 8px monospace';
    ctx.textAlign = 'center';
    const label = p.name.slice(0, 9);
    const tw = ctx.measureText(label).width + 6;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
    ctx.fillRect(-tw / 2, 13, tw, 10);
    ctx.fillStyle = isMe ? '#fef08a' : '#f8fafc';
    ctx.fillText(label, 0, 21);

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
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-2, -2, 3, 2);
    } else if (weapon === 'rubber_band') {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 6, 3.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (weapon === 'stapler') {
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1.5;
      ctx.fillRect(-7, -4, 14, 8);
      ctx.strokeRect(-7, -4, 14, 8);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-5, 1, 10, 2);
    } else if (weapon === 'coffee') {
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.5;
      ctx.fillRect(-5, -6, 10, 12);
      ctx.strokeRect(-5, -6, 10, 12);
      ctx.fillStyle = '#78350f';
      ctx.fillRect(-4, -5, 8, 4);
    }

    ctx.restore();
  }

  private drawBoss(ctx: CanvasRenderingContext2D, boss: ReplayBossFrame, plan: BossPlan) {
    ctx.save();

    // Raycasted Vision Cone polygon
    const rays = 24;
    ctx.beginPath();
    ctx.moveTo(boss.x, boss.y);
    for (let i = 0; i <= rays; i++) {
      const a = boss.angle - plan.visionHalfAngle + (plan.visionHalfAngle * 2 * i) / rays;
      // Binary-step ray length until blocked by obstacle
      let r = plan.visionRange;
      for (let step = 16; step <= plan.visionRange; step += 12) {
        const tx = boss.x + Math.cos(a) * step;
        const ty = boss.y + Math.sin(a) * step;
        if (!hasLineOfSight({ x: boss.x, y: boss.y }, { x: tx, y: ty })) {
          r = step - 6;
          break;
        }
      }
      ctx.lineTo(boss.x + Math.cos(a) * r, boss.y + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = boss.alerted ? 'rgba(239, 68, 68, 0.42)' : 'rgba(250, 204, 21, 0.28)';
    ctx.fill();
    ctx.strokeStyle = boss.alerted ? '#ef4444' : '#eab308';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Boss sprite (dark suit + red tie + stern face)
    ctx.translate(Math.round(boss.x), Math.round(boss.y));
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 12, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Suit
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-12, -5, 24, 17);
    ctx.fillStyle = '#334155';
    ctx.fillRect(-10, -3, 20, 13);
    // White shirt + red tie
    ctx.fillStyle = '#fff';
    ctx.fillRect(-3, -3, 6, 10);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-1, -1, 2, 9);

    // Head
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-9, -17, 18, 13);
    ctx.fillStyle = '#f5c29b';
    ctx.fillRect(-7, -15, 14, 10);
    // Gray combed hair
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(-8, -17, 16, 4);
    // Angry eyebrows & eyes
    ctx.fillStyle = '#111';
    ctx.fillRect(-5, -12, 4, 1);
    ctx.fillRect(1, -12, 4, 1);
    ctx.fillRect(-4, -10, 2, 2);
    ctx.fillRect(2, -10, 2, 2);

    ctx.fillStyle = '#ef4444';
    ctx.font = 'bold 8px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(boss.alerted ? 'CAPO!!' : 'CAPO', 0, -20);

    ctx.restore();
  }

  private drawACAndWind(ctx: CanvasRenderingContext2D, wind: WindState, now: number) {
    // AC unit on top-right wall
    ctx.save();
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(AC_POSITION.x - 24, AC_POSITION.y - 16, 26, 16);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(AC_POSITION.x - 24, AC_POSITION.y - 16, 26, 16);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(AC_POSITION.x - 20, AC_POSITION.y - 6, 18, 3);

    // Subtle animated wind streaks across arena so wind direction is always visible
    const mag = Math.hypot(wind.vx, wind.vy);
    if (mag > 1) {
      const ux = wind.vx / mag;
      const uy = wind.vy / mag;
      ctx.strokeStyle = 'rgba(125, 211, 252, 0.34)';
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
      const alpha = 1 - (now - pt.bornAt) / pt.duration;
      ctx.fillStyle = pt.color;
      ctx.globalAlpha = Math.max(0, alpha);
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
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#000';
      ctx.strokeText(ft.text, ft.x, y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, y);
    }
    ctx.restore();
  }
}
