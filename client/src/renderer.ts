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

export class OfficeRenderer {
  private ctx: CanvasRenderingContext2D;
  private bgImg: HTMLImageElement;
  private bgLoaded = false;
  private blueSprites: HTMLImageElement[] = [];
  private redSprites: HTMLImageElement[] = [];
  private bossSprite: HTMLImageElement;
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

    for (let i = 0; i < 4; i++) {
      const img = new Image();
      img.src = `./assets/sprites/blue_${i}.png`;
      this.blueSprites.push(img);
    }
    for (let i = 0; i < 3; i++) {
      const img = new Image();
      img.src = `./assets/sprites/red_${i}.png`;
      this.redSprites.push(img);
    }
    this.bossSprite = new Image();
    this.bossSprite.src = './assets/sprites/boss.png';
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

    // 5. Planning Overlays (Movement Radius + Dashed White Trajectory Arc + Target Lock!)
    const me = state.players.find((p) => p.id === myPlayerId) ?? null;
    if (state.phase === 'planning' && me && !me.ko) {
      this.drawPlanningOverlays(ctx, me, state.players, draft, state.wind, now);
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
    ctx.translate(pud.x, pud.y);
    // Organic splashed coffee puddle with droplets
    ctx.fillStyle = 'rgba(101, 52, 16, 0.62)';
    ctx.beginPath();
    ctx.ellipse(0, 0, pud.radius * 0.85, pud.radius * 0.52, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(-pud.radius * 0.5, 4, pud.radius * 0.42, pud.radius * 0.28, -0.3, 0, Math.PI * 2);
    ctx.ellipse(pud.radius * 0.55, -3, pud.radius * 0.36, pud.radius * 0.24, 0.4, 0, Math.PI * 2);
    ctx.fill();
    // Little coffee splatter droplets
    ctx.beginPath();
    ctx.arc(-pud.radius * 0.95, -5, 2.5, 0, Math.PI * 2);
    ctx.arc(pud.radius * 0.92, 6, 3, 0, Math.PI * 2);
    ctx.arc(4, pud.radius * 0.68, 2.2, 0, Math.PI * 2);
    ctx.fill();
    // Glossy amber sheen
    ctx.fillStyle = 'rgba(217, 139, 54, 0.45)';
    ctx.beginPath();
    ctx.ellipse(-4, -3, pud.radius * 0.32, pud.radius * 0.15, -0.1, 0, Math.PI * 2);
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
      // 3D stacked office paper ream with soft shadow
      ctx.fillStyle = 'rgba(15,23,42,0.28)';
      ctx.fillRect(-6, -1, 14, 10);
      this.roundRect(ctx, -7, -5, 14, 11, 1.5);
      ctx.fillStyle = '#cbd5e1';
      ctx.fill();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      this.roundRect(ctx, -7, -8, 14, 10, 1.5);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-4, -5, 8, 1.5);
      ctx.fillRect(-4, -2, 6, 1.5);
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
    players: PlayerState[],
    draft: PlanningDraft,
    wind: WindState,
    now: number
  ) {
    const moveRange = BASE_MOVE_RANGE * (me.truceBuffActive ? TRUCE_MOVE_BONUS : 1);

    if (draft.mode !== 'toilet') {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
      ctx.lineWidth = 1.6;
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

        ctx.fillStyle = 'rgba(56, 189, 248, 0.3)';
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
      // Fire-first physics: shot launches from current position (me.x, me.y) BEFORE repositioning!
      const origin = { x: me.x, y: me.y };
      const spec = WEAPONS[draft.weapon];
      const speed = spec.speed * (0.62 + 0.38 * draft.aimPower);
      let vx = Math.cos(draft.aimAngle) * speed;
      let vy = Math.sin(draft.aimAngle) * speed;
      let px = origin.x + Math.cos(draft.aimAngle) * (PLAYER_RADIUS + 4);
      let py = origin.y + Math.sin(draft.aimAngle) * (PLAYER_RADIUS + 4);
      let bouncesLeft = spec.bounces;
      let traveled = 0;
      const maxRange = spec.maxRange * (0.55 + 0.45 * draft.aimPower);
      const dt = 1 / 20;

      const pts: Vec2[] = [{ x: px, y: py }];
      let endPoint: Vec2 = { x: px, y: py };
      let lockedEnemy: PlayerState | null = null;

      for (let i = 0; i < 54; i++) {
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

        // Check live Target Lock on enemy players!
        for (const enemy of players) {
          if (enemy.team === me.team || enemy.ko || enemy.inToilet) continue;
          if (Math.hypot(px - enemy.x, py - enemy.y) < spec.radius + PLAYER_RADIUS + 4) {
            lockedEnemy = enemy;
            endPoint = { x: enemy.x, y: enemy.y };
            break;
          }
        }
        if (lockedEnemy) break;
      }

      ctx.save();
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.lineWidth = 4.6;
      ctx.setLineDash([7, 6]);
      ctx.lineDashOffset = -(now * 0.03);
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      ctx.strokeStyle = lockedEnemy ? '#4ade80' : draft.weapon === 'rubber_band' ? '#fde047' : '#ffffff';
      ctx.lineWidth = 2.8;
      ctx.stroke();

      ctx.setLineDash([]);
      if (lockedEnemy) {
        // Pulsing Target Lock Crosshair!
        const pulse = 18 + Math.sin(now * 0.015) * 3;
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(lockedEnemy.x, lockedEnemy.y - 4, pulse, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#4ade80';
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2.5;
        ctx.font = 'bold 8.5px monospace';
        ctx.textAlign = 'center';
        ctx.strokeText('🎯 COLPO!', lockedEnemy.x, lockedEnemy.y - 46);
        ctx.fillText('🎯 COLPO!', lockedEnemy.x, lockedEnemy.y - 46);
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(endPoint.x, endPoint.y, 5.2, 0, Math.PI * 2);
        ctx.fill();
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

  private drawHeart(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, color: string) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.moveTo(0, size * 0.45);
    ctx.bezierCurveTo(-size, -size * 0.15, -size * 0.85, -size, 0, -size * 0.35);
    ctx.bezierCurveTo(size * 0.85, -size, size, -size * 0.15, 0, size * 0.45);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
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
    const isBlue = p.team === 'blue';
    const bob = !ko ? Math.sin(now * 0.006 + p.avatarIndex) * 1.1 : 0;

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
      ctx.ellipse(0, 14, 19, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Ground shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.36)';
    ctx.beginPath();
    ctx.ellipse(0, 15, 13, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Draw real 16-bit PNG character sprite!
    const sprite = isBlue
      ? this.blueSprites[p.avatarIndex % this.blueSprites.length]
      : this.redSprites[p.avatarIndex % this.redSprites.length];
    const facingLeft = isMe && Math.cos(draft.aimAngle) < -0.15;

    ctx.save();
    ctx.translate(0, bob);
    if (slipped) ctx.rotate(Math.sin(now * 0.04) * 0.45);
    if (ko) ctx.globalAlpha = 0.65;
    if (facingLeft) ctx.scale(-1, 1);

    if (sprite && sprite.complete && sprite.naturalWidth > 0) {
      const targetH = 44;
      const targetW = (sprite.naturalWidth / sprite.naturalHeight) * targetH;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(sprite, -targetW / 2, -targetH + 16, targetW, targetH);
    } else {
      ctx.fillStyle = isBlue ? '#3b82f6' : '#ef4444';
      ctx.beginPath();
      ctx.arc(0, -6, 12, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // KO spinning stars
    if (ko) {
      const sAngle = now * 0.01;
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1;
      ctx.fillRect(Math.cos(sAngle) * 13 - 2, -31 + Math.sin(sAngle) * 3, 4.5, 4.5);
      ctx.fillRect(Math.cos(sAngle + Math.PI) * 13 - 2, -31 + Math.sin(sAngle + Math.PI) * 3, 4.5, 4.5);
    }

    // Equipped weapon in hand during planning
    if (isMe && !rf && !ko && draft.mode === 'throw') {
      this.drawProjectile(ctx, draft.weapon, facingLeft ? -16 : 16, -6, 0, now);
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
      this.roundRect(ctx, 11, -30, 17, 11, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(14, -25, 2, 2);
      ctx.fillRect(18, -25, 2, 2);
      ctx.fillRect(22, -25, 2, 2);
    }

    // Crisp Rounded White-Bordered Heart HP Pill (♥ 100/100)
    const hpPct = Math.max(0, hp / p.maxHp);
    const barW = 46;
    const barY = -41;
    this.roundRect(ctx, -barW / 2, barY, barW, 11.5, 5.5);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    this.roundRect(ctx, -barW / 2 + 1.5, barY + 1.5, barW - 3, 8.5, 4);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    if (hpPct > 0) {
      this.roundRect(ctx, -barW / 2 + 1.5, barY + 1.5, Math.max(6, (barW - 3) * hpPct), 8.5, 4);
      ctx.fillStyle = isBlue ? '#2563eb' : '#dc2626';
      ctx.fill();
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 7.2px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${hp}/${p.maxHp}`, 4, barY + 8.2);

    // Real pixel Heart icon on left of HP pill!
    this.drawHeart(ctx, -barW / 2 + 1.5, barY + 6.2, 5.6, isBlue ? '#38bdf8' : '#f43f5e');

    // Name tag pill below feet
    ctx.font = 'bold 7.5px monospace';
    const label = p.name.slice(0, 9);
    const tw = ctx.measureText(label).width + 8;
    this.roundRect(ctx, -tw / 2, 17, tw, 10, 3);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fill();
    ctx.fillStyle = isMe ? '#fef08a' : '#f8fafc';
    ctx.fillText(label, 0, 24.5);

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

    // Real 16-bit Boss Sprite!
    ctx.translate(boss.x, boss.y + Math.sin(now * 0.025) * 1.6);
    ctx.fillStyle = 'rgba(15,23,42,0.38)';
    ctx.beginPath();
    ctx.ellipse(0, 16, 14, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    const bossFacingRight = Math.cos(boss.angle) >= 0;
    ctx.save();
    // boss.png faces left by default, so flip horizontally when walking right
    if (bossFacingRight) ctx.scale(-1, 1);
    if (this.bossSprite && this.bossSprite.complete && this.bossSprite.naturalWidth > 0) {
      const targetH = 48;
      const targetW = (this.bossSprite.naturalWidth / this.bossSprite.naturalHeight) * targetH;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(this.bossSprite, -targetW / 2, -targetH + 17, targetW, targetH);
    }
    ctx.restore();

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
