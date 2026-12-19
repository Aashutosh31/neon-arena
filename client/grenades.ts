import * as THREE from "three";
import type {
  GrenadeExplodedPayload,
  GrenadeState,
  GrenadeThrownPayload,
  Vec3,
} from "../shared/types";
import type { GameAudio } from "./audio";
import type { DamageView } from "./damage";
import { fragModel } from "./frag";
import { rayMapHit } from "../shared/map";

const GRENADE_RING_GEOMETRY = new THREE.RingGeometry(0.15, 0.23, 18);

function puffTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext("2d")!;
  for (let i = 0; i < 150; i++) {
    const angle = Math.random() * Math.PI * 2, r = Math.random() * 34;
    const x = 48 + Math.cos(angle) * r, y = 48 + Math.sin(angle) * r;
    const cloud = ctx.createRadialGradient(x, y, 0, x, y, 8 + Math.random() * 9);
    cloud.addColorStop(0, "#ffffff80");
    cloud.addColorStop(1, "#ffffff00");
    ctx.fillStyle = cloud;
    ctx.fillRect(x - 17, y - 17, 34, 34);
  }
  return new THREE.CanvasTexture(canvas);
}

const RING_MATERIAL = new THREE.MeshBasicMaterial({
  color: 0xff7a2f,
  transparent: true,
  opacity: 0.65,
  side: THREE.DoubleSide,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
});

interface LiveGrenade {
  group: THREE.Group;
  body: THREE.Group;
  ring: THREE.Mesh;
  target: THREE.Vector3;
  fuseRemaining: number;
}

interface Particle {
  sprite: THREE.Sprite;
  velocity: THREE.Vector3;
  kind: "dust" | "flash" | "spark";
  age: number;
  lifetime: number;
}

export class GrenadeManager {
  private readonly live = new Map<string, LiveGrenade>();
  private readonly particles: Particle[] = [];
  private readonly marks: THREE.Mesh[] = [];
  private readonly texture = puffTexture();
  private readonly burn = new THREE.MeshBasicMaterial({
    map: this.texture, transparent: true, depthWrite: false, color: 0x080606, opacity: 0.89,
  });
  private readonly plane = new THREE.PlaneGeometry(4.5, 4.5);
  private cursor = 0;
  private shake = 0;
  extraEffects = true;
  private elapsed = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly audio: GameAudio,
    private readonly camera: THREE.Camera,
    private readonly damage: DamageView,
  ) {
    damage.onCollapse = point => {
      this.audio.playCollapse(Math.hypot(
        point.x - camera.position.x, point.y - camera.position.y, point.z - camera.position.z,
      ));
      if (this.extraEffects) this.particle(point, "dust");
    };
  }

  spawn(payload: GrenadeThrownPayload): void {
    const grenade = this.ensure(payload.id, payload.position);
    grenade.target.set(
      payload.position.x,
      payload.position.y,
      payload.position.z,
    );
    grenade.fuseRemaining = 1800;
    this.audio.playGrenadeThrow();
  }

  sync(states: GrenadeState[]): void {
    const seen = new Set<string>();
    for (const state of states) {
      seen.add(state.id);
      const grenade = this.ensure(state.id, state.position);
      grenade.target.set(
        state.position.x,
        state.position.y,
        state.position.z,
      );
      grenade.fuseRemaining = state.fuseRemaining;
    }
    for (const id of [...this.live.keys()]) {
      if (!seen.has(id)) {
        this.removeGrenade(id);
      }
    }
  }

  explode(payload: GrenadeExplodedPayload): void {
    this.removeGrenade(payload.id);
    const point = new THREE.Vector3().copy(payload.position);
    const distance = this.camera.position.distanceTo(point);
    this.audio.playExplosion(distance, this.extraEffects);
    this.particle(point, "flash");
    if (!this.extraEffects) return;
    this.shake = Math.max(this.shake, 1 - distance / (payload.radius * 2.5));
    this.damage.burst(point);
    for (let i = 0; i < 7; i++) this.particle(point, "dust");
    for (let i = 0; i < 10; i++) this.particle(point, "spark");
    const ground = rayMapHit(point, { x: 0, y: -1, z: 0 }, 2, this.damage.removed);
    if (!ground && point.y < 2) {
      const mark = this.marks.length >= 12 ? this.marks.shift()! :
        new THREE.Mesh(this.plane, this.burn);
      mark.rotation.set(-Math.PI / 2, 0, Math.random() * 6);
      mark.position.set(point.x, 0.066, point.z);
      this.scene.add(mark);
      this.marks.push(mark);
    }
  }

  private particle(point: Vec3, kind: Particle["kind"]): void {
    const index = this.cursor++ % 48;
    let part = this.particles[index];
    if (!part) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: this.texture, depthWrite: false, toneMapped: false,
      }));
      this.scene.add(sprite);
      part = { sprite, velocity: new THREE.Vector3(), age: 0, lifetime: 0, kind };
      this.particles.push(part);
    }
    const { sprite, velocity } = part;
    part.age = 0;
    part.kind = kind;
    part.lifetime = kind === "flash" ? 0.23 : kind === "spark" ? 0.48 : 1.85;
    velocity.set(Math.random() - 0.5, 0.12 + Math.random() * 0.65, Math.random() - 0.5)
      .multiplyScalar(kind === "spark" ? 19 : kind === "dust" ? 5 : 0);
    sprite.visible = true;
    sprite.position.copy(point);
    sprite.material.rotation = Math.random() * Math.PI * 2;
    sprite.material.blending = kind === "dust" ? THREE.NormalBlending : THREE.AdditiveBlending;
    sprite.material.color.setHex(kind === "dust" ? 0x766c62 : kind === "spark" ? 0xffad44 : 0xffedac);
  }

  update(delta: number): void {
    this.elapsed += delta;
    const blend = 1 - Math.exp(-22 * Math.max(delta, 1 / 240));

    for (const grenade of this.live.values()) {
      const travel = grenade.group.position.distanceTo(grenade.target) * blend;
      grenade.group.position.lerp(grenade.target, blend);
      const urgent = grenade.fuseRemaining < 700;
      const pulse =
        1 + Math.sin(this.elapsed * (urgent ? 38 : 18)) * (urgent ? 0.2 : 0.08);
      grenade.ring.scale.setScalar(pulse);
      grenade.body.rotation.x += travel * 1.8;
      grenade.body.rotation.z += travel * 0.6;
      grenade.fuseRemaining = Math.max(0, grenade.fuseRemaining - delta * 1000);
    }

    if (this.shake > 0) {
      this.camera.rotation.z += Math.sin(this.elapsed * 75) * this.shake * 0.035;
      this.camera.position.y += Math.cos(this.elapsed * 92) * this.shake * 0.065;
      this.shake = Math.max(0, this.shake - delta * 2.6);
    }
    for (const part of this.particles) {
      const { sprite, velocity, kind } = part;
      if (!sprite.visible) continue;
      part.age += delta;
      const t = part.age / part.lifetime;
      if (t >= 1) {
        sprite.visible = false;
        continue;
      }
      sprite.position.addScaledVector(velocity, delta);
      if (kind === "spark") {
        velocity.y -= delta * 24;
        sprite.scale.set(0.09, 0.58, 1);
        sprite.material.opacity = 1 - t;
      } else if (kind === "flash") {
        sprite.scale.setScalar(2 + 6 * Math.sqrt(t));
        sprite.material.opacity = (1 - t) ** 2;
        sprite.material.color.setRGB(1, 0.86 - 0.75 * t, 0.48 * (1 - t));
      } else {
        velocity.multiplyScalar(Math.exp(-delta * 2));
        sprite.scale.setScalar(1 + 5 * Math.sqrt(t));
        sprite.material.opacity = Math.min(1, t * 11) * (1 - t) * 0.67;
      }
    }
  }

  clear(): void {
    for (const id of [...this.live.keys()]) {
      this.removeGrenade(id);
    }
    for (const { sprite } of this.particles) sprite.visible = false;
    for (const mark of this.marks) this.scene.remove(mark);
    this.marks.length = 0;
    this.shake = 0;
    this.damage.clear();
  }

  private ensure(
    id: string,
    position: { x: number; y: number; z: number },
  ): LiveGrenade {
    const existing = this.live.get(id);
    if (existing) {
      return existing;
    }
    const group = new THREE.Group();
    const body = fragModel.clone();
    const ring = new THREE.Mesh(GRENADE_RING_GEOMETRY, RING_MATERIAL);
    ring.rotation.x = -Math.PI / 2;
    group.add(body, ring);
    group.position.set(position.x, position.y, position.z);
    this.scene.add(group);
    const grenade = {
      group,
      body,
      ring,
      target: group.position.clone(),
      fuseRemaining: 1800,
    };
    this.live.set(id, grenade);
    return grenade;
  }

  private removeGrenade(id: string): void {
    const grenade = this.live.get(id);
    if (!grenade) {
      return;
    }
    this.scene.remove(grenade.group);
    this.live.delete(id);
  }
}
