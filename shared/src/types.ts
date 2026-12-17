export type TeamId = 'blue' | 'orange';

export type WeaponId = 'paper' | 'rubber_band' | 'stapler' | 'coffee';

export type ActionMode = 'throw' | 'pretend_work' | 'toilet';

export type RoomPhase = 'lobby' | 'planning' | 'resolving' | 'finished';

export interface Vec2 {
  x: number;
  y: number;
}

export interface WeaponSpec {
  id: WeaponId;
  name: string;
  shortName: string;
  description: string;
  unlimited: boolean;
  initialAmmo: number;
  damage: number;
  speed: number;
  maxRange: number;
  radius: number;
  bounces: number;
  windFactor: number;
  propPush: number;
  hitPoints: number;
  bounceBonus: number;
  createsPuddle?: boolean;
}

export interface StaticObstacle {
  id: string;
  kind: 'desk' | 'divider' | 'printer' | 'meeting_table' | 'wall' | 'coffee_machine' | 'toilet_wall';
  x: number;
  y: number;
  w: number;
  h: number;
  blocksMovement: boolean;
  blocksProjectiles: boolean;
  blocksBossSight: boolean;
  label?: string;
}

export interface MovableProp {
  id: string;
  kind: 'chair' | 'plant' | 'paper_stack';
  x: number;
  y: number;
  radius: number;
  knocked: boolean;
  angle: number;
}

export interface CoffeePuddle {
  id: string;
  x: number;
  y: number;
  radius: number;
  turnsLeft: number;
  ownerId: string;
}

export interface ZoneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlayerStats {
  hits: number;
  bounceHits: number;
  damageDealt: number;
  timesKO: number;
  caughtByBoss: number;
  propsKnocked: number;
  coffeePacts: number;
  toiletVisits: number;
  pointsContributed: number;
}

export type AvatarGender = 'male' | 'female';
export type HairColorId = 'default' | 'black' | 'brown' | 'blonde' | 'red' | 'blue' | 'pink' | 'silver';
export type AccessoryId = 'none' | 'sunglasses' | 'cap' | 'crown' | 'headphones' | 'tie';

export interface AvatarConfig {
  gender: AvatarGender;
  styleIndex: number; // 0..3 for male, 0..1 for female
  hairColor: HairColorId;
  accessory: AccessoryId;
}

export interface PlayerState {
  id: string;
  name: string;
  team: TeamId;
  avatarIndex: number;
  avatar?: AvatarConfig;
  connected: boolean;
  isHost: boolean;
  isBot: boolean;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  ko: boolean;
  ammo: Record<WeaponId, number>;
  ready: boolean;
  inToilet: boolean;
  pretendingWork: boolean;
  trucePartnerId: string | null;
  truceTurnsLeft: number;
  truceBuffActive: boolean;
  toiletMuted: boolean;
  toiletMessagesLeft: number;
  stats: PlayerStats;
}

export interface PlayerTurnInput {
  mode: ActionMode;
  moveTo: Vec2;
  weapon: WeaponId;
  aimAngle: number;
  aimPower: number; // 0.25 .. 1.0
}

export interface WindState {
  vx: number;
  vy: number;
  label: string;
}

export interface BossPlan {
  active: boolean;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  visionRange: number;
  visionHalfAngle: number; // radians
  warningText: string;
}

export interface CoffeePactProposal {
  id: string;
  fromPlayerId: string;
  toPlayerId: string;
  createdAt: number;
}

export interface ToiletMessage {
  id: string;
  fromPlayerId: string;
  fromName: string;
  toPlayerId: string;
  text: string;
  timestamp: number;
}

export interface ReplayPlayerFrame {
  id: string;
  x: number;
  y: number;
  hp: number;
  ko: boolean;
  slipped: boolean;
  pretendingWork: boolean;
  inToilet: boolean;
  caughtByBoss: boolean;
}

export interface ReplayProjectileFrame {
  id: string;
  ownerId: string;
  team: TeamId;
  weapon: WeaponId;
  x: number;
  y: number;
  angle: number;
  bouncesLeft: number;
}

export interface ReplayPropFrame {
  id: string;
  x: number;
  y: number;
  knocked: boolean;
  angle: number;
}

export interface ReplayBossFrame {
  active: boolean;
  x: number;
  y: number;
  angle: number;
  alerted: boolean;
}

export interface ReplayEvent {
  tick: number;
  kind:
    | 'hit'
    | 'bounce'
    | 'ko'
    | 'puddle'
    | 'slip'
    | 'prop_hit'
    | 'boss_caught'
    | 'truce_block'
    | 'toilet_hide'
    | 'pretend_safe';
  x: number;
  y: number;
  text: string;
  color: string;
  actorId?: string;
  targetId?: string;
  pointsDelta?: number;
  team?: TeamId;
}

export interface ReplayFrame {
  tick: number;
  players: ReplayPlayerFrame[];
  projectiles: ReplayProjectileFrame[];
  props: ReplayPropFrame[];
  boss: ReplayBossFrame | null;
}

export interface TurnResolution {
  turn: number;
  tickRate: number;
  frames: ReplayFrame[];
  events: ReplayEvent[];
  scores: Record<TeamId, number>;
  summaryLines: string[];
}

export interface RoomStateSnapshot {
  code: string;
  phase: RoomPhase;
  turn: number;
  maxTurns: number;
  phaseEndsAt: number;
  serverNow: number;
  scores: Record<TeamId, number>;
  wind: WindState;
  bossPlan: BossPlan;
  players: PlayerState[];
  props: MovableProp[];
  puddles: CoffeePuddle[];
  pactProposals: CoffeePactProposal[];
  winner: TeamId | 'draw' | null;
  lastResolution: TurnResolution | null;
}

export interface JoinRoomPayload {
  code: string;
  name: string;
  playerToken?: string;
  avatar?: AvatarConfig;
}

export interface CreateRoomPayload {
  name: string;
  maxTurns?: number;
  playerToken?: string;
  avatar?: AvatarConfig;
}

export interface RoomJoinedResponse {
  ok: boolean;
  error?: string;
  code?: string;
  playerId?: string;
  playerToken?: string;
  state?: RoomStateSnapshot;
}

export interface ActionSubmitResponse {
  ok: boolean;
  error?: string;
}
