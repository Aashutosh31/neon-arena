import * as THREE from "three";
import { io, type Socket } from "socket.io-client";
import "./style.css";
import {
  CROUCH_EYE_HEIGHT,
  EYE_HEIGHT,
  MATCH_RESTART_MS,
  MAX_HEALTH,
  MAX_MATCH_PLAYERS,
  NETWORK_TICK_RATE,
} from "../shared/constants";
import {
  DEFAULT_RULES,
  GameSimulation,
  fillPracticeBots,
  type GameEvents,
} from "../shared/game";
import type {
  ClientToServerEvents,
  GameMode,
  GameRules,
  GameStatePayload,
  PlayerInputPayload,
  PlayerState,
  RoomAction,
  RoomState,
  ServerToClientEvents,
  WeaponId,
} from "../shared/types";
import { WEAPONS, nextWeapon, shotSpread } from "../shared/weapons";
import { GameAudio } from "./audio";
import { CombatEffects } from "./effects";
import { GrenadeManager } from "./grenades";
import { Hud } from "./hud";
import { InputManager, IS_TOUCH_DEVICE } from "./input";
import { PickupManager } from "./pickups";
import { Gun, Player } from "./player";
import { bindPreferences } from "./preferences";
import { RemoteManager } from "./remotes";
import { RoomPanel } from "./rooms";
import { createWorld } from "./world";
import { setupTouchHud } from "./touchHud";

type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const canvas = document.querySelector<HTMLCanvasElement>("#game-canvas");
if (!canvas) {
  throw new Error("Canvas #game-canvas not found");
}
const orientationFullscreenButton = document.querySelector<HTMLButtonElement>(
  "#orientation-fullscreen",
);
const BASE_FOV = IS_TOUCH_DEVICE ? 80 : 75;
const baseViewSize = Math.tan(THREE.MathUtils.degToRad(BASE_FOV / 2));

const world = createWorld(canvas, IS_TOUCH_DEVICE);
const { scene, camera } = world;
camera.rotation.order = "YXZ";

const audio = new GameAudio(camera);
const effects = new CombatEffects(scene, audio, IS_TOUCH_DEVICE, world.damage.removed);
const remotes = new RemoteManager(scene, world.staticMeshes, world.damage.removed);
const grenades = new GrenadeManager(scene, audio, camera, world.damage);
const pickups = new PickupManager(scene);
const localPlayer = new Player(new THREE.Vector3(0, 0, 10), 0x66f6ff);
localPlayer.mesh.visible = false;
scene.add(localPlayer.mesh);
const gun = new Gun(IS_TOUCH_DEVICE);
camera.add(gun.object);
gun.object.visible = false;

const hud = new Hud();
const input = new InputManager();
const roomPanel = new RoomPanel();
const preferences = bindPreferences(IS_TOUCH_DEVICE);
const touchHud = IS_TOUCH_DEVICE ? setupTouchHud() : null;
const diagnostics = document.querySelector<HTMLOutputElement>("#diagnostics")!;
const arenaFeedback = document.querySelector<HTMLDivElement>("#arena-feedback")!;

const SERVER_URL =
  (import.meta.env.VITE_SERVER_URL as string | undefined) ?? "";

let active = false;
let online = false;
let paused = false;
let matchOver = false;
let dead = false;
let respawnAt = 0;
let playerId = "";
let mode: GameMode = "tdm";
let rules: GameRules = DEFAULT_RULES;
let offlineGame: GameSimulation | null = null;
let socket: GameSocket | null = null;
let searchMode: GameMode | null = null;
let friendsOpen = false;
let roomState: RoomState | null = null;
let roomRequest: RoomAction | null = null;
let roomConnectTimer: number | undefined;
let currentState: GameStatePayload | null = null;
let yaw = 0;
let pitch = 0;
let lastWeapon: WeaponId = "ak47";
let scopeIndex = 0;
let lastShotAt = 0;
let triggerWasDown = false;
let recoilPitch = 0;
let recoilYaw = 0;
let deathFall = 0;
let burstShots = 0;
let lastBurstAt = 0;
let bobPhase = 0;
let bobAmount = 0;
let stepDistance = 0;
let lastStepX = 0;
let lastStepZ = 0;
let wasGrounded = true;
let lastInputSentAt = 0;
let lastSentAds = false;
let inputSequence = 0;
let lastPingAt = 0;
let rtt: number | null = null;
let lastSnapshotAt = 0;
let snapshotMs = 0;
let frameMs = 0;
let lastDiagnosticsAt = 0;
let arenaFeedbackUntil = 0;
let hasLockedOnce = false;
let frameLookX = 0;
let frameLookY = 0;

const targetVector = new THREE.Vector3();
const lookDirection = new THREE.Vector3();
const muzzleVector = new THREE.Vector3();

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function hasGameInput(): boolean {
  return IS_TOUCH_DEVICE || document.pointerLockElement === canvas;
}

function announce(text: string, duration = 750): void {
  arenaFeedback.textContent = text;
  arenaFeedbackUntil = performance.now() + duration;
}

function localState(): PlayerState | null {
  if (!currentState) {
    return null;
  }
  return (
    currentState.players.find((player) => player.id === playerId) ?? null
  );
}

function updateViewportMode(): void {
  if (!IS_TOUCH_DEVICE) {
    return;
  }
  const portrait = window.innerHeight > window.innerWidth;
  if (portrait) input.clear();
  document.body.classList.toggle("portrait", portrait);
  document.body.classList.toggle("landscape", !portrait);
}

async function lockLandscape(): Promise<void> {
  if (!IS_TOUCH_DEVICE || !document.fullscreenElement) {
    return;
  }
  const orientation = screen.orientation as
    | (ScreenOrientation & {
        lock?: (orientation: "landscape") => Promise<void>;
      })
    | undefined;
  try {
    await orientation?.lock?.("landscape");
  } catch {
    // Browsers may reject orientation locking; the rotate gate remains.
  }
}

async function enterImmersiveMode(): Promise<void> {
  if (!IS_TOUCH_DEVICE) {
    return;
  }
  if (!document.fullscreenElement) {
    try {
      await document.documentElement.requestFullscreen();
    } catch {
      // Fullscreen is unavailable on some mobile browsers.
    }
  }
  await lockLandscape();
  updateViewportMode();
}

function resetScopeIndex(weapon: WeaponId): void {
  const spec = WEAPONS[weapon];
  if (!spec.zoomLevels || spec.zoomLevels.length === 0) {
    scopeIndex = 0;
    return;
  }
  const base = spec.zoomLevels.findIndex(
    (level) => Math.abs(level.fov - spec.adsFov) < 0.01,
  );
  scopeIndex = base >= 0 ? base : 0;
}

function cycleScope(): void {
  const levels = WEAPONS[lastWeapon].zoomLevels;
  if (!levels || levels.length < 2 || !input.isAiming()) {
    return;
  }
  scopeIndex = (scopeIndex + 1) % levels.length;
}

function createOfflineEvents(): GameEvents {
  return {
    onShot: (shooterId, origin, direction, weapon) => {
      if (shooterId === playerId) {
        return;
      }
      effects.spawnRemoteShot(origin, direction, weapon);
    },
    onHit: (shooterId, _targetId, _damage, headshot) => {
      if (shooterId !== playerId) {
        return;
      }
      hud.flashHit(headshot);
      audio.playHit(headshot);
    },
    onKilled: (killerId, victimId, headshot, nextRespawnAt, killerWeapon, crushed) => {
      if (victimId !== playerId) remotes.fall(victimId);
      const killer = killerId
        ? (offlineGame?.getPlayer(killerId) ?? null)
        : null;
      const victim = offlineGame?.getPlayer(victimId) ?? null;
      hud.addKillFeed(
        killer?.name ?? "WORLD",
        victim?.name ?? "OPERATOR",
        headshot,
        killerWeapon,
        crushed,
      );
      if (victimId === playerId) {
        if (IS_TOUCH_DEVICE) input.setEnabled(false);
        dead = true;
        respawnAt = nextRespawnAt;
        hud.showDeath({
          killerName: killer?.name ?? null,
          crushed,
          killerWeapon,
          headshot,
        });
        hud.updateDeathCountdown(respawnAt);
        audio.playDeath();
      }
    },
    onRespawn: (player) => {
      if (player.id === playerId) {
        handleLocalRespawn(player);
      }
    },
    onGrenadeThrown: (payload) => {
      grenades.spawn(payload);
    },
    onGrenadeExploded: (payload) => {
      grenades.explode(payload);
    },
    onPickup: (collectorId) => {
      if (collectorId === playerId) {
        audio.playPickup();
      }
    },
    onMatchOver: (winner, scores, restartIn) => {
      handleMatchOver(
        winner,
        scores,
        restartIn,
        offlineGame?.getState() ?? null,
      );
    },
  };
}

function startOffline(nextMode: GameMode): void {
  if (active) {
    return;
  }

  searchMode = null;
  if (socket) {
    const previous = socket;
    socket = null;
    previous.disconnect();
  }

  mode = nextMode;
  rules = hud.readModRules();
  playerId = "local";
  online = false;
  paused = false;
  matchOver = false;
  dead = false;
  respawnAt = 0;
  currentState = null;
  resetFireState();
  triggerWasDown = false;
  lastWeapon = "ak47";

  offlineGame = new GameSimulation(mode, rules, createOfflineEvents());
  const spawn = offlineGame.addPlayer(
    playerId,
    hud.getPlayerName(),
    mode === "tdm" ? "alpha" : "ffa",
    false,
  );
  fillPracticeBots(offlineGame);
  offlineGame.start();

  localPlayer.setRules(rules);
  localPlayer.reset(spawn.position);
  yaw = spawn.rotation.y;
  pitch = 0;
  gun.setWeapon(spawn.weapon);
  gun.object.visible = true;
  lastWeapon = spawn.weapon;
  resetScopeIndex(spawn.weapon);

  active = true;
  remotes.clear();
  grenades.clear();
  pickups.clear();
  hud.startMatch();
  hud.setConnection("LOCAL MATCH");
  hud.setPing("--");
  document.body.classList.add("playing");
  input.clear();
  input.setEnabled(hasGameInput());
  syncState(offlineGame.getState(), true);
  requestPointerLock();
}

function startOnline(nextMode: GameMode): void {
  if (active) {
    return;
  }
  searchMode = nextMode;
  hud.showSearching(nextMode);
  hud.setConnection("CONNECTING");
  hud.setPing("--");
  const client = ensureSocket();
  if (client.connected) {
    joinQueue(nextMode);
  }
}

function joinQueue(nextMode: GameMode): void {
  if (!socket?.connected || active) {
    return;
  }
  socket.emit("queue_join", {
    mode: nextMode,
    name: hud.getPlayerName(),
  });
}

function ensureSocket(): GameSocket {
  if (socket) {
    if (!socket.connected) {
      socket.connect();
    }
    return socket;
  }
  const client = io(SERVER_URL, {
    transports: ["websocket", "polling"],
    tryAllTransports: true,
  }) as GameSocket;
  socket = client;
  bindSocket(client);
  return client;
}

function openFriends(code = ""): void {
  friendsOpen = true;
  hud.startMatch();
  roomPanel.open(hud.getPlayerName(), code);
}

function sendRoomAction(action: RoomAction): void {
  if (roomRequest) return;
  const client = ensureSocket();
  roomRequest = action;
  roomPanel.setPending(true);
  if (client.connected) {
    emitRoomAction(client);
  } else {
    roomPanel.message("Connecting to the room server…");
    // Allow a sleeping backend to start. Only retry the handshake, never
    // replay a create/join after it has reached the server.
    roomConnectTimer = window.setTimeout(() => {
      if (socket !== client || roomRequest !== action || client.connected) return;
      socket = null;
      client.disconnect();
      failRoomAction("Could not connect to the room server. Try again or return to the menu.");
    }, 75000);
  }
}

function failRoomAction(message: string): void {
  roomRequest = null;
  roomPanel.setPending(false);
  roomPanel.render(roomState, socket?.id ?? "");
  roomPanel.message(message);
}

function emitRoomAction(client: GameSocket): void {
  const action = roomRequest;
  if (!action) return;
  client.timeout(5000).emit("room_action", action, (timeout, error) => {
    if (socket !== client || roomRequest !== action) return;
    if (timeout && (action.type === "create" || action.type === "join") && !roomState) {
      socket = null;
      client.disconnect();
    }
    if (timeout || error) {
      failRoomAction(error ?? "The room server didn't respond. Try again.");
    } else {
      roomRequest = null;
      roomPanel.setPending(false);
    }
  });
}

function bindSocket(client: GameSocket): void {
  client.on("connect", () => {
    if (socket !== client) {
      return;
    }
    hud.setConnection("ONLINE");
    if (friendsOpen) {
      window.clearTimeout(roomConnectTimer);
      emitRoomAction(client);
    }
    if (searchMode && !active) {
      joinQueue(searchMode);
    }
  });

  client.on("connect_error", () => {
    if (socket !== client) {
      return;
    }
    hud.setConnection("OFFLINE");
    if (friendsOpen && roomRequest) {
      if (client.active) {
        roomPanel.message("Waiting for the room server… Retrying automatically for up to 75 seconds.");
      } else {
        window.clearTimeout(roomConnectTimer);
        failRoomAction("Room connection refused. Try again or return to the menu.");
      }
    }
    if (searchMode && !active) {
      hud.updateSearching("SERVER UNREACHABLE — RETRYING...");
    }
  });

  client.on("disconnect", () => {
    if (socket !== client) {
      return;
    }
    hud.setConnection("OFFLINE");
    if (friendsOpen) {
      const code = roomState?.code ?? "";
      resetSession();
      roomState = null;
      roomRequest = null;
      openFriends(code);
      roomPanel.setPending(false);
      roomPanel.message("Connection lost. Try joining again; the host may need to reopen the lobby.");
      return;
    }
    if (online && active) {
      leaveToMenu();
      hud.setConnection("CONNECTION LOST");
      return;
    }
    if (searchMode) {
      hud.updateSearching("DISCONNECTED — RECONNECTING...");
    }
  });

  client.on("queue_status", (payload) => {
    if (socket !== client || active || !searchMode) {
      return;
    }
    const humans = Math.min(payload.players, MAX_MATCH_PLAYERS);
    hud.updateSearching(
      `${humans}/${MAX_MATCH_PLAYERS} IN QUEUE  ·  BOTS FILL IN ${payload.fillsWithBotsIn}s`,
    );
  });

  client.on("room_state", (state) => {
    if (socket !== client || !friendsOpen) return;
    roomState = state;
    if (active && state.phase === "lobby") resetSession();
    roomPanel.render(state, client.id ?? "");
    if (state.phase === "lobby") roomPanel.setVisible(true);
    if (active && state.notice) announce(state.notice, 3000);
  });

  client.on("game_state", (payload) => {
    if (socket !== client) {
      return;
    }
    if (!active || !online) {
      if (searchMode || roomState?.phase === "playing") {
        startOnlineMatch(payload);
      }
      return;
    }
    const now = performance.now();
    if (lastSnapshotAt > 0) {
      const interval = now - lastSnapshotAt;
      snapshotMs = snapshotMs ? snapshotMs * 0.85 + interval * 0.15 : interval;
    }
    lastSnapshotAt = now;
    syncState(payload, false);
  });

  client.on("player_shoot", (payload) => {
    if (socket !== client || payload.shooterId === playerId) {
      return;
    }
    effects.spawnRemoteShot(
      payload.origin,
      payload.direction,
      payload.weapon,
    );
  });

  client.on("player_hit", (payload) => {
    if (socket !== client || !active) {
      return;
    }
    hud.flashHit(payload.headshot);
    audio.playHit(payload.headshot);
  });

  client.on("player_died", (payload) => {
    if (socket !== client || !active) {
      return;
    }
    if (payload.playerId !== playerId) remotes.fall(payload.playerId);
    const killer = payload.killerId
      ? (currentState?.players.find(
          (player) => player.id === payload.killerId,
        ) ?? null)
      : null;
    const victim =
      currentState?.players.find(
        (player) => player.id === payload.playerId,
      ) ?? null;
    hud.addKillFeed(
      killer?.name ?? "WORLD",
      victim?.name ?? "OPERATOR",
      payload.headshot,
      payload.killerWeapon,
      payload.crushed,
    );
    if (payload.playerId === playerId) {
      if (IS_TOUCH_DEVICE) input.setEnabled(false);
      dead = true;
      respawnAt = payload.respawnAt;
      hud.showDeath({
        killerName: killer?.name ?? null,
        killerWeapon: payload.killerWeapon,
        crushed: payload.crushed,
        headshot: payload.headshot,
      });
      hud.updateDeathCountdown(respawnAt);
      audio.playDeath();
    }
  });

  client.on("player_respawned", (payload) => {
    if (socket !== client || !active) {
      return;
    }
    if (payload.id === playerId) {
      handleLocalRespawn(payload);
    } else {
      remotes.respawn(payload);
    }
  });

  client.on("player_left", (payload) => {
    if (socket !== client || payload === playerId) {
      return;
    }
    remotes.remove(payload);
  });

  client.on("grenade_thrown", (payload) => {
    if (socket !== client || !active) {
      return;
    }
    grenades.spawn(payload);
  });

  client.on("grenade_exploded", (payload) => {
    if (socket !== client || !active) {
      return;
    }
    grenades.explode(payload);
  });

  client.on("pickup_collected", (payload) => {
    if (socket !== client || !active) {
      return;
    }
    if (payload.playerId === playerId) {
      audio.playPickup();
    }
  });

  client.on("match_over", (payload) => {
    if (socket !== client || !active) {
      return;
    }
    handleMatchOver(
      payload.winner,
      payload.scores,
      payload.restartIn,
      currentState,
    );
  });
}

function startOnlineMatch(payload: GameStatePayload): void {
  if (active) {
    return;
  }
  const local = payload.players.find(
    (player) => player.id === socket?.id,
  );
  if (!local) {
    return;
  }

  searchMode = null;
  active = true;
  online = true;
  paused = false;
  matchOver = false;
  dead = false;
  respawnAt = 0;
  playerId = local.id;
  mode = payload.mode;
  rules = payload.rules;
  currentState = payload;
  resetFireState();
  triggerWasDown = false;
  lastWeapon = local.weapon;

  localPlayer.setRules(rules);
  localPlayer.reset(local.position);
  yaw = local.rotation.y;
  pitch = 0;
  gun.setWeapon(local.weapon);
  gun.object.visible = true;
  resetScopeIndex(local.weapon);
  remotes.clear();
  grenades.clear();
  pickups.clear();
  hud.startMatch();
  hud.setConnection("ONLINE");
  roomPanel.setVisible(false);
  document.body.classList.add("playing");
  input.clear();
  input.setEnabled(hasGameInput());
  syncState(payload, false);
  requestPointerLock();
}

function syncState(
  payload: GameStatePayload,
  authoritative: boolean,
): void {
  const wasMatchOver = matchOver;
  currentState = payload;
  mode = payload.mode;
  rules = payload.rules;
  localPlayer.setRules(rules);
  if (wasMatchOver && !payload.matchOver) grenades.clear();
  grenades.sync(payload.grenades);
  world.damage.sync(payload.damage);
  pickups.sync(payload.pickups);
  hud.updateMinimap(payload, playerId);

  if (payload.matchOver) {
    if (!matchOver) {
      matchOver = true;
      touchHud?.close();
      paused = false;
      dead = false;
      hud.hidePause();
      hud.hideDeath();
      hud.showMatchOver(
        payload.winner ?? "draw",
        payload.scores,
        roomState ? 0 : MATCH_RESTART_MS,
        payload,
      );
      input.setEnabled(false);
      input.clear();
      triggerWasDown = false;
      if (document.pointerLockElement) {
        document.exitPointerLock();
      }
    }
  } else if (wasMatchOver) {
    matchOver = false;
    dead = false;
    respawnAt = 0;
    hud.hideMatchOver();
    hud.hideDeath();
    input.setEnabled(hasGameInput());
    audio.playSpawn();
    requestPointerLock();
  }

  const local = payload.players.find((player) => player.id === playerId);
  if (!local) {
    remotes.sync(payload.players, playerId);
    return;
  }

  if (local.health <= 0) {
    if (!dead && !matchOver) {
      if (IS_TOUCH_DEVICE) input.setEnabled(false);
      dead = true;
      respawnAt = Date.now() + 3000;
      hud.showDeath();
      audio.playDeath();
    }
  } else if (dead) {
    handleLocalRespawn(local);
  }

  targetVector.set(
    local.position.x,
    local.position.y,
    local.position.z,
  );
  if (authoritative || local.health <= 0 || localPlayer.position.distanceToSquared(targetVector) > 9) {
    localPlayer.snapTo(local.position);
  }

  if (local.weapon !== lastWeapon) {
    lastWeapon = local.weapon;
    gun.setWeapon(local.weapon);
    resetScopeIndex(local.weapon);
    resetFireState();
  }

  hud.setHealth(local.health);
  hud.setArmor(local.armor);
  hud.updateUtilities(local.medkits, local.grenades);
  hud.updateWeapon(
    local.weapon,
    local.ammo,
    local.reserveAmmo,
    local.reloading,
  );
  hud.updateTimer(payload.matchTime);
  hud.updateTeam(payload, roomState?.teamSize);
  hud.updateScoreboard(payload.players, playerId);
  remotes.sync(payload.players, playerId);
}

function handleLocalRespawn(player: PlayerState): void {
  dead = false;
  respawnAt = 0;
  hud.hideDeath();
  localPlayer.reset(player.position);
  targetVector.copy(localPlayer.position);
  yaw = player.rotation.y;
  pitch = 0;
  recoilPitch = 0;
  recoilYaw = 0;
  stepDistance = 0;
  lastStepX = player.position.x;
  lastStepZ = player.position.z;
  wasGrounded = true;
  lastWeapon = player.weapon;
  gun.setWeapon(player.weapon);
  resetScopeIndex(player.weapon);
  if (!matchOver) {
    audio.playSpawn();
    input.setEnabled(!paused && hasGameInput());
  }
}

function handleMatchOver(
  winner: "alpha" | "bravo" | "draw",
  scores: Record<"alpha" | "bravo", number>,
  restartIn: number,
  state: GameStatePayload | null,
): void {
  if (!active) {
    return;
  }
  if (!state) {
    state = {
      players: [],
      grenades: [],
      pickups: [],
      matchTime: 0,
      mode,
      scores,
      rules,
      matchOver: true,
      winner,
    };
  }
  matchOver = true;
  touchHud?.close();
  paused = false;
  dead = false;
  hud.hidePause();
  hud.hideDeath();
  hud.showMatchOver(winner, scores, restartIn, state);
  input.setEnabled(false);
  input.clear();
  triggerWasDown = false;
  if (document.pointerLockElement) {
    document.exitPointerLock();
  }
}

function requestReload(): void {
  const local = localState();
  if (!local || local.health <= 0 || local.reloading) {
    return;
  }
  const spec = WEAPONS[local.weapon];
  if (local.ammo >= spec.magazine) {
    return;
  }
  if (local.reserveAmmo <= 0 && !rules.infiniteAmmo) {
    return;
  }
  gun.reload(spec.reloadTimeMs);
  announce("RELOADING");
  audio.playReload(local.weapon);
  if (offlineGame) {
    offlineGame.reload(playerId, Date.now());
  } else {
    socket?.emit("player_reload");
  }
}

function requestWeapon(weapon: WeaponId): void {
  if (weapon === lastWeapon) {
    return;
  }
  lastWeapon = weapon;
  resetFireState();
  gun.setWeapon(weapon);
  resetScopeIndex(weapon);
  announce(WEAPONS[weapon].name.toUpperCase());
  if (offlineGame) {
    offlineGame.selectWeapon(playerId, weapon);
  } else {
    socket?.emit("player_switch_weapon", weapon);
  }
}

function handleInputActions(): void {
  if (input.consumeReload()) {
    requestReload();
  }
  if (input.consumeSwitch()) {
    requestWeapon(nextWeapon(lastWeapon));
  }
  if (input.consumeScope()) {
    cycleScope();
  }
  if (input.consumeGrenade()) {
    requestGrenade();
  }
  if (input.consumeMedkit()) {
    requestMedkit();
  }
  const slot = input.consumeWeaponSlot();
  if (slot) {
    requestWeapon(slot);
  }
}

function requestGrenade(): void {
  const local = localState();
  if (!local || local.health <= 0 || matchOver || dead) {
    return;
  }
  if (local.grenades <= 0) {
    audio.playEmpty();
    return;
  }
  camera.getWorldDirection(lookDirection);
  if (offlineGame) {
    offlineGame.throwGrenade(
      playerId,
      lookDirection,
      Date.now(),
    );
  } else {
    socket?.emit("player_throw_grenade", {
      direction: {
        x: lookDirection.x,
        y: lookDirection.y,
        z: lookDirection.z,
      },
    });
  }
}

function requestMedkit(): void {
  const local = localState();
  if (
    !local ||
    local.health <= 0 ||
    local.health >= MAX_HEALTH ||
    local.medkits <= 0 ||
    matchOver ||
    dead
  ) {
    return;
  }
  if (offlineGame) {
    offlineGame.useMedkit(playerId);
  } else {
    socket?.emit("player_use_medkit");
  }
  audio.playPickup();
}

function resetFireState(): void {
  audio.stopReload();
  lastShotAt = 0;
  burstShots = 0;
  lastBurstAt = 0;
}

function attemptShoot(): void {
  const local = localState();
  if (!local || local.health <= 0 || matchOver || dead) {
    return;
  }
  if (local.reloading) {
    return;
  }
  if (local.ammo <= 0) {
    audio.playEmpty();
    requestReload();
    return;
  }

  // Derive the shot ray from the current view angles instead of the camera's
  // matrix, which is one frame stale while firing. This removes the small
  // "missed flick" delay between aiming and the bullet leaving the barrel.
  const aimPitch = pitch + recoilPitch;
  const aimYaw = yaw + recoilYaw;
  const cosPitch = Math.cos(aimPitch);
  lookDirection.set(
    -Math.sin(aimYaw) * cosPitch,
    Math.sin(aimPitch),
    -Math.cos(aimYaw) * cosPitch,
  );

  const recoilSpec = WEAPONS[local.weapon];
  const nowMs = performance.now();
  if (nowMs - lastBurstAt > 320) {
    burstShots = 0;
  } else {
    burstShots += 1;
  }
  lastBurstAt = nowMs;

  const shortRange = recoilSpec.category === "short";
  if (local.grounded && recoilSpec.pellets === 1 && (input.isAiming() || shortRange)) {
    remotes.alignShot(camera.position, lookDirection, local, input.isAiming() ? 65 : 24);
  }
  const recoilScale = input.isAiming() ? (shortRange ? 0.35 : 0.52) : 1;
  const rise = 1 + Math.min(burstShots, 14) * (recoilSpec.recoilRise - 1);
  const recoilKick =
    recoilSpec.recoil *
    0.012 *
    recoilScale *
    rise;
  recoilPitch += recoilKick;

  const pattern = recoilSpec.recoilPattern;
  const patternValue =
    burstShots === 0
      ? 0
      : pattern[(burstShots - 1) % pattern.length] ?? 0;
  recoilYaw += recoilKick * patternValue * (shortRange ? 0.65 : 1);

  gun.fire(rise);
  audio.playShoot(local.weapon);
  gun.muzzleWorldPosition(muzzleVector);
  effects.fireLocal(
    camera.position,
    lookDirection,
    remotes,
    local.weapon,
    muzzleVector,
  );

  if (offlineGame) {
    offlineGame.shoot(
      playerId,
      lookDirection,
      local.weapon,
      Date.now(),
    );
  } else {
    socket?.emit("player_shoot", {
      direction: {
        x: lookDirection.x,
        y: lookDirection.y,
        z: lookDirection.z,
      },
      weapon: local.weapon,
    });
  }
}

function sendInput(now: number): void {
  if (!socket?.connected) {
    return;
  }
  const elapsed = Math.max(
    1 / 120,
    Math.min(0.1, (now - lastInputSentAt) / 1000),
  );
  const payload: PlayerInputPayload = {
    forward: input.isMovingForward(),
    backward: input.isMovingBackward(),
    left: input.isMovingLeft(),
    right: input.isMovingRight(),
    jump: input.isJumping(),
    yaw,
    pitch,
    ads: input.isAiming(),
    sprint: input.isSprinting(),
    crouch: input.isCrouching(),
    sequence: inputSequence + 1,
    delta: elapsed,
  };
  inputSequence += 1;
  lastSentAds = payload.ads;
  lastInputSentAt = now;
  socket.emit("player_input", payload);
}

async function requestPointerLock(): Promise<void> {
  if (hasGameInput() || !canvas) {
    return;
  }
  try {
    await canvas.requestPointerLock({ unadjustedMovement: true });
  } catch {
    try {
      await canvas.requestPointerLock();
    } catch {
      hud.setLockHint(active && !paused && !matchOver);
    }
  }
}

function pauseGame(): void {
  if (!active || paused || matchOver) {
    return;
  }
  paused = true;
  triggerWasDown = false;
  input.setEnabled(false);
  if (online) sendInput(performance.now());
  hud.showPause();
  if (document.pointerLockElement) {
    document.exitPointerLock();
  }
}

function resumeGame(): void {
  if (!active || document.body.classList.contains("editing-hud")) {
    return;
  }
  paused = false;
  hud.hidePause();
  if (!matchOver) {
    input.setEnabled(!dead && hasGameInput());
    requestPointerLock();
  }
}

function cancelSearch(): void {
  if (active) {
    return;
  }
  leaveToMenu();
}

function leaveToMenu(): void {
  window.clearTimeout(roomConnectTimer);
  const previous = socket;
  socket = null;
  searchMode = null;
  friendsOpen = false;
  roomState = null;
  roomRequest = null;
  roomPanel.setPending(false);
  roomPanel.render(null, "");
  roomPanel.setVisible(false);
  if (previous) {
    previous.emit("queue_leave");
    previous.disconnect();
  }
  resetSession();
  hud.showMenu();
  hud.setConnection("LOCAL");
}

function resetSession(): void {
  touchHud?.close();
  active = false;
  online = false;
  paused = false;
  matchOver = false;
  dead = false;
  respawnAt = 0;
  playerId = "";
  currentState = null;
  offlineGame = null;
  triggerWasDown = false;
  resetFireState();
  rtt = null;
  lastSnapshotAt = 0;
  snapshotMs = 0;
  lastPingAt = 0;
  frameMs = 0;
  arenaFeedbackUntil = 0;
  arenaFeedback.textContent = "";
  lastWeapon = "ak47";
  hasLockedOnce = false;

  if (document.pointerLockElement) {
    document.exitPointerLock();
  }
  input.setEnabled(false);
  input.clear();
  remotes.clear();
  grenades.clear();
  pickups.clear();
  gun.object.visible = false;
  localPlayer.mesh.visible = false;
  localPlayer.reset({ x: 0, y: 0, z: 10 });
  yaw = 0;
  pitch = 0;
  recoilPitch = 0;
  recoilYaw = 0;
  stepDistance = 0;
  wasGrounded = true;
  document.body.classList.remove("playing");
  hud.hideDeath();
  hud.hidePause();
  hud.hideMatchOver();
  hud.setPing("--");
  hud.setLockHint(false);
}

function updateCamera(delta: number): void {
  deathFall = active && dead ? Math.min(1, deathFall + delta / 0.52) : 0;
  if (!active) {
    gun.object.visible = false;
    camera.position.set(0, 2.5, 14);
    camera.lookAt(0, 1.4, 0);
    hud.setEnemyTarget(false);
    hud.setAiming(false);
    hud.setCompass(yaw);
    recoilPitch = 0;
    recoilYaw = 0;
    bobAmount = 0;
    if (camera.fov !== BASE_FOV) {
      camera.fov = BASE_FOV;
      camera.updateProjectionMatrix();
    }
    return;
  }

  recoilPitch = THREE.MathUtils.damp(recoilPitch, 0, 11, delta);
  recoilYaw = THREE.MathUtils.damp(recoilYaw, 0, 11, delta);

  const local = localState();
  const canControl = active && !paused && !matchOver && !dead;
  const aiming =
    !paused && !matchOver && !dead && input.isAiming();
  const stepped = Math.hypot(
    localPlayer.position.x - lastStepX,
    localPlayer.position.z - lastStepZ,
  );
  const walking = canControl && local?.grounded && stepped < 1;
  const movementSpeed = walking ? Math.min(9, stepped / Math.max(delta, 0.001)) : 0;
  const movingInput = movementSpeed > 0.25;
  const crouching = local?.crouching === true || input.isCrouching();
  const sprinting = movingInput && input.isSprinting() && input.isMovingForward() && !aiming && !crouching;

  const spreadRad = shotSpread(
    WEAPONS[lastWeapon],
    aiming,
    movementSpeed,
    local?.grounded !== false,
    crouching,
  );
  const pixelsPerRadian =
    window.innerHeight * 0.5 /
    Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
  const recoilBloom = (Math.abs(recoilPitch) + Math.abs(recoilYaw)) * 220;
  hud.setSpread(
    clamp(
      Math.tan(spreadRad) * pixelsPerRadian + recoilBloom,
      0.5,
      18,
    ),
  );

  const targetBob = movementSpeed / 6 * (crouching ? 0.6 : 1);
  bobAmount = THREE.MathUtils.damp(bobAmount, targetBob, 8, delta);
  const stride = sprinting ? 2.15 : crouching ? 1.15 : 1.5;
  if (movingInput) {
    bobPhase += stepped * Math.PI / stride;
  }
  const bobScale = aiming ? 0.18 : 1;
  const bobY = Math.sin(bobPhase * 2) * 0.017 * bobAmount * bobScale;
  const bobX = Math.sin(bobPhase) * 0.007 * bobAmount * bobScale;

  if (local) {
    const eyeHeight = crouching ? CROUCH_EYE_HEIGHT : EYE_HEIGHT;
    camera.position.set(
      localPlayer.position.x + bobX,
      localPlayer.position.y + THREE.MathUtils.lerp(eyeHeight, 0.32, deathFall ** 2) + bobY,
      localPlayer.position.z,
    );
  }
  camera.rotation.set(pitch + recoilPitch, yaw + recoilYaw, -deathFall * 0.24, "YXZ");
  hud.setCompass(yaw);

  if (local) {
    camera.getWorldDirection(lookDirection);
    hud.setEnemyTarget(
      effects.enemyUnderAim(
        camera.position,
        lookDirection,
        remotes,
        local.team,
        mode,
      ),
    );
  } else {
    hud.setEnemyTarget(false);
  }

  const spec = WEAPONS[lastWeapon];
  const zoomLevel = spec.zoomLevels?.[scopeIndex];
  const adsFov = zoomLevel?.fov ?? spec.adsFov;
  const optic = aiming ? spec.scopeOverlay : undefined;
  const targetFov = aiming ? adsFov : sprinting ? BASE_FOV + 2.5 : BASE_FOV;
  const nextFov = THREE.MathUtils.damp(
    camera.fov,
    targetFov,
    optic ? 18 : 14,
    delta,
  );
  if (Math.abs(nextFov - camera.fov) > 0.02) {
    camera.fov = nextFov;
    camera.updateProjectionMatrix();
  }

  hud.setAiming(
    aiming,
    optic,
    zoomLevel?.label ?? "",
    (spec.zoomLevels?.length ?? 0) > 1,
  );
  if (local && local.health > 0) {
    if (movingInput) {
      stepDistance += stepped;
      if (stepDistance >= stride) {
        stepDistance -= stride;
        audio.playFootstep(sprinting);
      }
    } else if (!local.grounded || bobAmount < 0.05) {
      stepDistance = 0;
    }
    if (local.grounded && !wasGrounded) {
      audio.playLand(1);
    }
    wasGrounded = local.grounded;
  } else {
    stepDistance = 0;
    wasGrounded = true;
  }
  lastStepX = localPlayer.position.x;
  lastStepZ = localPlayer.position.z;

  gun.setAiming(aiming);
  gun.setMotion(
    frameLookX,
    frameLookY,
    movementSpeed,
    local?.grounded !== false,
    sprinting,
    crouching,
    bobPhase,
  );
  gun.update(delta);
  gun.object.visible = !matchOver && !dead && !optic;
}

function animate(): void {
  window.requestAnimationFrame(animate);
  const frameSeconds = clock.getDelta();
  const delta = Math.min(frameSeconds, 0.05);
  // Snapshots arrive at 20 Hz. Follow their latest position every display
  // frame, rather than applying one frame's worth of smoothing per packet.
  if (active && online && !dead) {
    localPlayer.smoothTo(targetVector, 1 - Math.exp(-32 * delta));
  }
  const now = performance.now();
  const canControl =
    active && !paused && !matchOver && !dead && !searchMode;
  frameLookX = 0;
  frameLookY = 0;
  effects.extraEffects = preferences.effects;
  grenades.extraEffects = preferences.effects;

  if (canControl) {
    if (input.consumeQuickTurn()) {
      yaw += Math.PI;
    }
    const look = input.consumeLookDelta();
    frameLookX = look.x;
    frameLookY = look.y;
    if (look.x !== 0 || look.y !== 0) {
      const zoomScale = Math.min(1, Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / baseViewSize);
      const sensitivity =
        (IS_TOUCH_DEVICE ? 0.0052 : 0.0022) *
        (input.isAiming() ? preferences.scope : preferences.look) *
        zoomScale;
      yaw -= look.x * sensitivity;
      pitch = clamp(
        pitch - look.y * sensitivity,
        -Math.PI / 2 + 0.02,
        Math.PI / 2 - 0.02,
      );
    }

    handleInputActions();

    // Apply sight changes before firing, including a simultaneous aim + shot.
    if (offlineGame) {
      offlineGame.setInput(playerId, {
        forward: input.isMovingForward(),
        backward: input.isMovingBackward(),
        left: input.isMovingLeft(),
        right: input.isMovingRight(),
        jump: input.isJumping(),
        yaw,
        ads: input.isAiming(),
        sprint: input.isSprinting(),
        crouch: input.isCrouching(),
      });
      offlineGame.setRotation(playerId, pitch, yaw);
    } else if (online && (lastSentAds !== input.isAiming() ||
        now - lastInputSentAt >= 1000 / NETWORK_TICK_RATE)) {
      sendInput(now);
    }

    const shooting = input.consumeFire();
    const local = localState();
    const spec = WEAPONS[lastWeapon];
    const canFire =
      shooting &&
      local !== null &&
      local.health > 0 &&
      !local.reloading &&
      (document.pointerLockElement === canvas || IS_TOUCH_DEVICE);
    if (
      canFire &&
      now - lastShotAt >= spec.fireIntervalMs &&
      (spec.automatic || !triggerWasDown)
    ) {
      attemptShoot();
      // Preserve the weapon's cadence when a frame runs slightly long instead
      // of clamping every shot to the frame boundary. Still at most one shot
      // per frame so the server never sees two shots with the same timestamp.
      lastShotAt =
        lastShotAt === 0 ? now : lastShotAt + spec.fireIntervalMs;
      if (now - lastShotAt >= spec.fireIntervalMs) {
        lastShotAt = now;
      }
    }
    triggerWasDown = shooting;
  } else {
    input.consumeLookDelta();
    triggerWasDown = false;
  }

  if (offlineGame && active && !paused) {
    offlineGame.update(Date.now(), delta);
    syncState(offlineGame.getState(), true);
  }

  if (dead && respawnAt > 0) {
    hud.updateDeathCountdown(respawnAt);
  }
  if (matchOver) {
    hud.updateMatchRestart();
  }

  if (online && socket?.connected && now - lastPingAt > 2000) {
    const client = socket;
    lastPingAt = now;
    const sentAt = performance.now();
    client.timeout(1800).emit("client_ping", (error) => {
      if (socket !== client || !online) return;
      rtt = error ? null : Math.round(performance.now() - sentAt);
      hud.setPing(rtt === null ? "--" : `${rtt} MS`);
    });
  }
  if (arenaFeedbackUntil && now >= arenaFeedbackUntil) {
    arenaFeedbackUntil = 0;
    arenaFeedback.textContent = "";
  }
  diagnostics.hidden = !active || !preferences.diagnostics;
  if (!diagnostics.hidden) {
    const interval = frameSeconds * 1000;
    frameMs = frameMs ? frameMs * 0.9 + interval * 0.1 : interval;
    if (now - lastDiagnosticsAt >= 500) {
      lastDiagnosticsAt = now;
      const snapshot = online && snapshotMs > 0 && now - lastSnapshotAt < 1000
        ? `${Math.round(snapshotMs)} ms (${(1000 / snapshotMs).toFixed(1)} Hz)`
        : "—";
      diagnostics.textContent = `Frame ${frameMs.toFixed(1)} ms · RTT ${rtt === null ? "—" : `${rtt} ms`} · Snapshots ${snapshot}`;
    }
  }

  hud.setLockHint(
    active &&
      !paused &&
      !matchOver &&
      !searchMode &&
      !IS_TOUCH_DEVICE &&
      document.pointerLockElement === null,
  );

  updateCamera(delta);
  effects.update(delta);
  remotes.updateVisuals(delta);
  grenades.update(delta);
  world.damage.update();
  pickups.update(delta, IS_TOUCH_DEVICE ? camera.position : undefined);
  world.render(canControl ? frameSeconds : 0);
}

function onResize(): void {
  updateViewportMode();
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  world.resize(window.innerWidth, window.innerHeight);
}

const clock = new THREE.Clock();

hud.bindMenu({
  offlineTdm: () => {
    void enterImmersiveMode();
    startOffline("tdm");
  },
  offlineFfa: () => {
    void enterImmersiveMode();
    startOffline("ffa");
  },
  onlineTdm: () => {
    void enterImmersiveMode();
    startOnline("tdm");
  },
  onlineFfa: () => {
    void enterImmersiveMode();
    startOnline("ffa");
  },
});

hud.bindGame({
  resume: resumeGame,
  leave: leaveToMenu,
  cancelSearch,
  pause: pauseGame,
  selectWeapon: requestWeapon,
});

roomPanel.bind((action) => {
  if (action.type === "create" || action.type === "join" || action.type === "start") {
    void enterImmersiveMode();
  }
  sendRoomAction(action);
}, leaveToMenu);
document.querySelector("#play-friends")?.addEventListener("click", () => openFriends());

document.body.classList.toggle("touch", IS_TOUCH_DEVICE);
updateViewportMode();
orientationFullscreenButton?.addEventListener("click", () => {
  void enterImmersiveMode();
});
localPlayer.reset({ x: 0, y: 0, z: 10 });
resetScopeIndex("ak47");
hud.showMenu();
hud.setConnection("LOCAL");
hud.setPing("--");
input.setEnabled(false);
const inviteCode = new URL(location.href).searchParams.get("room");
if (inviteCode) openFriends(inviteCode.slice(0, 6));

canvas.addEventListener("click", () => {
  if (active && !paused && !matchOver && !IS_TOUCH_DEVICE) {
    requestPointerLock();
  }
});

document.addEventListener("pointerlockchange", () => {
  if (document.pointerLockElement === canvas) {
    hasLockedOnce = true;
    hud.setLockHint(false);
    if (active && !paused && !matchOver) {
      input.setEnabled(true);
    }
    return;
  }

  hud.setLockHint(active && !paused && !matchOver);
  if (hasLockedOnce && active && !paused && !matchOver) {
    pauseGame();
  }
});

document.addEventListener("pointerlockerror", () => {
  hud.setLockHint(active && !paused && !matchOver);
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) pauseGame();
});
window.addEventListener("blur", pauseGame);

window.addEventListener("resize", onResize);
window.visualViewport?.addEventListener("resize", onResize);
window.addEventListener("orientationchange", () => {
  window.setTimeout(onResize, 120);
});
screen.orientation?.addEventListener("change", () => {
  updateViewportMode();
  void lockLandscape();
});
document.addEventListener("fullscreenchange", () => {
  updateViewportMode();
  if (document.fullscreenElement) {
    void lockLandscape();
  }
});
window.requestAnimationFrame(animate);
