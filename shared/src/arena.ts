import type { MovableProp, StaticObstacle, Vec2, WeaponId, WeaponSpec, ZoneRect } from './types.js';

export const APP_NAME = 'Office Battle';
export const APP_VERSION = '0010';

export const ARENA_W = 360;
export const ARENA_H = 540;
export const PLAYER_RADIUS = 13;
export const PLAYER_MAX_HP = 100;
export const BASE_MOVE_RANGE = 76;
export const TRUCE_MOVE_BONUS = 1.18;
export const PLANNING_SECONDS = 12;
export const RESOLVING_MS = 4000;
export const DEFAULT_MAX_TURNS = 8;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

export const TOILET_ZONE: ZoneRect = { x: 16, y: 46, w: 72, h: 132 };
export const TOILET_SPOT: Vec2 = { x: 52, y: 152 };

export const COFFEE_ZONE: ZoneRect = { x: 252, y: 160, w: 92, h: 154 };
export const COFFEE_INTERACT_CENTER: Vec2 = { x: 298, y: 266 };
export const COFFEE_INTERACT_RADIUS = 54;

export const AC_POSITION: Vec2 = { x: 320, y: 40 };

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  paper: {
    id: 'paper',
    name: 'Palla di Carta',
    shortName: 'Carta',
    description: 'Illimitata, lunga gittata, sente il vento del clima.',
    unlimited: true,
    initialAmmo: 99,
    damage: 34,
    speed: 315,
    maxRange: 440,
    radius: 6,
    bounces: 0,
    windFactor: 1.15,
    propPush: 18,
    hitPoints: 10,
    bounceBonus: 0,
  },
  rubber_band: {
    id: 'rubber_band',
    name: 'Elastico',
    shortName: 'Elastico',
    description: 'Super veloce e rimbalza fino a 3 volte! Bonus rimbalzo.',
    unlimited: true,
    initialAmmo: 99,
    damage: 30,
    speed: 375,
    maxRange: 560,
    radius: 5,
    bounces: 3,
    windFactor: 0.45,
    propPush: 12,
    hitPoints: 12,
    bounceBonus: 12,
  },
  stapler: {
    id: 'stapler',
    name: 'Cucitrice',
    shortName: 'Cucitrice',
    description: 'Pesante (2 colpi): gran botta, quasi immune al vento.',
    unlimited: false,
    initialAmmo: 2,
    damage: 62,
    speed: 270,
    maxRange: 360,
    radius: 8,
    bounces: 0,
    windFactor: 0.22,
    propPush: 42,
    hitPoints: 20,
    bounceBonus: 0,
  },
  coffee: {
    id: 'coffee',
    name: 'Caffè Bollente',
    shortName: 'Caffè',
    description: '2 colpi: lunga gittata, lascia una pozza scivolosa.',
    unlimited: false,
    initialAmmo: 2,
    damage: 38,
    speed: 290,
    maxRange: 390,
    radius: 7,
    bounces: 0,
    windFactor: 0.6,
    propPush: 18,
    hitPoints: 14,
    bounceBonus: 0,
    createsPuddle: true,
  },
};

export const WEAPON_ORDER: WeaponId[] = ['paper', 'rubber_band', 'stapler', 'coffee'];

export const STATIC_OBSTACLES: StaticObstacle[] = [
  // Top architectural wall (entrance + windows)
  {
    id: 'top_wall',
    kind: 'wall',
    x: 0,
    y: 0,
    w: 360,
    h: 74,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  // Toilet room walls (top-left, open doorway at x: 38..68, y: 174)
  {
    id: 'wc_wall_right',
    kind: 'toilet_wall',
    x: 84,
    y: 44,
    w: 6,
    h: 136,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'wc_wall_bottom_l',
    kind: 'toilet_wall',
    x: 16,
    y: 174,
    w: 22,
    h: 8,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'wc_wall_bottom_r',
    kind: 'toilet_wall',
    x: 70,
    y: 174,
    w: 20,
    h: 8,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  // Upper-center Glass Meeting Room (RIUNIONE)
  {
    id: 'meeting_table',
    kind: 'meeting_table',
    x: 132,
    y: 120,
    w: 118,
    h: 126,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
    label: 'RIUNIONE',
  },
  // Enclosed Coffee Room (SALA CAFFÈ - middle-right, doorway at x: 282..314, y: 310)
  {
    id: 'coffee_machine',
    kind: 'coffee_machine',
    x: 250,
    y: 156,
    w: 94,
    h: 72,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
    label: 'CAFFÈ',
  },
  {
    id: 'coffee_wall_left',
    kind: 'wall',
    x: 248,
    y: 156,
    w: 8,
    h: 160,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'coffee_wall_bot_l',
    kind: 'wall',
    x: 248,
    y: 310,
    w: 34,
    h: 8,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'coffee_wall_bot_r',
    kind: 'wall',
    x: 314,
    y: 310,
    w: 30,
    h: 8,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  // Middle-left desk & copier/printer
  {
    id: 'desk_ml',
    kind: 'desk',
    x: 18,
    y: 274,
    w: 62,
    h: 52,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'printer',
    kind: 'printer',
    x: 82,
    y: 264,
    w: 34,
    h: 50,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
    label: 'PRNT',
  },
  // Center cubicle
  {
    id: 'desk_center',
    kind: 'desk',
    x: 140,
    y: 298,
    w: 88,
    h: 94,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  // Lower-left desk & planter
  {
    id: 'desk_bl',
    kind: 'desk',
    x: 18,
    y: 374,
    w: 66,
    h: 54,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'planter_bl',
    kind: 'divider',
    x: 18,
    y: 448,
    w: 66,
    h: 28,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  // Lower-right cubicle
  {
    id: 'desk_br',
    kind: 'desk',
    x: 248,
    y: 342,
    w: 96,
    h: 96,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  // Bottom executive desk
  {
    id: 'desk_bottom',
    kind: 'desk',
    x: 176,
    y: 462,
    w: 120,
    h: 60,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
];

export function createInitialProps(): MovableProp[] {
  return [
    { id: 'stack_1', kind: 'paper_stack', x: 118, y: 220, radius: 9, knocked: false, angle: 0 },
    { id: 'stack_2', kind: 'paper_stack', x: 234, y: 268, radius: 9, knocked: false, angle: 0 },
    { id: 'stack_3', kind: 'paper_stack', x: 158, y: 418, radius: 9, knocked: false, angle: 0 },
  ];
}

// Players start right at their own office desks, then the battle escalates across the office!
export const BLUE_SPAWNS: Vec2[] = [
  { x: 56, y: 342 },  // Middle-left computer desk chair
  { x: 184, y: 280 }, // Center cubicle desk
  { x: 100, y: 410 }, // Lower-left computer desk
  { x: 302, y: 106 }, // Upper-right window desk area
];

export const ORANGE_SPAWNS: Vec2[] = [
  { x: 234, y: 446 }, // Bottom executive desk
  { x: 220, y: 418 }, // Lower-right cubicle desk
  { x: 158, y: 486 }, // Bottom-left executive chair
  { x: 112, y: 102 }, // Upper-left hallway
];

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function circleIntersectsRect(
  cx: number,
  cy: number,
  r: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): boolean {
  const closestX = clamp(cx, rx, rx + rw);
  const closestY = clamp(cy, ry, ry + rh);
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy < r * r;
}

export function isPositionWalkable(x: number, y: number, radius = PLAYER_RADIUS): boolean {
  if (x < 12 + radius || x > ARENA_W - 12 - radius || y < 12 + radius || y > ARENA_H - 12 - radius) {
    return false;
  }
  for (const obs of STATIC_OBSTACLES) {
    if (!obs.blocksMovement) continue;
    if (circleIntersectsRect(x, y, radius, obs.x, obs.y, obs.w, obs.h)) {
      return false;
    }
  }
  return true;
}

export function segmentIntersectsRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): boolean {
  // Liang-Barsky line clipping
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - rx, rx + rw - x1, y1 - ry, ry + rh - y1];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-8) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}

export function hasLineOfSight(a: Vec2, b: Vec2): boolean {
  for (const obs of STATIC_OBSTACLES) {
    if (!obs.blocksBossSight) continue;
    if (segmentIntersectsRect(a.x, a.y, b.x, b.y, obs.x, obs.y, obs.w, obs.h)) {
      return false;
    }
  }
  return true;
}
