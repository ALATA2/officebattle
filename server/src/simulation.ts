import {
  ARENA_H,
  ARENA_W,
  BASE_MOVE_RANGE,
  PLAYER_RADIUS,
  STATIC_OBSTACLES,
  TOILET_SPOT,
  TRUCE_MOVE_BONUS,
  WEAPONS,
  circleIntersectsRect,
  clamp,
  dist,
  hasLineOfSight,
  isPositionWalkable,
  type BossPlan,
  type CoffeePuddle,
  type MovableProp,
  type PlayerState,
  type PlayerTurnInput,
  type ReplayBossFrame,
  type ReplayEvent,
  type ReplayFrame,
  type TeamId,
  type TurnResolution,
  type Vec2,
  type WeaponId,
  type WindState,
} from '@office-mayhem/shared';

interface SimPlayer {
  state: PlayerState;
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  x: number;
  y: number;
  hp: number;
  ko: boolean;
  slipped: boolean;
  slipVx: number;
  slipVy: number;
  pretendingWork: boolean;
  inToilet: boolean;
  didThrow: boolean;
  caughtByBoss: boolean;
  pretendNoted: boolean;
  input: PlayerTurnInput | null;
}

interface SimProjectile {
  id: string;
  ownerId: string;
  team: TeamId;
  weapon: WeaponId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  bouncesLeft: number;
  didBounce: boolean;
  distanceTraveled: number;
  maxRange: number;
  active: boolean;
}

export interface SimulationResult {
  resolution: TurnResolution;
  updatedPuddles: CoffeePuddle[];
}

const TICK_RATE = 20;
const DT = 1 / TICK_RATE;
const MOVE_TICKS = 18;
const TOTAL_TICKS = 64;

export function sanitizeMoveTarget(player: PlayerState, desired: Vec2): Vec2 {
  const maxMove = BASE_MOVE_RANGE * (player.truceBuffActive ? TRUCE_MOVE_BONUS : 1);
  const dx = desired.x - player.x;
  const dy = desired.y - player.y;
  const d = Math.hypot(dx, dy);
  let tx = desired.x;
  let ty = desired.y;
  if (d > maxMove && d > 0.001) {
    tx = player.x + (dx / d) * maxMove;
    ty = player.y + (dy / d) * maxMove;
  }
  tx = clamp(tx, 12 + PLAYER_RADIUS, ARENA_W - 12 - PLAYER_RADIUS);
  ty = clamp(ty, 12 + PLAYER_RADIUS, ARENA_H - 12 - PLAYER_RADIUS);

  // Step along segment from player to target to stop cleanly before obstacles
  const steps = 16;
  let lastValidX = player.x;
  let lastValidY = player.y;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const cx = player.x + (tx - player.x) * t;
    const cy = player.y + (ty - player.y) * t;
    if (isPositionWalkable(cx, cy, PLAYER_RADIUS)) {
      lastValidX = cx;
      lastValidY = cy;
    } else {
      break;
    }
  }
  return { x: lastValidX, y: lastValidY };
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function simulateTurn(params: {
  turn: number;
  players: PlayerState[];
  inputs: Map<string, PlayerTurnInput>;
  props: MovableProp[];
  puddles: CoffeePuddle[];
  wind: WindState;
  bossPlan: BossPlan;
  scores: Record<TeamId, number>;
}): SimulationResult {
  const { turn, players, inputs, props, puddles, wind, bossPlan, scores } = params;

  const events: ReplayEvent[] = [];
  const frames: ReplayFrame[] = [];
  const summaryLines: string[] = [];
  const newPuddles: CoffeePuddle[] = [];

  const simPlayers: SimPlayer[] = players.map((p) => {
    const inp = inputs.get(p.id) ?? null;
    let targetX = p.x;
    let targetY = p.y;
    let pretendingWork = false;
    let inToilet = false;
    let didThrow = false;

    if (!p.ko && inp) {
      if (inp.mode === 'toilet') {
        inToilet = true;
        targetX = TOILET_SPOT.x;
        targetY = TOILET_SPOT.y;
        p.stats.toiletVisits += 1;
        p.toiletMessagesLeft = 2;
        events.push({
          tick: 2,
          kind: 'toilet_hide',
          x: TOILET_SPOT.x,
          y: TOILET_SPOT.y,
          text: `${p.name} in WC!`,
          color: '#38bdf8',
          actorId: p.id,
        });
      } else if (inp.mode === 'pretend_work') {
        pretendingWork = true;
        const safeDest = sanitizeMoveTarget(p, inp.moveTo);
        targetX = safeDest.x;
        targetY = safeDest.y;
      } else {
        const safeDest = sanitizeMoveTarget(p, inp.moveTo);
        targetX = safeDest.x;
        targetY = safeDest.y;
        didThrow = true;
      }
    }

    return {
      state: p,
      startX: p.x,
      startY: p.y,
      targetX,
      targetY,
      x: p.x,
      y: p.y,
      hp: p.hp,
      ko: p.ko,
      slipped: false,
      slipVx: 0,
      slipVy: 0,
      pretendingWork,
      inToilet,
      didThrow,
      caughtByBoss: false,
      pretendNoted: false,
      input: inp,
    };
  });

  const simPlayerMap = new Map<string, SimPlayer>(simPlayers.map((sp) => [sp.state.id, sp]));
  const projectiles: SimProjectile[] = [];
  let projSeq = 0;

  const addScore = (team: TeamId, delta: number, actor?: PlayerState) => {
    scores[team] = Math.max(0, scores[team] + delta);
    if (actor) {
      actor.stats.pointsContributed += delta;
    }
  };

  for (let tick = 0; tick < TOTAL_TICKS; tick++) {
    // 1. Player movement phase (ticks 0..MOVE_TICKS)
    if (tick < MOVE_TICKS) {
      const progress = (tick + 1) / MOVE_TICKS;
      for (const sp of simPlayers) {
        if (sp.ko) continue;
        if (sp.inToilet) {
          sp.x = sp.startX + (sp.targetX - sp.startX) * progress;
          sp.y = sp.startY + (sp.targetY - sp.startY) * progress;
          continue;
        }
        if (sp.slipped) {
          const nx = sp.x + sp.slipVx * DT;
          const ny = sp.y + sp.slipVy * DT;
          if (isPositionWalkable(nx, ny, PLAYER_RADIUS)) {
            sp.x = nx;
            sp.y = ny;
          }
          sp.slipVx *= 0.88;
          sp.slipVy *= 0.88;
          continue;
        }

        const nx = sp.startX + (sp.targetX - sp.startX) * progress;
        const ny = sp.startY + (sp.targetY - sp.startY) * progress;
        if (isPositionWalkable(nx, ny, PLAYER_RADIUS)) {
          sp.x = nx;
          sp.y = ny;
        }

        // Check coffee puddles
        if (!sp.slipped && tick > 2) {
          for (const pud of puddles) {
            if (dist(sp, pud) < pud.radius + PLAYER_RADIUS * 0.5) {
              sp.slipped = true;
              const mvx = (sp.targetX - sp.startX) * 1.4;
              const mvy = (sp.targetY - sp.startY) * 1.4;
              const mag = Math.hypot(mvx, mvy) || 1;
              sp.slipVx = (mvx / mag) * 85;
              sp.slipVy = (mvy / mag) * 85;
              events.push({
                tick,
                kind: 'slip',
                x: sp.x,
                y: sp.y,
                text: 'WOAH! SCIVOLATO!',
                color: '#d97706',
                actorId: sp.state.id,
              });
              summaryLines.push(`${sp.state.name} è scivolato sul caffè!`);
              break;
            }
          }
        }
      }
    }

    // 2. Spawn projectiles at tick == MOVE_TICKS
    if (tick === MOVE_TICKS) {
      for (const sp of simPlayers) {
        if (sp.ko || !sp.didThrow || !sp.input) continue;
        let weaponId: WeaponId = sp.input.weapon;
        if (!WEAPONS[weaponId]) weaponId = 'paper';
        const spec = WEAPONS[weaponId];

        if (!spec.unlimited) {
          if ((sp.state.ammo[weaponId] ?? 0) <= 0) {
            weaponId = 'paper';
          } else {
            sp.state.ammo[weaponId] -= 1;
          }
        }
        const finalSpec = WEAPONS[weaponId];
        const power = clamp(sp.input.aimPower, 0.25, 1.0);
        const speed = finalSpec.speed * (0.55 + 0.45 * power);
        const vx = Math.cos(sp.input.aimAngle) * speed;
        const vy = Math.sin(sp.input.aimAngle) * speed;

        projectiles.push({
          id: `p_${turn}_${projSeq++}`,
          ownerId: sp.state.id,
          team: sp.state.team,
          weapon: weaponId,
          x: sp.x + Math.cos(sp.input.aimAngle) * (PLAYER_RADIUS + 4),
          y: sp.y + Math.sin(sp.input.aimAngle) * (PLAYER_RADIUS + 4),
          vx,
          vy,
          radius: finalSpec.radius,
          bouncesLeft: finalSpec.bounces,
          didBounce: false,
          distanceTraveled: 0,
          maxRange: finalSpec.maxRange * (0.45 + 0.55 * power),
          active: true,
        });
      }
    }

    // 3. Step projectiles
    for (const proj of projectiles) {
      if (!proj.active) continue;
      const spec = WEAPONS[proj.weapon];

      // Apply AC wind acceleration
      proj.vx += wind.vx * spec.windFactor * DT * 2.2;
      proj.vy += wind.vy * spec.windFactor * DT * 2.2;

      const stepX = proj.vx * DT;
      const stepY = proj.vy * DT;
      const nextX = proj.x + stepX;
      const nextY = proj.y + stepY;
      proj.distanceTraveled += Math.hypot(stepX, stepY);

      if (proj.distanceTraveled >= proj.maxRange) {
        proj.active = false;
        if (spec.createsPuddle) {
          const pud: CoffeePuddle = {
            id: `pud_${turn}_${proj.id}`,
            x: proj.x,
            y: proj.y,
            radius: 26,
            turnsLeft: 2,
            ownerId: proj.ownerId,
          };
          newPuddles.push(pud);
          events.push({
            tick,
            kind: 'puddle',
            x: proj.x,
            y: proj.y,
            text: 'SPLASH!',
            color: '#92400e',
          });
        }
        continue;
      }

      // Check arena boundary bounce / stop
      let hitWallX = nextX < 12 + proj.radius || nextX > ARENA_W - 12 - proj.radius;
      let hitWallY = nextY < 12 + proj.radius || nextY > ARENA_H - 12 - proj.radius;

      // Check static obstacles
      let hitObsX = false;
      let hitObsY = false;
      for (const obs of STATIC_OBSTACLES) {
        if (!obs.blocksProjectiles) continue;
        if (circleIntersectsRect(nextX, nextY, proj.radius, obs.x, obs.y, obs.w, obs.h)) {
          const hitOnlyX = circleIntersectsRect(nextX, proj.y, proj.radius, obs.x, obs.y, obs.w, obs.h);
          const hitOnlyY = circleIntersectsRect(proj.x, nextY, proj.radius, obs.x, obs.y, obs.w, obs.h);
          if (hitOnlyX) hitObsX = true;
          if (hitOnlyY) hitObsY = true;
          if (!hitOnlyX && !hitOnlyY) {
            hitObsX = true;
            hitObsY = true;
          }
          break;
        }
      }

      if (hitWallX || hitWallY || hitObsX || hitObsY) {
        if (proj.bouncesLeft > 0) {
          proj.bouncesLeft -= 1;
          proj.didBounce = true;
          if (hitWallX || hitObsX) proj.vx = -proj.vx * 0.92;
          if (hitWallY || hitObsY) proj.vy = -proj.vy * 0.92;
          events.push({
            tick,
            kind: 'bounce',
            x: proj.x,
            y: proj.y,
            text: 'BOING!',
            color: '#facc15',
            actorId: proj.ownerId,
          });
          continue;
        } else {
          proj.active = false;
          if (spec.createsPuddle) {
            newPuddles.push({
              id: `pud_${turn}_${proj.id}`,
              x: proj.x,
              y: proj.y,
              radius: 26,
              turnsLeft: 2,
              ownerId: proj.ownerId,
            });
            events.push({
              tick,
              kind: 'puddle',
              x: proj.x,
              y: proj.y,
              text: 'SPLASH!',
              color: '#92400e',
            });
          }
          continue;
        }
      }

      proj.x = nextX;
      proj.y = nextY;

      // Check movable props (chairs, plants, paper stacks)
      for (const prop of props) {
        if (dist(proj, prop) < proj.radius + prop.radius) {
          const speed = Math.hypot(proj.vx, proj.vy) || 1;
          const pushX = (proj.vx / speed) * spec.propPush;
          const pushY = (proj.vy / speed) * spec.propPush;
          const px = clamp(prop.x + pushX, 20, ARENA_W - 20);
          const py = clamp(prop.y + pushY, 20, ARENA_H - 20);
          if (isPositionWalkable(px, py, prop.radius)) {
            prop.x = px;
            prop.y = py;
          }
          prop.knocked = true;
          prop.angle += (Math.random() > 0.5 ? 1 : -1) * 0.9;

          const owner = simPlayerMap.get(proj.ownerId);
          if (owner) {
            owner.state.stats.propsKnocked += 1;
            addScore(owner.state.team, 3, owner.state);
          }
          events.push({
            tick,
            kind: 'prop_hit',
            x: prop.x,
            y: prop.y,
            text: prop.kind === 'plant' ? 'CRASH! +3' : 'SBAM! +3',
            color: '#4ade80',
            actorId: proj.ownerId,
            pointsDelta: 3,
            team: proj.team,
          });
          // Heavy stapler keeps going through light props; others stop or bounce
          if (proj.weapon !== 'stapler') {
            proj.active = false;
          }
          break;
        }
      }
      if (!proj.active) continue;

      // Check player collisions (opponents only)
      for (const target of simPlayers) {
        if (target.state.id === proj.ownerId) continue;
        if (target.ko || target.inToilet) continue;
        if (target.state.team === proj.team) continue;

        if (dist(proj, target) < proj.radius + PLAYER_RADIUS) {
          const owner = simPlayerMap.get(proj.ownerId);

          // Check Coffee Machine Truce!
          if (owner && owner.state.trucePartnerId === target.state.id && owner.state.truceTurnsLeft > 0) {
            proj.active = false;
            events.push({
              tick,
              kind: 'truce_block',
              x: target.x,
              y: target.y,
              text: 'TREGUA CAFFÈ!',
              color: '#fbbf24',
              actorId: proj.ownerId,
              targetId: target.state.id,
            });
            summaryLines.push(`Tregua attiva tra ${owner.state.name} e ${target.state.name}!`);
            break;
          }

          proj.active = false;
          target.hp = Math.max(0, target.hp - spec.damage);

          let pts = spec.hitPoints;
          if (proj.didBounce) {
            pts += spec.bounceBonus;
          }

          if (owner) {
            owner.state.stats.hits += 1;
            owner.state.stats.damageDealt += spec.damage;
            if (proj.didBounce) owner.state.stats.bounceHits += 1;
            addScore(owner.state.team, pts, owner.state);
          }

          const hitLabel = proj.didBounce
            ? `RIMBALZO! +${pts}`
            : proj.weapon === 'stapler'
              ? `BONK! +${pts}`
              : proj.weapon === 'coffee'
                ? `SPLASH! +${pts}`
                : `PRESO! +${pts}`;

          events.push({
            tick,
            kind: 'hit',
            x: target.x,
            y: target.y,
            text: hitLabel,
            color: proj.didBounce ? '#facc15' : '#fb7185',
            actorId: proj.ownerId,
            targetId: target.state.id,
            pointsDelta: pts,
            team: proj.team,
          });

          if (spec.createsPuddle) {
            newPuddles.push({
              id: `pud_${turn}_${proj.id}`,
              x: target.x,
              y: target.y,
              radius: 26,
              turnsLeft: 2,
              ownerId: proj.ownerId,
            });
          }

          if (target.hp <= 0) {
            target.ko = true;
            target.state.stats.timesKO += 1;
            if (owner) {
              addScore(owner.state.team, 10, owner.state);
            }
            events.push({
              tick,
              kind: 'ko',
              x: target.x,
              y: target.y - 12,
              text: `K.O.! +10`,
              color: '#f97316',
              actorId: proj.ownerId,
              targetId: target.state.id,
              pointsDelta: 10,
              team: proj.team,
            });
            summaryLines.push(`${owner?.state.name ?? '?'} ha steso ${target.state.name}!`);
          } else if (proj.didBounce) {
            summaryLines.push(`${owner?.state.name ?? '?'} ha colpito ${target.state.name} di rimbalzo!`);
          }
          break;
        }
      }
    }

    // 4. Boss patrol (ticks 8..58)
    let bossFrame: ReplayBossFrame | null = null;
    if (bossPlan.active && tick >= 8 && tick <= 58) {
      const t = (tick - 8) / 50;
      const bx = bossPlan.startX + (bossPlan.endX - bossPlan.startX) * t;
      const by = bossPlan.startY + (bossPlan.endY - bossPlan.startY) * t;
      const baseAngle = Math.atan2(bossPlan.endY - bossPlan.startY, bossPlan.endX - bossPlan.startX);
      const scanOffset = Math.sin(t * Math.PI * 3) * 0.25;
      const bossAngle = baseAngle + scanOffset;
      let alerted = false;

      for (const sp of simPlayers) {
        if (sp.ko || sp.inToilet) continue;
        const d = Math.hypot(sp.x - bx, sp.y - by);
        if (d > bossPlan.visionRange) continue;
        const angleToPlayer = Math.atan2(sp.y - by, sp.x - bx);
        const diff = Math.abs(normalizeAngle(angleToPlayer - bossAngle));
        if (diff > bossPlan.visionHalfAngle) continue;
        if (!hasLineOfSight({ x: bx, y: by }, { x: sp.x, y: sp.y })) continue;

        // Player is in Boss's clear line of sight!
        if (sp.didThrow && !sp.caughtByBoss && tick >= MOVE_TICKS) {
          sp.caughtByBoss = true;
          alerted = true;
          sp.state.stats.caughtByBoss += 1;
          addScore(sp.state.team, -15, sp.state);
          events.push({
            tick,
            kind: 'boss_caught',
            x: sp.x,
            y: sp.y - 10,
            text: 'SGAMATO DAL CAPO! -15',
            color: '#ef4444',
            actorId: sp.state.id,
            pointsDelta: -15,
            team: sp.state.team,
          });
          summaryLines.push(`Il Capo ha beccato ${sp.state.name}! (-15 pt)`);
        } else if (sp.pretendingWork && !sp.pretendNoted) {
          sp.pretendNoted = true;
          events.push({
            tick,
            kind: 'pretend_safe',
            x: sp.x,
            y: sp.y - 10,
            text: 'BRAVO! LAVORA!',
            color: '#22c55e',
            actorId: sp.state.id,
          });
        }
      }

      bossFrame = {
        active: true,
        x: bx,
        y: by,
        angle: bossAngle,
        alerted,
      };
    }

    // Record frame
    frames.push({
      tick,
      players: simPlayers.map((sp) => ({
        id: sp.state.id,
        x: Math.round(sp.x * 10) / 10,
        y: Math.round(sp.y * 10) / 10,
        hp: sp.hp,
        ko: sp.ko,
        slipped: sp.slipped,
        pretendingWork: sp.pretendingWork,
        inToilet: sp.inToilet,
        caughtByBoss: sp.caughtByBoss,
      })),
      projectiles: projectiles
        .filter((p) => p.active)
        .map((p) => ({
          id: p.id,
          ownerId: p.ownerId,
          team: p.team,
          weapon: p.weapon,
          x: Math.round(p.x * 10) / 10,
          y: Math.round(p.y * 10) / 10,
          angle: Math.atan2(p.vy, p.vx),
          bouncesLeft: p.bouncesLeft,
        })),
      props: props.map((pr) => ({
        id: pr.id,
        x: Math.round(pr.x * 10) / 10,
        y: Math.round(pr.y * 10) / 10,
        knocked: pr.knocked,
        angle: Math.round(pr.angle * 100) / 100,
      })),
      boss: bossFrame,
    });
  }

  // Commit final player positions & states back to PlayerState
  for (const sp of simPlayers) {
    sp.state.x = Math.round(sp.x * 10) / 10;
    sp.state.y = Math.round(sp.y * 10) / 10;
    sp.state.hp = sp.hp;
    sp.state.ko = sp.ko;
    sp.state.inToilet = sp.inToilet;
    sp.state.pretendingWork = sp.pretendingWork;
  }

  // Update puddles (decrement old, append new)
  const updatedPuddles: CoffeePuddle[] = [];
  for (const p of puddles) {
    if (p.turnsLeft > 1) {
      updatedPuddles.push({ ...p, turnsLeft: p.turnsLeft - 1 });
    }
  }
  for (const np of newPuddles) {
    updatedPuddles.push(np);
  }

  if (summaryLines.length === 0) {
    summaryLines.push('Turno movimentato ma nessuno si è fatto male!');
  }

  return {
    resolution: {
      turn,
      tickRate: TICK_RATE,
      frames,
      events,
      scores: { ...scores },
      summaryLines: summaryLines.slice(0, 4),
    },
    updatedPuddles,
  };
}
