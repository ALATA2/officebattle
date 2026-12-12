import type { MovableProp, StaticObstacle, Vec2, WeaponId, WeaponSpec, ZoneRect } from './types.js';

export const APP_NAME = 'Office Battle';
export const APP_VERSION = '0004';

export const ARENA_W = 360;
export const ARENA_H = 540;
export const PLAYER_RADIUS = 13;
export const PLAYER_MAX_HP = 100;
export const BASE_MOVE_RANGE = 76;
export const TRUCE_MOVE_BONUS = 1.18;
export const PLANNING_SECONDS = 12;
export const RESOLVING_MS = 3800;
export const DEFAULT_MAX_TURNS = 8;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

export const TOILET_ZONE: ZoneRect = { x: 14, y: 14, w: 66, h: 58 };
export const TOILET_SPOT: Vec2 = { x: 46, y: 44 };

export const COFFEE_ZONE: ZoneRect = { x: 14, y: 230, w: 72, h: 80 };
export const COFFEE_INTERACT_CENTER: Vec2 = { x: 54, y: 270 };
export const COFFEE_INTERACT_RADIUS = 48;

export const AC_POSITION: Vec2 = { x: 344, y: 34 };

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  paper: {
    id: 'paper',
    name: 'Palla di Carta',
    shortName: 'Carta',
    description: 'Illimitata, leggera, sente il vento del clima.',
    unlimited: true,
    initialAmmo: 99,
    damage: 34,
    speed: 235,
    maxRange: 255,
    radius: 6,
    bounces: 0,
    windFactor: 1.25,
    propPush: 16,
    hitPoints: 10,
    bounceBonus: 0,
  },
  rubber_band: {
    id: 'rubber_band',
    name: 'Elastico',
    shortName: 'Elastico',
    description: 'Veloce e rimbalza fino a 2 volte! Bonus rimbalzo.',
    unlimited: true,
    initialAmmo: 99,
    damage: 30,
    speed: 290,
    maxRange: 340,
    radius: 5,
    bounces: 2,
    windFactor: 0.55,
    propPush: 10,
    hitPoints: 12,
    bounceBonus: 12,
  },
  stapler: {
    id: 'stapler',
    name: 'Cucitrice',
    shortName: 'Cucitrice',
    description: 'Pesante (2 colpi): gran botta e sposta sedie/piante.',
    unlimited: false,
    initialAmmo: 2,
    damage: 62,
    speed: 195,
    maxRange: 215,
    radius: 8,
    bounces: 0,
    windFactor: 0.25,
    propPush: 42,
    hitPoints: 20,
    bounceBonus: 0,
  },
  coffee: {
    id: 'coffee',
    name: 'Caffè Bollente',
    shortName: 'Caffè',
    description: '2 colpi: crea una pozza scivolosa per 2 turni.',
    unlimited: false,
    initialAmmo: 2,
    damage: 38,
    speed: 210,
    maxRange: 230,
    radius: 7,
    bounces: 0,
    windFactor: 0.7,
    propPush: 18,
    hitPoints: 14,
    bounceBonus: 0,
    createsPuddle: true,
  },
};

export const WEAPON_ORDER: WeaponId[] = ['paper', 'rubber_band', 'stapler', 'coffee'];

export const STATIC_OBSTACLES: StaticObstacle[] = [
  // Toilet partition walls (open on right side at y: 42..70)
  {
    id: 'wc_wall_bottom',
    kind: 'toilet_wall',
    x: 12,
    y: 72,
    w: 68,
    h: 8,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'wc_wall_right_top',
    kind: 'toilet_wall',
    x: 78,
    y: 12,
    w: 8,
    h: 32,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  // Upper-right meeting room table
  {
    id: 'meeting_table',
    kind: 'meeting_table',
    x: 248,
    y: 120,
    w: 88,
    h: 44,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
    label: 'RIUNIONI',
  },
  // Upper-left desk + divider
  {
    id: 'desk_ul',
    kind: 'desk',
    x: 56,
    y: 148,
    w: 68,
    h: 28,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'divider_mid_top',
    kind: 'divider',
    x: 158,
    y: 174,
    w: 44,
    h: 12,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  // Enclosed Coffee Room (Sala Caffè) walls with doorway on right (y: 250..290)
  {
    id: 'coffee_wall_top',
    kind: 'wall',
    x: 12,
    y: 222,
    w: 82,
    h: 8,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'coffee_wall_bottom',
    kind: 'wall',
    x: 12,
    y: 310,
    w: 82,
    h: 8,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'coffee_wall_right_top',
    kind: 'wall',
    x: 86,
    y: 222,
    w: 8,
    h: 28,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'coffee_wall_right_bottom',
    kind: 'wall',
    x: 86,
    y: 290,
    w: 8,
    h: 28,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  // Coffee machine inside the Sala Caffè
  {
    id: 'coffee_machine',
    kind: 'coffee_machine',
    x: 14,
    y: 250,
    w: 24,
    h: 40,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
    label: 'CAFFÈ',
  },
  // Central twin cubicle desks (great cover for boss & bounces)
  {
    id: 'desk_center_left',
    kind: 'desk',
    x: 124,
    y: 256,
    w: 54,
    h: 28,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'desk_center_right',
    kind: 'desk',
    x: 202,
    y: 256,
    w: 54,
    h: 28,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  // Printer on middle-right
  {
    id: 'printer',
    kind: 'printer',
    x: 300,
    y: 248,
    w: 42,
    h: 44,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
    label: 'STAMP.',
  },
  // Lower divider & desks
  {
    id: 'divider_mid_bot',
    kind: 'divider',
    x: 158,
    y: 354,
    w: 44,
    h: 12,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'desk_bl',
    kind: 'desk',
    x: 42,
    y: 368,
    w: 72,
    h: 28,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
  {
    id: 'desk_br',
    kind: 'desk',
    x: 244,
    y: 368,
    w: 72,
    h: 28,
    blocksMovement: true,
    blocksProjectiles: true,
    blocksBossSight: true,
  },
];

export function createInitialProps(): MovableProp[] {
  return [
    { id: 'chair_1', kind: 'chair', x: 92, y: 194, radius: 10, knocked: false, angle: 0 },
    { id: 'chair_2', kind: 'chair', x: 282, y: 182, radius: 10, knocked: false, angle: 0 },
    { id: 'chair_3', kind: 'chair', x: 140, y: 304, radius: 10, knocked: false, angle: 0 },
    { id: 'chair_4', kind: 'chair', x: 224, y: 304, radius: 10, knocked: false, angle: 0 },
    { id: 'plant_1', kind: 'plant', x: 178, y: 126, radius: 11, knocked: false, angle: 0 },
    { id: 'plant_2', kind: 'plant', x: 178, y: 410, radius: 11, knocked: false, angle: 0 },
    { id: 'plant_3', kind: 'plant', x: 326, y: 324, radius: 11, knocked: false, angle: 0 },
    { id: 'stack_1', kind: 'paper_stack', x: 274, y: 270, radius: 9, knocked: false, angle: 0 },
  ];
}

export const BLUE_SPAWNS: Vec2[] = [
  { x: 125, y: 62 },
  { x: 185, y: 54 },
  { x: 245, y: 62 },
  { x: 298, y: 74 },
];

export const ORANGE_SPAWNS: Vec2[] = [
  { x: 72, y: 472 },
  { x: 145, y: 482 },
  { x: 215, y: 482 },
  { x: 288, y: 472 },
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
