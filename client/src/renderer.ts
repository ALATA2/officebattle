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

const AVATAR_STYLES = [
  { skin: '#f9c79b', hair: '#6b3e1e', curly: true, glasses: true, headphones: false, beard: false },
  { skin: '#f5be95', hair: '#7c3f1d', curly: false, glasses: false, headphones: false, beard: false },
  { skin: '#f2b88f', hair: '#5a3216', curly: false, glasses: false, headphones: true, beard: true },
  { skin: '#fde2c4', hair: '#b45309', curly: true, glasses: true, headphones: false, beard: false },
  { skin: '#d9986b', hair: '#1f2937', curly: false, glasses: false, headphones: false, beard: true },
  { skin: '#f7c59f', hair: '#4c1d95', curly: false, glasses: true, headphones: false, beard: false },
  { skin: '#eab389', hair: '#374151', curly: true, glasses: false, headphones: true, beard: false },
  { skin: '#fae0c8', hair: '#9a3412', curly: false, glasses: true, headphones: false, beard: false },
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
      ctx.translate((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6);
    }

    // 1. Floor, Top Wall & Architectural Entrance
    this.drawOfficeFloorAndWalls(ctx);
    this.drawSpecialRooms(ctx, now);

    // 2. Coffee Puddles
    for (const pud of state.puddles) {
      this.drawPuddle(ctx, pud);
    }

    // 3. Static 3/4 Furniture & Cubicles
    this.drawStaticObstacles(ctx, now);

    // 4. Movable Props (Plants, Swivel Chairs, Paper Stacks)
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

    // 5. Boss Planning Warning Corridor
    if (state.phase === 'planning' && state.bossPlan.active) {
      this.drawBossPlanningArrow(ctx, state.bossPlan, now);
    }

    // 6. Planning Overlays (Movement Radius + Dashed White Trajectory Arc)
    const me = state.players.find((p) => p.id === myPlayerId) ?? null;
    if (state.phase === 'planning' && me && !me.ko) {
      this.drawPlanningOverlays(ctx, me, draft, state.wind, now);
    }

    // 7. Coffee Pact Handshake & Golden Tether
    this.drawTruceTethers(ctx, state.players, replayFrame, now);

    // 8. Chibi Players sorted by Y for proper 3/4 depth overlap!
    const sortedPlayers = [...state.players].sort((a, b) => {
      const ra = replayFrame?.players.find((rp) => rp.id === a.id);
      const rb = replayFrame?.players.find((rp) => rp.id === b.id);
      return (ra ? ra.y : a.y) - (rb ? rb.y : b.y);
    });
    for (const p of sortedPlayers) {
      const rf = replayFrame?.players.find((rp) => rp.id === p.id);
      this.drawPlayer(ctx, p, rf ?? null, p.id === myPlayerId, draft, now);
    }

    // 9. Projectiles
    if (replayFrame) {
      for (const proj of replayFrame.projectiles) {
        this.drawProjectile(ctx, proj.weapon, proj.x, proj.y, proj.angle, now);
      }
    }

    // 10. Boss Patrol + Glowing Yellow Vision Cone
    if (replayFrame?.boss?.active) {
      this.drawBoss(ctx, replayFrame.boss, state.bossPlan, now);
    }

    // 11. AC Unit & Subtle Wind Streaks
    this.drawACAndWind(ctx, state.wind, now);

    // 12. Particles & Comic Floating Callouts
    this.drawParticles(ctx, now);
    this.drawFloatingTexts(ctx, now);

    ctx.restore();
  }

  private drawOfficeFloorAndWalls(ctx: CanvasRenderingContext2D) {
    // Cool 16-bit office carpet tile grid (matching Image 2!)
    const tile = 24;
    for (let y = 0; y < ARENA_H; y += tile) {
      for (let x = 0; x < ARENA_W; x += tile) {
        const even = ((x / tile + y / tile) | 0) % 2 === 0;
        ctx.fillStyle = even ? '#93a3ba' : '#8a9ab1';
        ctx.fillRect(x, y, tile, tile);
        ctx.strokeStyle = 'rgba(65, 80, 108, 0.25)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, tile, tile);
      }
    }

    // Top architectural wall (y: 0..42)
    ctx.fillStyle = '#c2cad6';
    ctx.fillRect(0, 0, ARENA_W, 42);
    ctx.fillStyle = '#9aa6b8';
    ctx.fillRect(0, 34, ARENA_W, 8);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 41, ARENA_W, 2);

    // Double Glass Entrance Doors (center top: x: 118..230)
    ctx.fillStyle = '#475569';
    ctx.fillRect(116, 4, 118, 38);
    // 4 glass panels
    for (let i = 0; i < 4; i++) {
      const gx = 120 + i * 28;
      ctx.fillStyle = '#7dd3fc';
      ctx.fillRect(gx, 8, 24, 30);
      ctx.fillStyle = 'rgba(255,255,255,0.4)';
      ctx.fillRect(gx + 3, 10, 5, 22);
      ctx.fillRect(gx + 10, 10, 2, 16);
    }
    // Door handles
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(171, 20, 2, 8);
    ctx.fillRect(177, 20, 2, 8);
    // Brown welcome mat below entrance
    ctx.fillStyle = '#9a7b5c';
    ctx.fillRect(142, 46, 66, 18);
    ctx.strokeStyle = '#5c4033';
    ctx.lineWidth = 2;
    ctx.strokeRect(142, 46, 66, 18);
    ctx.fillStyle = '#b08f6e';
    ctx.fillRect(146, 50, 58, 10);

    // Right wall office windows
    ctx.fillStyle = '#475569';
    ctx.fillRect(272, 6, 78, 24);
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(276, 9, 32, 18);
    ctx.fillRect(312, 9, 34, 18);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillRect(280, 11, 6, 14);
    ctx.fillRect(316, 11, 6, 14);

    // Outer border trim
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, ARENA_W - 4, ARENA_H - 4);

    // Decorative floor scraps (tiny crumpled paper balls & loose sheet)
    this.drawFloorScrap(ctx, 212, 338);
    this.drawFloorScrap(ctx, 134, 496);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(236, 362, 10, 7);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1;
    ctx.strokeRect(236, 362, 10, 7);
  }

  private drawFloorScrap(ctx: CanvasRenderingContext2D, x: number, y: number) {
    ctx.fillStyle = '#f1f5f9';
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  private drawSpecialRooms(ctx: CanvasRenderingContext2D, now: number) {
    // 1. TOILETTE ROOM (top-left)
    const tz = TOILET_ZONE;
    for (let y = tz.y; y < tz.y + tz.h; y += 12) {
      for (let x = tz.x; x < tz.x + tz.w; x += 12) {
        const even = (((x - tz.x) / 12 + (y - tz.y) / 12) | 0) % 2 === 0;
        ctx.fillStyle = even ? '#c7e2f8' : '#e0f2fe';
        ctx.fillRect(x, y, Math.min(12, tz.x + tz.w - x), Math.min(12, tz.y + tz.h - y));
      }
    }
    // WC wall backdrop
    ctx.fillStyle = '#93c5fd';
    ctx.fillRect(tz.x, tz.y, tz.w, 22);
    // Blue WC sign
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(tz.x + 22, tz.y + 4, 22, 14);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(tz.x + 22, tz.y + 4, 22, 14);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 8px monospace';
    ctx.fillText('WC', tz.x + 27, tz.y + 14);
    // Pixel sink on left wall
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(tz.x + 4, tz.y + 28, 12, 14);
    ctx.strokeRect(tz.x + 4, tz.y + 28, 12, 14);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(tz.x + 7, tz.y + 32, 6, 6);
    // Pixel toilet on right side
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(tz.x + 44, tz.y + 24, 16, 22);
    ctx.strokeRect(tz.x + 44, tz.y + 24, 16, 22);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(tz.x + 46, tz.y + 26, 12, 5);
    ctx.fillStyle = '#bae6fd';
    ctx.fillRect(tz.x + 48, tz.y + 34, 8, 8);

    // 2. ENCLOSED SALA CAFFÈ (middle-right)
    const cz = COFFEE_ZONE;
    for (let y = cz.y; y < cz.y + cz.h; y += 12) {
      for (let x = cz.x; x < cz.x + cz.w; x += 12) {
        const even = (((x - cz.x) / 12 + (y - cz.y) / 12) | 0) % 2 === 0;
        ctx.fillStyle = even ? '#f5e6cc' : '#ecd6b4';
        ctx.fillRect(x, y, Math.min(12, cz.x + cz.w - x), Math.min(12, cz.y + cz.h - y));
      }
    }
    // Glowing golden pact zone ring inside Sala Caffè
    ctx.save();
    ctx.strokeStyle = `rgba(217, 119, 6, ${0.42 + Math.sin(now * 0.005) * 0.2})`;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(COFFEE_INTERACT_CENTER.x, COFFEE_INTERACT_CENTER.y + 10, 32, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private drawPuddle(ctx: CanvasRenderingContext2D, pud: CoffeePuddle) {
    ctx.save();
    ctx.fillStyle = 'rgba(92, 45, 12, 0.78)';
    ctx.beginPath();
    ctx.ellipse(pud.x, pud.y, pud.radius, pud.radius * 0.72, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#451a03';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = 'rgba(180, 108, 32, 0.5)';
    ctx.beginPath();
    ctx.ellipse(pud.x - 5, pud.y - 4, pud.radius * 0.42, pud.radius * 0.25, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawStaticObstacles(ctx: CanvasRenderingContext2D, now: number) {
    for (const obs of STATIC_OBSTACLES) {
      // Soft drop shadow
      ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
      ctx.fillRect(obs.x + 3, obs.y + 5, obs.w, obs.h);

      if (obs.kind === 'meeting_table') {
        // Glass-Walled Meeting Room (RIUNIONE) matching Image 2!
        ctx.fillStyle = '#c5d7ea';
        ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
        // Glass tint + diagonal sheen
        ctx.fillStyle = 'rgba(186, 230, 253, 0.55)';
        ctx.fillRect(obs.x + 4, obs.y + 4, obs.w - 8, obs.h - 8);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.beginPath();
        ctx.moveTo(obs.x + 12, obs.y + 4);
        ctx.lineTo(obs.x + 32, obs.y + 4);
        ctx.lineTo(obs.x + 14, obs.y + obs.h - 4);
        ctx.lineTo(obs.x + 4, obs.y + obs.h - 4);
        ctx.closePath();
        ctx.fill();
        // Blue swivel chairs around round wooden table
        const cx = obs.x + obs.w / 2;
        const cy = obs.y + obs.h - 22;
        ctx.fillStyle = '#2563eb';
        ctx.fillRect(cx - 34, cy - 10, 14, 18);
        ctx.fillRect(cx + 20, cy - 10, 14, 18);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cx - 34, cy - 10, 14, 18);
        ctx.strokeRect(cx + 20, cy - 10, 14, 18);
        // Round wooden conference table
        ctx.fillStyle = '#c28547';
        ctx.beginPath();
        ctx.ellipse(cx, cy, 26, 13, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Mini plant on table
        ctx.fillStyle = '#16a34a';
        ctx.fillRect(cx - 4, cy - 6, 8, 6);
        // Sticky notes on glass wall
        ctx.fillStyle = '#fde047';
        ctx.fillRect(obs.x + 10, obs.y + 18, 9, 9);
        ctx.fillStyle = '#fda4af';
        ctx.fillRect(obs.x + 18, obs.y + 12, 8, 8);
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(obs.x + obs.w - 22, obs.y + 16, 9, 9);
        // Label RIUNIONE
        ctx.fillStyle = '#1e3a8a';
        ctx.font = 'bold 9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('RIUNIONE', cx, obs.y + 18);
        ctx.textAlign = 'left';
        // Metal glass frame
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 3;
        ctx.strokeRect(obs.x, obs.y, obs.w, obs.h);
        continue;
      }

      if (obs.kind === 'coffee_machine') {
        // Wooden Café Bar Counter + Espresso Machine + Mugs + CAFFÈ sign!
        // Cream wall sign top
        ctx.fillStyle = '#f5e6cc';
        ctx.fillRect(obs.x, obs.y, obs.w, 16);
        ctx.fillStyle = '#78350f';
        ctx.font = 'bold 9px monospace';
        ctx.fillText('CAFFÈ ☕', obs.x + 28, obs.y + 12);
        // Wooden counter bottom
        ctx.fillStyle = '#d4a373';
        ctx.fillRect(obs.x, obs.y + 16, obs.w, obs.h - 16);
        ctx.fillStyle = '#b07d4f';
        ctx.fillRect(obs.x, obs.y + obs.h - 6, obs.w, 6);
        // Espresso Machine on left of counter
        ctx.fillStyle = '#334155';
        ctx.fillRect(obs.x + 4, obs.y + 2, 18, 22);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(obs.x + 7, obs.y + 12, 12, 9);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(obs.x + 7, obs.y + 5, 4, 3);
        // Stacked white coffee mugs on counter
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(obs.x + 30, obs.y + 18, 7, 7);
        ctx.fillRect(obs.x + 40, obs.y + 18, 7, 7);
        ctx.fillRect(obs.x + 50, obs.y + 18, 7, 7);
        // Animated steam
        const puff = Math.sin(now * 0.008) * 2.5;
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillRect(obs.x + 12 + puff, obs.y - 4, 3, 3);
        ctx.fillRect(obs.x + 62 - puff, obs.y + 2, 3, 3);
      } else if (obs.kind === 'desk') {
        // 3/4 Cubicle & Wooden Desk with Monitor, Paper Stacks & Binders!
        // Cubicle gray back partition
        ctx.fillStyle = '#64748b';
        ctx.fillRect(obs.x, obs.y, obs.w, 10);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(obs.x + 2, obs.y + 2, obs.w - 4, 4);
        // Wooden desk top
        ctx.fillStyle = '#d9a066';
        ctx.fillRect(obs.x, obs.y + 8, obs.w, obs.h - 16);
        // Desk front face (3/4 depth)
        ctx.fillStyle = '#9c6638';
        ctx.fillRect(obs.x, obs.y + obs.h - 10, obs.w, 10);
        // Pixel Monitor with blue chart screen
        const mx = obs.x + Math.floor(obs.w * 0.42);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(mx, obs.y + 2, 22, 14);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(mx + 2, obs.y + 4, 18, 10);
        ctx.fillStyle = '#e0f2fe';
        ctx.fillRect(mx + 4, obs.y + 9, 3, 4);
        ctx.fillRect(mx + 9, obs.y + 6, 3, 7);
        ctx.fillRect(mx + 14, obs.y + 8, 3, 5);
        // White paper stack
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(obs.x + 6, obs.y + 10, 14, 12);
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 1;
        ctx.strokeRect(obs.x + 6, obs.y + 10, 14, 12);
        // Sticky notes on front face
        ctx.fillStyle = '#fde047';
        ctx.fillRect(obs.x + obs.w - 16, obs.y + obs.h - 8, 6, 6);
        ctx.fillStyle = '#fb923c';
        ctx.fillRect(obs.x + obs.w - 24, obs.y + obs.h - 8, 6, 6);
      } else if (obs.kind === 'printer') {
        // Chunky Office Copier + Green Recycling Bin!
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(obs.x, obs.y, obs.w, obs.h - 10);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(obs.x, obs.y + obs.h - 12, obs.w, 12);
        // Paper tray on top
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(obs.x + 6, obs.y - 4, obs.w - 12, 10);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(obs.x + 6, obs.y - 4, obs.w - 12, 10);
        // Drawers & green status LED
        ctx.fillStyle = '#475569';
        ctx.fillRect(obs.x + 5, obs.y + 16, obs.w - 10, 3);
        ctx.fillRect(obs.x + 5, obs.y + 24, obs.w - 10, 3);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(obs.x + obs.w - 9, obs.y + 8, 4, 4);
        // Cute green recycling bin beside printer
        ctx.fillStyle = '#16a34a';
        ctx.fillRect(obs.x + 6, obs.y + obs.h + 2, 16, 14);
        ctx.strokeStyle = '#0f172a';
        ctx.strokeRect(obs.x + 6, obs.y + obs.h + 2, 16, 14);
      } else {
        // Room partition walls (3/4 beveled light gray)
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(obs.x, obs.y, obs.w, obs.h);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(obs.x + 1, obs.y + 1, obs.w - 2, Math.max(2, obs.h - 4));
      }

      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.strokeRect(obs.x, obs.y, obs.w, obs.h);
    }
  }

  private drawProp(ctx: CanvasRenderingContext2D, prop: MovableProp) {
    ctx.save();
    ctx.translate(prop.x, prop.y);
    ctx.rotate(prop.angle);

    if (prop.kind === 'chair') {
      // Blue 3/4 swivel office chair
      ctx.fillStyle = 'rgba(15,23,42,0.28)';
      ctx.beginPath();
      ctx.ellipse(0, 8, 9, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-2, 3, 4, 6);
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(-8, -7, 16, 12);
      ctx.fillStyle = '#60a5fa';
      ctx.fillRect(-6, -5, 12, 4);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.strokeRect(-8, -7, 16, 12);
    } else if (prop.kind === 'plant') {
      // Lush 16-bit potted office ficus plant!
      if (prop.knocked) {
        ctx.fillStyle = '#5c3a21';
        ctx.fillRect(-13, 2, 10, 6);
      }
      ctx.fillStyle = 'rgba(15,23,42,0.25)';
      ctx.beginPath();
      ctx.ellipse(0, 9, 10, 4, 0, 0, Math.PI * 2);
      ctx.fill();
      // Beige/terracotta planter
      ctx.fillStyle = '#c28547';
      ctx.fillRect(-7, -1, 14, 10);
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.strokeRect(-7, -1, 14, 10);
      // Lush green pixel leaves
      ctx.fillStyle = '#15803d';
      ctx.beginPath();
      ctx.arc(-6, -6, 6, 0, Math.PI * 2);
      ctx.arc(6, -6, 6, 0, Math.PI * 2);
      ctx.arc(0, -10, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4ade80';
      ctx.beginPath();
      ctx.arc(-4, -8, 3.5, 0, Math.PI * 2);
      ctx.arc(4, -7, 3, 0, Math.PI * 2);
      ctx.arc(0, -11, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(-7, -6, 14, 12);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-7, -6, 14, 12);
    }

    ctx.restore();
  }

  private drawBossPlanningArrow(ctx: CanvasRenderingContext2D, bossPlan: BossPlan, now: number) {
    ctx.save();
    const alpha = 0.32 + Math.sin(now * 0.008) * 0.18;
    ctx.strokeStyle = `rgba(220, 38, 38, ${alpha})`;
    ctx.lineWidth = 18;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(bossPlan.startX, bossPlan.startY);
    ctx.lineTo(bossPlan.endX, bossPlan.endY);
    ctx.stroke();

    ctx.fillStyle = '#991b1b';
    ctx.font = 'bold 9px monospace';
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

    if (draft.mode !== 'toilet') {
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.1)';
      ctx.lineWidth = 2;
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
        ctx.lineWidth = 2.5;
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

    // Crisp dashed white trajectory arc (matching Image 2!)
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
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 5;
      ctx.setLineDash([7, 6]);
      ctx.lineDashOffset = -(now * 0.03);
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.stroke();

      ctx.strokeStyle = draft.weapon === 'rubber_band' ? '#fde047' : '#ffffff';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Target reticle starburst at end of arc
      ctx.setLineDash([]);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(endPoint.x, endPoint.y, 5.5, 0, Math.PI * 2);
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
      ctx.strokeStyle = `rgba(250, 204, 21, ${0.65 + Math.sin(now * 0.008) * 0.25})`;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Golden handshake icon floating between them!
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2 - 16 + Math.sin(now * 0.008) * 2;
      ctx.font = '14px sans-serif';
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

    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));

    if (!p.connected && !p.isBot) ctx.globalAlpha = 0.55;

    // Glowing cyan ground ring under active local player (like Image 2!)
    if (isMe && !ko) {
      ctx.save();
      ctx.strokeStyle = '#38bdf8';
      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 12, 16, 7, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Ground shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 13, 11, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (slipped) {
      ctx.rotate(Math.sin(now * 0.04) * 0.45);
    }

    // Shoes & dark trousers
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-7, 7, 6, 6);
    ctx.fillRect(1, 7, 6, 6);
    ctx.fillStyle = '#334155';
    ctx.fillRect(-6, 5, 5, 4);
    ctx.fillRect(1, 5, 5, 4);

    // Torso (3/4 chibi shirt + lanyard badge)
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-10, -5, 20, 13);
    ctx.fillStyle = shirtMain;
    ctx.fillRect(-8, -3, 16, 9);
    ctx.fillStyle = shirtShade;
    ctx.fillRect(-8, 2, 16, 4);
    // White office badge lanyard
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-1, -1, 3, 5);

    // Chibi Head (big & expressive!)
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-10, -20, 20, 17);
    ctx.fillStyle = style.skin;
    ctx.fillRect(-8, -18, 16, 13);

    // Hair (curly or sleek)
    ctx.fillStyle = style.hair;
    ctx.fillRect(-9, -21, 18, 6);
    ctx.fillRect(-10, -18, 3, 7);
    ctx.fillRect(7, -18, 3, 7);
    if (style.curly) {
      ctx.fillRect(-7, -23, 6, 3);
      ctx.fillRect(1, -23, 6, 3);
    }

    // Headphones (blue!)
    if (style.headphones) {
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(-11, -15, 3, 6);
      ctx.fillRect(8, -15, 3, 6);
    }

    // Eyes / Expression / Glasses / Beard
    if (ko) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-5, -12, 3, 2);
      ctx.fillRect(2, -12, 3, 2);
      const sAngle = now * 0.01;
      ctx.fillStyle = '#facc15';
      ctx.fillRect(Math.cos(sAngle) * 11 - 2, -25 + Math.sin(sAngle) * 3, 4, 4);
      ctx.fillRect(Math.cos(sAngle + Math.PI) * 11 - 2, -25 + Math.sin(sAngle + Math.PI) * 3, 4, 4);
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-5, -12, 2, 3);
      ctx.fillRect(3, -12, 2, 3);
      // Rosy cheeks
      ctx.fillStyle = '#f472b6';
      ctx.fillRect(-7, -9, 2, 2);
      ctx.fillRect(5, -9, 2, 2);
      if (style.glasses) {
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(-7, -13, 5, 4);
        ctx.strokeRect(2, -13, 5, 4);
      }
      if (style.beard) {
        ctx.fillStyle = style.hair;
        ctx.fillRect(-6, -8, 12, 3);
      }
    }

    // Holding weapon preview for local player
    if (isMe && !rf && !ko && draft.mode === 'throw') {
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(-12, -2, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Pretending to work laptop
    if (pretending) {
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(-8, 1, 16, 8);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-6, 2, 12, 5);
    }

    // Toilet phone icon when in WC
    if (inToilet) {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(8, -8, 5, 8);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(8, -22, 16, 11);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(8, -22, 16, 11);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(11, -17, 2, 2);
      ctx.fillRect(15, -17, 2, 2);
      ctx.fillRect(19, -17, 2, 2);
    }

    // Heart HP Pill (e.g. 💙 100/100 or ❤️ 70/100) matching Image 2!
    const hpPct = Math.max(0, hp / p.maxHp);
    const barW = 40;
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-barW / 2 - 1, -33, barW + 2, 10);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-barW / 2, -32, barW, 8);
    ctx.fillStyle = isBlue ? '#2563eb' : '#dc2626';
    ctx.fillRect(-barW / 2, -32, Math.round(barW * hpPct), 8);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 7px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${hp}/${p.maxHp}`, 2, -25.5);
    // Tiny heart on left of HP pill
    ctx.fillStyle = isBlue ? '#38bdf8' : '#fb7185';
    ctx.fillRect(-barW / 2 - 4, -32, 6, 6);

    // Name tag below feet
    ctx.font = 'bold 7.5px monospace';
    const label = p.name.slice(0, 9);
    const tw = ctx.measureText(label).width + 6;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
    ctx.fillRect(-tw / 2, 15, tw, 9);
    ctx.fillStyle = isMe ? '#fef08a' : '#f8fafc';
    ctx.fillText(label, 0, 22);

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
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-2, -2, 4, 2);
    } else if (weapon === 'rubber_band') {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 6.5, 4, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if (weapon === 'stapler') {
      ctx.fillStyle = '#ef4444';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.fillRect(-7, -4, 14, 8);
      ctx.strokeRect(-7, -4, 14, 8);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(-5, 1, 10, 2);
    } else if (weapon === 'coffee') {
      ctx.fillStyle = '#f8fafc';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.fillRect(-5, -6, 10, 12);
      ctx.strokeRect(-5, -6, 10, 12);
      ctx.fillStyle = '#92400e';
      ctx.fillRect(-4, -1, 8, 5);
    }

    ctx.restore();
  }

  private drawBoss(ctx: CanvasRenderingContext2D, boss: ReplayBossFrame, plan: BossPlan, now: number) {
    ctx.save();

    // Glowing Yellow Vision Cone (matching Image 2!)
    const rays = 24;
    ctx.beginPath();
    ctx.moveTo(boss.x, boss.y - 6);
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
      ctx.lineTo(boss.x + Math.cos(a) * r, boss.y - 6 + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = boss.alerted ? 'rgba(239, 68, 68, 0.48)' : 'rgba(253, 224, 71, 0.42)';
    ctx.fill();
    ctx.strokeStyle = boss.alerted ? '#ef4444' : '#facc15';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Boss Chibi Sprite (bald head + side hair + mustache + white shirt + red tie!)
    ctx.translate(Math.round(boss.x), Math.round(boss.y + Math.sin(now * 0.02) * 1.5));
    ctx.fillStyle = 'rgba(15,23,42,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 14, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Pants
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-7, 6, 6, 7);
    ctx.fillRect(1, 6, 6, 7);
    // White shirt + red tie
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-11, -6, 22, 14);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-9, -4, 18, 10);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(-2, -3, 4, 9);

    // Bald head + side hair tufts
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-10, -21, 20, 17);
    ctx.fillStyle = '#f5be95';
    ctx.fillRect(-8, -19, 16, 13);
    // Shine on bald head
    ctx.fillStyle = '#fde68a';
    ctx.fillRect(-4, -18, 5, 2);
    // Side hair tufts
    ctx.fillStyle = '#475569';
    ctx.fillRect(-10, -16, 3, 6);
    ctx.fillRect(7, -16, 3, 6);
    // Angry eyebrows + eyes + thick mustache!
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-6, -15, 5, 2);
    ctx.fillRect(1, -15, 5, 2);
    ctx.fillRect(-4, -12, 2, 2);
    ctx.fillRect(2, -12, 2, 2);
    ctx.fillStyle = '#3f2e21';
    ctx.fillRect(-5, -9, 10, 3);

    ctx.restore();
  }

  private drawACAndWind(ctx: CanvasRenderingContext2D, wind: WindState, now: number) {
    ctx.save();
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(AC_POSITION.x - 16, AC_POSITION.y - 10, 26, 14);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.strokeRect(AC_POSITION.x - 16, AC_POSITION.y - 10, 26, 14);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(AC_POSITION.x - 12, AC_POSITION.y - 1, 18, 3);

    const mag = Math.hypot(wind.vx, wind.vy);
    if (mag > 1) {
      const ux = wind.vx / mag;
      const uy = wind.vy / mag;
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.45)';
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
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#0f172a';
      ctx.strokeText(ft.text, ft.x, y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, y);
    }
    ctx.restore();
  }
}
