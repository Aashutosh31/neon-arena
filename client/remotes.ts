import * as THREE from "three";
import { CROUCH_HEIGHT, PLAYER_HEIGHT, eyeHeightForHeight } from "../shared/constants";
import { hasLineOfSight, rayPlayerDistance } from "../shared/combat";
import type { PlayerState, TeamId } from "../shared/types";
import { mergeStaticMeshes } from "./merge";
import { rayMapHit, type MapObject } from "../shared/map";

interface RemotePlayer {
  group: THREE.Group;
  targetPosition: THREE.Vector3;
  targetQuaternion: THREE.Quaternion;
  targetScaleY: number;
  legs: [THREE.Mesh, THREE.Mesh];
  grounded: boolean;
  stridePhase: number;
  fallTime: number;
  landingY: number;
  ring: THREE.Object3D;
}

const WORLD_UP = new THREE.Vector3(0, 1, 0);
const BOX_GEOMETRY = new THREE.BoxGeometry(1, 1, 1);
const VEST_GEOMETRY = new THREE.CylinderGeometry(0.33, 0.265, 0.43, 8)
  .rotateY(Math.PI / 8).scale(1, 1, 0.64);
const PAULDRON_GEOMETRY = new THREE.SphereGeometry(1, 8, 5);
const HEAD_GEOMETRY = new THREE.SphereGeometry(0.185, 10, 8);
const HELMET_GEOMETRY = new THREE.SphereGeometry(
  0.205,
  10,
  6,
  0,
  Math.PI * 2,
  0,
  Math.PI * 0.58,
);
const NECK_GEOMETRY = new THREE.CylinderGeometry(0.085, 0.1, 0.1, 8);
const RING_GEOMETRY = new THREE.RingGeometry(0.46, 0.57, 28);
const SUIT_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0x1a2633,
  emissive: 0x050c13,
  emissiveIntensity: 0.42,
  roughness: 0.72,
  metalness: 0.28,
  flatShading: true,
});
const VISOR_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0x061016,
  emissive: 0x72f3ff,
  emissiveIntensity: 1.7,
  roughness: 0.18,
  metalness: 0.72,
  flatShading: true,
});
const RIFLE_MATERIAL = new THREE.MeshStandardMaterial({
  color: 0x202833,
  emissive: 0x080f18,
  emissiveIntensity: 0.5,
  roughness: 0.42,
  metalness: 0.62,
  flatShading: true,
});

const TEAM_MATERIALS: Record<TeamId, THREE.MeshStandardMaterial> = {
  alpha: new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x0b6b7a,
    emissiveIntensity: 0.9,
    roughness: 0.46,
    metalness: 0.34,
    flatShading: true,
  }),
  bravo: new THREE.MeshStandardMaterial({
    color: 0xff7a45,
    emissive: 0x7a2d0c,
    emissiveIntensity: 0.9,
    roughness: 0.46,
    metalness: 0.34,
    flatShading: true,
  }),
  ffa: new THREE.MeshStandardMaterial({
    color: 0xc084fc,
    emissive: 0x4c1d95,
    emissiveIntensity: 0.55,
    roughness: 0.46,
    metalness: 0.34,
    flatShading: true,
  }),
};

function addBox(
  parent: THREE.Object3D,
  material: THREE.Material,
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(BOX_GEOMETRY, material);
  mesh.scale.set(width, height, depth);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function addArm(
  parent: THREE.Object3D,
  material: THREE.Material,
  side: number,
): void {
  const shoulder = new THREE.Vector3(side * 0.34, 1.4, 0);
  const elbow = new THREE.Vector3(side * 0.36, 1.075, -0.15);
  const hand = side < 0
    ? new THREE.Vector3(0.105, 1.21, -0.56)
    : new THREE.Vector3(0.235, 1.18, -0.275);
  for (const [start, end] of [[shoulder, elbow], [elbow, hand]]) {
    const axis = end.clone().sub(start);
    const limb = addBox(parent, SUIT_MATERIAL, 0.15, axis.length(), 0.16, 0, 0, 0);
    limb.position.lerpVectors(start, end, 0.5);
    limb.quaternion.setFromUnitVectors(WORLD_UP, axis.normalize());
  }
  addBox(parent, material, 0.17, 0.12, 0.18, elbow.x, elbow.y, elbow.z);
  addBox(parent, RIFLE_MATERIAL, 0.145, 0.13, 0.15, hand.x, hand.y, hand.z);
}

function buildLegGeometry(): THREE.BufferGeometry {
  const leg = new THREE.Group();
  addBox(leg, SUIT_MATERIAL, 0.21, 0.37, 0.24, 0, -0.19, 0);
  addBox(leg, SUIT_MATERIAL, 0.17, 0.32, 0.2, 0, -0.52, 0.01);
  addBox(leg, SUIT_MATERIAL, 0.22, 0.14, 0.31, 0, -0.73, -0.045);
  addBox(leg, SUIT_MATERIAL, 0.18, 0.13, 0.075, 0, -0.37, -0.105);
  addBox(leg, SUIT_MATERIAL, 0.225, 0.065, 0.31, 0, -0.823, -0.045);
  addBox(leg, SUIT_MATERIAL, 0.224, 0.052, 0.25, 0, -0.225, 0);
  mergeStaticMeshes(leg);
  return (leg.children[0] as THREE.Mesh).geometry;
}

const LEG_GEOMETRY = buildLegGeometry();

export class RemoteManager {
  private readonly scene: THREE.Scene;
  private readonly players = new Map<string, RemotePlayer>();
  private readonly groups = new Set<THREE.Group>();
  private readonly teams = new Map<THREE.Group, TeamId>();
  private readonly targets: THREE.Object3D[];

  constructor(scene: THREE.Scene, staticTargets: THREE.Object3D[], private readonly removed = new Set<MapObject>()) {
    this.scene = scene;
    this.targets = [...staticTargets];
  }

  get hittableTargets(): THREE.Object3D[] {
    return this.targets;
  }

  isRemoteObject(object: THREE.Object3D): boolean {
    let current: THREE.Object3D | null = object;
    while (current) {
      if (this.groups.has(current as THREE.Group)) {
        return true;
      }
      current = current.parent;
    }
    return false;
  }

  isEnemyObject(
    object: THREE.Object3D,
    localTeam: TeamId,
    mode: "tdm" | "ffa",
  ): boolean {
    let current: THREE.Object3D | null = object;
    while (current) {
      if (this.groups.has(current as THREE.Group)) {
        const team = this.teams.get(current as THREE.Group);
        return (
          team !== undefined && (mode === "ffa" || team !== localTeam)
        );
      }
      current = current.parent;
    }
    return false;
  }

  get(id: string): RemotePlayer | undefined {
    return this.players.get(id);
  }

  /** Match the operator under the reticle to its latest simulation position.
   * No target search outside the visible hit cylinder, or through cover. */
  alignShot(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    shooter: PlayerState,
    range: number,
  ): void {
    let target: RemotePlayer | undefined;
    let distance = range;
    for (const [id, remote] of this.players) {
      const team = this.teams.get(remote.group)!;
      if (remote.fallTime >= 0 || (team !== "ffa" && team === shooter.team)) continue;
      const hit = rayPlayerDistance(origin, direction, {
        id, team, health: 1, position: remote.group.position,
        height: PLAYER_HEIGHT * remote.group.scale.y / 1.04,
      });
      if (hit && hit.distance < distance) {
        distance = hit.distance;
        target = remote;
      }
    }
    if (!target || distance < 0.5) return;
    const contact = origin.clone().addScaledVector(direction, distance);
    if (!hasLineOfSight(origin, contact, this.removed)) return;

    // Preserve the player's aim height, including deliberate headshots.
    const position = target.group.position;
    const depth = Math.hypot(position.x - origin.x, position.z - origin.z) /
      Math.max(0.001, Math.hypot(direction.x, direction.z));
    const point = origin.clone().addScaledVector(direction, depth);
    point.x = THREE.MathUtils.lerp(point.x, position.x, 0.55);
    point.z = THREE.MathUtils.lerp(point.z, position.z, 0.55);
    point.sub(position).add(target.targetPosition);
    const eye = new THREE.Vector3().copy(shooter.position);
    eye.y += eyeHeightForHeight(shooter.crouching ? CROUCH_HEIGHT : PLAYER_HEIGHT);
    if (!hasLineOfSight(eye, point, this.removed)) return;
    const corrected = point.sub(eye).normalize();
    // Cap the adjustment at three degrees; never snap the camera.
    if (direction.dot(corrected) >= 0.99863) direction.copy(corrected);
  }

  sync(players: PlayerState[], localId: string): void {
    const seen = new Set<string>();
    for (const player of players) {
      if (player.id === localId) {
        continue;
      }
      seen.add(player.id);
      this.update(player);
    }
    for (const id of [...this.players.keys()]) {
      if (!seen.has(id)) {
        this.remove(id);
      }
    }
  }

  update(state: PlayerState): void {
    const remote = this.players.get(state.id) ?? this.spawn(state);
    if (state.health > 0 && remote.fallTime >= 0) {
      this.respawn(state);
      return;
    }
    remote.targetPosition.set(
      state.position.x,
      state.position.y,
      state.position.z,
    );
    remote.targetQuaternion.setFromAxisAngle(
      WORLD_UP,
      state.rotation.y,
    );
    remote.targetScaleY =
      1.04 * (state.crouching ? CROUCH_HEIGHT / PLAYER_HEIGHT : 1);
    remote.grounded = state.grounded;
    this.setAlive(remote, state.health > 0);
  }

  respawn(state: PlayerState): void {
    const remote = this.players.get(state.id) ?? this.spawn(state);
    remote.targetPosition.set(
      state.position.x,
      state.position.y,
      state.position.z,
    );
    remote.targetQuaternion.setFromAxisAngle(
      WORLD_UP,
      state.rotation.y,
    );
    remote.targetScaleY =
      1.04 * (state.crouching ? CROUCH_HEIGHT / PLAYER_HEIGHT : 1);
    remote.group.position.copy(remote.targetPosition);
    remote.group.quaternion.copy(remote.targetQuaternion);
    remote.group.scale.y = remote.targetScaleY;
    remote.grounded = state.grounded;
    remote.stridePhase = 0;
    for (const leg of remote.legs) leg.rotation.set(0, 0, 0);
    this.setAlive(remote, true);
  }

  fall(id: string): void {
    const remote = this.players.get(id);
    if (remote) {
      this.setAlive(remote, false);
    }
  }

  remove(id: string): void {
    const remote = this.players.get(id);
    if (!remote) {
      return;
    }
    this.scene.remove(remote.group);
    this.players.delete(id);
    this.groups.delete(remote.group);
    this.teams.delete(remote.group);
    const index = this.targets.indexOf(remote.group);
    if (index !== -1) {
      this.targets.splice(index, 1);
    }
  }

  clear(): void {
    for (const id of [...this.players.keys()]) {
      this.remove(id);
    }
  }

  updateVisuals(delta: number): void {
    const blend = 1 - Math.exp(-29 * delta);
    for (const remote of this.players.values()) {
      if (!remote.group.visible) continue;
      if (remote.fallTime >= 0) {
        remote.fallTime += delta;
        const t = Math.min(1, remote.fallTime / 0.52);
        const tilt = t * t * Math.PI / 2;
        remote.group.quaternion.copy(remote.targetQuaternion);
        remote.group.rotateX(tilt);
        remote.group.position.y = Math.max(
          remote.landingY,
          remote.targetPosition.y - 12 * remote.fallTime ** 2,
        ) + 0.31 * Math.sin(tilt);
        remote.legs[0].rotation.x = -0.14 * t;
        remote.legs[1].rotation.z = 0.22 * t;
        if (remote.fallTime >= 1.65) remote.group.visible = false;
        continue;
      }
      const { position, quaternion } = remote.group;
      const dx = (remote.targetPosition.x - position.x) * blend;
      const dz = (remote.targetPosition.z - position.z) * blend;
      remote.group.position.lerp(remote.targetPosition, blend);
      remote.group.quaternion.slerp(remote.targetQuaternion, blend);
      remote.group.scale.y = THREE.MathUtils.lerp(
        remote.group.scale.y,
        remote.targetScaleY,
        blend,
      );
      // Project actual travel into the operator's facing direction, so
      // strafing, backpedalling and standing against cover look different.
      const distance = Math.hypot(dx, dz);
      if (remote.grounded) remote.stridePhase += distance * 2.1;
      const swing = Math.sin(remote.stridePhase) * Math.min(0.58, distance / Math.max(0.001, delta * 9));
      const sin = 2 * quaternion.y * quaternion.w;
      const cos = 1 - 2 * quaternion.y * quaternion.y;
      const scale = swing / Math.max(0.0001, distance);
      const forward = remote.grounded ? -(dx * sin + dz * cos) * scale : 0.32;
      const side = remote.grounded ? (dx * cos - dz * sin) * scale * 0.55 : 0;
      for (let i = 0; i < 2; i += 1) {
        const leg = remote.legs[i];
        const sign = i === 0 ? 1 : -1;
        leg.rotation.x += (sign * forward - leg.rotation.x) * blend;
        leg.rotation.z += (sign * side - leg.rotation.z) * blend;
      }
    }
  }

  // Clones share the merged geometry and materials, even across rematches.
  private readonly operators = new Map<TeamId, THREE.Group>();

  private buildOperator(team: TeamId): THREE.Group {
    const group = new THREE.Group();
    const material = TEAM_MATERIALS[team];

    addBox(group, material, 0.48, 0.22, 0.3, 0, 0.86, 0);
    addBox(group, SUIT_MATERIAL, 0.52, 0.24, 0.31, 0, 1.05, 0);
    const vest = new THREE.Mesh(VEST_GEOMETRY, material);
    vest.position.y = 1.29;
    group.add(vest);
    addBox(group, RIFLE_MATERIAL, 0.35, 0.26, 0.08, 0, 1.31, -0.178);
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Mesh(PAULDRON_GEOMETRY, material);
      shoulder.scale.set(0.134, 0.127, 0.165);
      shoulder.position.set(side * 0.34, 1.41, 0);
      group.add(shoulder);
      addBox(group, RIFLE_MATERIAL, 0.028, 0.105, 0.17, side * 0.446, 1.41, 0).rotation.z = -side * 0.28;
      addBox(group, material, 0.032, 0.032, 0.124, side * 0.455, 1.41, 0);
      addBox(group, SUIT_MATERIAL, 0.076, 0.045, 0.39, side * 0.2, 1.495, 0);
      addBox(group, SUIT_MATERIAL, 0.125, 0.17, 0.105, side * 0.078, 1.12, -0.19);
      addBox(group, material, 0.115, 0.026, 0.012, side * 0.078, 1.16, -0.245);
      addBox(group, RIFLE_MATERIAL, 0.11, 0.15, 0.19, side * 0.264, 0.91, 0);
      addBox(group, material, 0.064, 0.32, 0.03, side * 0.15, 1.24, 0.32);
    }
    addBox(group, VISOR_MATERIAL, 0.16, 0.025, 0.025, 0, 1.34, 0.32);
    addBox(group, SUIT_MATERIAL, 0.08, 0.36, 0.05, -0.2, 1.29, -0.18);
    addBox(group, SUIT_MATERIAL, 0.08, 0.36, 0.05, 0.2, 1.29, -0.18);
    addBox(group, VISOR_MATERIAL, 0.16, 0.034, 0.035, 0, 1.39, -0.22);
    addBox(group, SUIT_MATERIAL, 0.42, 0.4, 0.16, 0, 1.24, 0.24);
    addBox(group, RIFLE_MATERIAL, 0.078, 0.23, 0.09, -0.228, 1.311, 0.184);
    addBox(group, SUIT_MATERIAL, 0.012, 0.225, 0.012, -0.228, 1.53, 0.184);
    for (let i = 0; i < 3; i++) {
      addBox(group, RIFLE_MATERIAL, 0.23, 0.024, 0.02, 0, 1.14 + i * 0.055, 0.32);
    }

    const neck = new THREE.Mesh(NECK_GEOMETRY, SUIT_MATERIAL);
    neck.position.y = 1.54;
    group.add(neck);

    const head = new THREE.Mesh(HEAD_GEOMETRY, SUIT_MATERIAL);
    head.position.y = 1.67;
    group.add(head);

    const helmet = new THREE.Mesh(HELMET_GEOMETRY, material);
    helmet.position.y = 1.68;
    group.add(helmet);
    addBox(group, RIFLE_MATERIAL, 0.305, 0.03, 0.115, 0, 1.746, -0.165).rotation.x = -0.1;
    addBox(group, SUIT_MATERIAL, 0.074, 0.069, 0.087, 0, 1.789, -0.151);
    addBox(group, material, 0.106, 0.037, 0.03, 0, 1.714, 0.19);

    addBox(group, RIFLE_MATERIAL, 0.31, 0.107, 0.072, 0, 1.685, -0.177);
    addBox(group, VISOR_MATERIAL, 0.265, 0.048, 0.02, 0, 1.685, -0.211);
    addBox(group, SUIT_MATERIAL, 0.18, 0.097, 0.09, 0, 1.59, -0.15);
    for (const side of [-1, 1]) {
      addBox(group, RIFLE_MATERIAL, 0.065, 0.145, 0.128, side * 0.182, 1.665, 0);
      addBox(group, material, 0.035, 0.08, 0.056, side * 0.071, 1.59, -0.18).rotation.z = side * 0.32;
    }

    addArm(group, material, -1);
    addArm(group, material, 1);

    const weapon = new THREE.Group();
    weapon.position.set(0.19, 1.33, -0.37);
    weapon.scale.setScalar(0.81);
    addBox(weapon, RIFLE_MATERIAL, 0.13, 0.14, 0.62, 0, -0.02, -0.18);
    addBox(weapon, RIFLE_MATERIAL, 0.055, 0.055, 0.38, 0, 0.01, -0.66);
    addBox(weapon, RIFLE_MATERIAL, 0.045, 0.045, 0.3, 0, 0.015, -0.9);
    addBox(weapon, RIFLE_MATERIAL, 0.062, 0.062, 0.09, 0, 0.015, -1.06);
    addBox(weapon, material, 0.066, 0.014, 0.028, 0, 0.015, -1.02);
    addBox(weapon, RIFLE_MATERIAL, 0.1, 0.16, 0.22, 0, -0.03, 0.2);
    addBox(weapon, RIFLE_MATERIAL, 0.09, 0.12, 0.16, 0, -0.02, 0.34);
    addBox(weapon, RIFLE_MATERIAL, 0.09, 0.2, 0.13, 0, -0.17, -0.17);
    addBox(weapon, material, 0.055, 0.035, 0.38, 0, 0.075, -0.24);
    addBox(weapon, RIFLE_MATERIAL, 0.055, 0.07, 0.14, 0, 0.115, -0.2);
    addBox(weapon, VISOR_MATERIAL, 0.036, 0.036, 0.01, 0, 0.115, -0.272);
    group.add(weapon);

    const ring = new THREE.Mesh(
      RING_GEOMETRY,
      new THREE.MeshBasicMaterial({
        color: material.color,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    group.scale.setScalar(1.04);
    mergeStaticMeshes(group);
    ring.name = "team-ring";
    group.add(ring);
    this.operators.set(team, group);
    return group;
  }

  private spawn(state: PlayerState): RemotePlayer {
    const group = (this.operators.get(state.team) ?? this.buildOperator(state.team)).clone();
    const legs: [THREE.Mesh, THREE.Mesh] = [
      new THREE.Mesh(LEG_GEOMETRY, SUIT_MATERIAL),
      new THREE.Mesh(LEG_GEOMETRY, SUIT_MATERIAL),
    ];
    legs[0].position.set(-0.14, 0.86, 0);
    legs[1].position.set(0.14, 0.86, 0);
    group.add(...legs);

    group.position.set(
      state.position.x,
      state.position.y,
      state.position.z,
    );
    const targetQuaternion = new THREE.Quaternion().setFromAxisAngle(
      WORLD_UP,
      state.rotation.y,
    );
    group.quaternion.copy(targetQuaternion);
    this.scene.add(group);

    const remote: RemotePlayer = {
      group,
      legs,
      grounded: state.grounded,
      stridePhase: 0,
      fallTime: -1,
      landingY: 0,
      ring: group.getObjectByName("team-ring")!,
      targetPosition: group.position.clone(),
      targetQuaternion,
      targetScaleY: 1.04,
    };
    this.players.set(state.id, remote);
    this.groups.add(group);
    this.teams.set(group, state.team);
    this.setAlive(remote, state.health > 0);
    return remote;
  }

  private setAlive(remote: RemotePlayer, alive: boolean): void {
    const index = this.targets.indexOf(remote.group);
    if (alive) {
      remote.fallTime = -1;
      remote.group.visible = remote.ring.visible = true;
      if (index === -1) {
        this.targets.push(remote.group);
      }
      return;
    }
    if (index !== -1) {
      this.targets.splice(index, 1);
      remote.fallTime = 0;
      remote.ring.visible = false;
      const { x, y, z } = remote.targetPosition;
      const ground = rayMapHit({ x, y: y + 0.03, z }, { x: 0, y: -1, z: 0 }, y + 0.04, this.removed);
      remote.landingY = ground ? y + 0.03 - ground.distance : 0;
    } else if (remote.fallTime < 0) {
      // A late join may already see a dead player in its initial snapshot.
      remote.group.visible = false;
      remote.fallTime = 1.65;
    }
  }
}
