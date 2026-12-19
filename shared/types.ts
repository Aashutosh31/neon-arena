/** Plain serializable vector used for network payloads. */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type GameMode = "tdm" | "ffa";
export type TeamId = "alpha" | "bravo" | "ffa";
export type PickupKind = "medkit" | "armor" | "grenade";
export type WeaponId =
  | "mp5"
  | "mp40"
  | "ak47"
  | "groza"
  | "shotgun"
  | "sniper"
  | "dmr"
  | "lmg";

/** Battlefield mutators. Offline custom matches may import these as a mod. */
export interface GameRules {
  damageMultiplier: number;
  speedMultiplier: number;
  gravityMultiplier: number;
  infiniteAmmo: boolean;
  friendlyFire: boolean;
  botCount: number;
  matchDurationSeconds: number;
}

/** Authoritative state the server keeps for each connected player. */
export interface PlayerState {
  id: string;
  name: string;
  team: TeamId;
  isBot: boolean;
  /** Feet position; y = 0 is the floor. */
  position: Vec3;
  /** x = pitch, y = yaw. */
  rotation: Vec3;
  health: number;
  armor: number;
  medkits: number;
  grenades: number;
  kills: number;
  deaths: number;
  weapon: WeaponId;
  ammo: number;
  reserveAmmo: number;
  reloading: boolean;
  crouching: boolean;
  grounded: boolean;
}

/**
 * The only movement information the client controls. Position is never part of
 * an input packet, so teleport cheating is impossible by construction.
 */
export interface MovementInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  jump: boolean;
  /** Horizontal look angle in radians. */
  yaw: number;
  /** Aiming down sights reduces weapon spread and movement speed. */
  ads: boolean;
  /** Hold to sprint; disabled while aiming. */
  sprint: boolean;
  /** Hold to crouch, shrinking the collision box and lowering the camera. */
  crouch: boolean;
}

/** Mutable movement state shared by client prediction and server simulation. */
export interface MovementState {
  position: Vec3;
  velocity: Vec3;
  grounded: boolean;
  /** Current collision height, smoothly controlled by crouch input. */
  height: number;
  /**
   * Carries unused time between calls so physics always advances in fixed
   * SIMULATION_STEP increments. Local only; never sent over the network.
   */
  accumulator: number;
}

/** Client -> server input sample, throttled to 20hz. */
export interface PlayerInputPayload extends MovementInput {
  sequence: number;
  /** Client frame time in seconds; validated but not trusted for authority. */
  delta: number;
  /** Vertical look angle in radians, used for server-side rotation state. */
  pitch: number;
}

export interface GrenadeState {
  id: string;
  position: Vec3;
  fuseRemaining: number;
}

export interface PickupState {
  id: string;
  kind: PickupKind;
  position: Vec3;
  available: boolean;
}

/** Full snapshot broadcast every server tick (20hz). */
export interface GameStatePayload {
  /** One-based map indices: negative = unstable, positive = collapsed. */
  damage?: readonly number[];
  players: PlayerState[];
  grenades: GrenadeState[];
  pickups: PickupState[];
  matchTime: number;
  mode: GameMode;
  scores: Record<"alpha" | "bravo", number>;
  rules: GameRules;
  matchOver: boolean;
  winner: "alpha" | "bravo" | "draw" | null;
}

/** Client -> server: a single trigger pull. Direction is normalized server-side. */
export interface PlayerShootPayload {
  direction: Vec3;
  weapon: WeaponId;
}

export interface PlayerThrowGrenadePayload {
  direction: Vec3;
}

export interface GrenadeThrownPayload {
  id: string;
  ownerId: string;
  position: Vec3;
  velocity: Vec3;
}

export interface GrenadeExplodedPayload {
  id: string;
  position: Vec3;
  radius: number;
}

export interface PickupCollectedPayload {
  playerId: string;
  kind: PickupKind;
}

/** Server -> clients: shot plus who fired it, for remote tracers. */
export interface ServerShootPayload {
  shooterId: string;
  origin: Vec3;
  direction: Vec3;
  weapon: WeaponId;
}

/** Server -> shooter: confirms a shot landed, used for the hit marker. */
export interface PlayerHitPayload {
  targetId: string;
  damage: number;
  headshot: boolean;
}

/** Server -> everyone: a player's health reached zero. */
export interface PlayerDiedPayload {
  crushed?: boolean;
  playerId: string;
  killerId: string | null;
  killerWeapon: WeaponId | null;
  headshot: boolean;
  /** Server timestamp (ms) when the respawn will happen. */
  respawnAt: number;
}

export interface PlayerRespawnedPayload extends PlayerState {}

export interface QueueStatusPayload {
  mode: GameMode;
  players: number;
  needed: number;
  fillsWithBotsIn: number;
}

export interface MatchOverPayload {
  winner: "alpha" | "bravo" | "draw";
  scores: Record<"alpha" | "bravo", number>;
  restartIn: number;
}

export interface QueueJoinPayload {
  mode: GameMode;
  name: string;
}

export type RoomTeam = "alpha" | "bravo";
export type RoomTeamSize = 1 | 2 | 3 | 4;

export interface RoomMember {
  id: string;
  name: string;
  team: RoomTeam;
  ready: boolean;
}

export interface RoomState {
  code: string;
  hostId: string;
  teamSize: RoomTeamSize;
  botFill: boolean;
  phase: "lobby" | "playing" | "results";
  members: RoomMember[];
  notice: string;
}

export type RoomAction =
  | { type: "create"; name: string }
  | { type: "join"; name: string; code: string }
  | { type: "settings"; teamSize: RoomTeamSize; botFill: boolean }
  | { type: "team"; team: RoomTeam }
  | { type: "ready"; ready: boolean }
  | { type: "start" | "rematch" };

export interface ServerToClientEvents {
  room_state: (state: RoomState) => void;
  game_state: (payload: GameStatePayload) => void;
  player_joined: (player: PlayerState) => void;
  player_left: (playerId: string) => void;
  player_shoot: (payload: ServerShootPayload) => void;
  player_hit: (payload: PlayerHitPayload) => void;
  player_died: (payload: PlayerDiedPayload) => void;
  player_respawned: (payload: PlayerRespawnedPayload) => void;
  grenade_thrown: (payload: GrenadeThrownPayload) => void;
  grenade_exploded: (payload: GrenadeExplodedPayload) => void;
  pickup_collected: (payload: PickupCollectedPayload) => void;
  queue_status: (payload: QueueStatusPayload) => void;
  match_over: (payload: MatchOverPayload) => void;
}

export interface ClientToServerEvents {
  room_action: (action: RoomAction, reply: (error: string | null) => void) => void;
  queue_join: (payload: QueueJoinPayload) => void;
  queue_leave: () => void;
  player_input: (payload: PlayerInputPayload) => void;
  player_shoot: (payload: PlayerShootPayload) => void;
  player_throw_grenade: (payload: PlayerThrowGrenadePayload) => void;
  player_use_medkit: () => void;
  player_reload: () => void;
  player_switch_weapon: (weapon: WeaponId) => void;
  client_ping: (callback: () => void) => void;
}
