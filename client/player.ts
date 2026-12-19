import * as THREE from "three";
import {
  ARENA_LIMIT,
  MAX_MOVE_SPEED,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
} from "../shared/constants";
import { simulateMovement, type MovementModifiers } from "../shared/movement";
import type {
  GameRules,
  MovementInput,
  MovementState,
  Vec3,
  WeaponId,
} from "../shared/types";
import { WEAPONS, WEAPON_ORDER } from "../shared/weapons";
import type { InputManager } from "./input";
import { mergeStaticMeshes } from "./merge";

export class Player {
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly mesh: THREE.Mesh;

  private readonly movementState: MovementState;
  private readonly movementInput: MovementInput;
  private modifiers: MovementModifiers = {};

  constructor(position = new THREE.Vector3(), color = 0xff00ff) {
    this.position.copy(position);

    this.movementState = {
      position: this.position,
      velocity: this.velocity,
      grounded: true,
      height: PLAYER_HEIGHT,
      accumulator: 0,
    };
    this.movementInput = {
      forward: false,
      backward: false,
      left: false,
      right: false,
      jump: false,
      yaw: 0,
      ads: false,
      sprint: false,
      crouch: false,
    };

    const geometry = new THREE.CapsuleGeometry(
      PLAYER_RADIUS,
      PLAYER_HEIGHT - PLAYER_RADIUS * 2,
      4,
      8,
    );
    const material = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.6,
      flatShading: true,
      roughness: 0.6,
      metalness: 0,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.syncMesh();
  }

  get isGrounded(): boolean {
    return this.movementState.grounded;
  }

  get yaw(): number {
    return this.movementInput.yaw;
  }

  setRules(rules: GameRules): void {
    this.modifiers = {
      speedMultiplier: rules.speedMultiplier,
      gravityMultiplier: rules.gravityMultiplier,
    };
  }

  reset(position: Vec3): void {
    this.position.set(position.x, position.y, position.z);
    this.velocity.set(0, 0, 0);
    this.movementState.grounded = true;
    this.movementState.accumulator = 0;
    this.syncMesh();
  }

  snapTo(position: Vec3): void {
    this.position.set(position.x, position.y, position.z);
    this.syncMesh();
  }

  smoothTo(target: THREE.Vector3, blend: number): void {
    this.position.lerp(target, blend);
    this.syncMesh();
  }

  update(
    delta: number,
    input: InputManager,
    cameraDirection: THREE.Vector3,
  ): void {
    this.movementInput.forward = input.isMovingForward();
    this.movementInput.backward = input.isMovingBackward();
    this.movementInput.left = input.isMovingLeft();
    this.movementInput.right = input.isMovingRight();
    this.movementInput.jump = input.isJumping();
    this.movementInput.ads = input.isAiming();

    const horizontalSq =
      cameraDirection.x * cameraDirection.x +
      cameraDirection.z * cameraDirection.z;
    if (horizontalSq > 1e-8) {
      this.movementInput.yaw = Math.atan2(
        -cameraDirection.x,
        -cameraDirection.z,
      );
    }

    simulateMovement(
      this.movementState,
      this.movementInput,
      delta,
      this.modifiers,
    );

    if (this.position.x < -ARENA_LIMIT) {
      this.position.x = -ARENA_LIMIT;
      this.velocity.x = 0;
    } else if (this.position.x > ARENA_LIMIT) {
      this.position.x = ARENA_LIMIT;
      this.velocity.x = 0;
    }

    if (this.position.z < -ARENA_LIMIT) {
      this.position.z = -ARENA_LIMIT;
      this.velocity.z = 0;
    } else if (this.position.z > ARENA_LIMIT) {
      this.position.z = ARENA_LIMIT;
      this.velocity.z = 0;
    }

    this.syncMesh();
  }

  private syncMesh(): void {
    this.mesh.position.set(
      this.position.x,
      this.position.y + PLAYER_HEIGHT / 2,
      this.position.z,
    );
  }
}

interface GunPart {
  object: THREE.Object3D;
  restPosition: THREE.Vector3;
  restRotation: THREE.Euler;
  positionKick: THREE.Vector3;
  rotationKick: THREE.Vector3;
  amount: number;
}

interface GunModel {
  group: THREE.Group;
  supportHand: THREE.Group;
  handRest: THREE.Vector3;
  magazine: THREE.Group | null;
  magazineZ: number;
  flash: THREE.Group;
  flashMaterials: THREE.SpriteMaterial[];
  basePosition: THREE.Vector3;
  adsPosition: THREE.Vector3;
  accentMaterial: THREE.MeshStandardMaterial;
  parts: GunPart[];
  flashScale: number;
  flashDuration: number;
}

let flashStarTexture: THREE.CanvasTexture | null = null;
let flashGlowTexture: THREE.CanvasTexture | null = null;

function walnutGrain(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#efdfd3";
  ctx.fillRect(0, 0, 128, 128);
  for (let row = -4; row < 132; row += 2) {
    ctx.strokeStyle = row % 6 ? "#75351937" : "#60240f66";
    ctx.lineWidth = row % 8 ? 0.8 : 1.8;
    ctx.beginPath();
    for (let x = 0; x <= 128; x += 4) {
      ctx.lineTo(x, row + 2 * Math.sin(x / 17 + row / 9) + Math.sin(x / 8 + row / 6));
    }
    ctx.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

function getFlashStarTexture(): THREE.CanvasTexture {
  if (flashStarTexture) {
    return flashStarTexture;
  }
  const size = 128;
  const center = size / 2;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context) {
    const glow = context.createRadialGradient(
      center,
      center,
      1,
      center,
      center,
      center,
    );
    glow.addColorStop(0, "rgba(255,255,255,1)");
    glow.addColorStop(0.22, "rgba(255,255,255,0.92)");
    glow.addColorStop(0.5, "rgba(255,255,255,0.26)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, size, size);

    context.translate(center, center);
    for (let index = 0; index < 6; index += 1) {
      const angle = (index / 6) * Math.PI * 2 + Math.random() * 0.3;
      const length = center * (0.55 + Math.random() * 0.45);
      const width = 3 + Math.random() * 4;
      context.save();
      context.rotate(angle);
      const spike = context.createLinearGradient(0, 0, length, 0);
      spike.addColorStop(0, "rgba(255,255,255,0.95)");
      spike.addColorStop(0.55, "rgba(255,255,255,0.35)");
      spike.addColorStop(1, "rgba(255,255,255,0)");
      context.fillStyle = spike;
      context.beginPath();
      context.moveTo(0, -width);
      context.lineTo(length, 0);
      context.lineTo(0, width);
      context.closePath();
      context.fill();
      context.restore();
    }
  }
  flashStarTexture = new THREE.CanvasTexture(canvas);
  flashStarTexture.colorSpace = THREE.SRGBColorSpace;
  return flashStarTexture;
}

function getFlashGlowTexture(): THREE.CanvasTexture {
  if (flashGlowTexture) {
    return flashGlowTexture;
  }
  const size = 64;
  const center = size / 2;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context) {
    const glow = context.createRadialGradient(
      center,
      center,
      1,
      center,
      center,
      center,
    );
    glow.addColorStop(0, "rgba(255,255,255,1)");
    glow.addColorStop(0.35, "rgba(255,255,255,0.6)");
    glow.addColorStop(0.7, "rgba(255,255,255,0.16)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = glow;
    context.fillRect(0, 0, size, size);
  }
  flashGlowTexture = new THREE.CanvasTexture(canvas);
  flashGlowTexture.colorSpace = THREE.SRGBColorSpace;
  return flashGlowTexture;
}

export class Gun {
  readonly object = new THREE.Group();

  private readonly models = new Map<WeaponId, GunModel>();
  private current: WeaponId = "ak47";
  private aiming = false;
  private recoil = 0;
  private swayX = 0;
  private swayY = 0;
  private swayTargetX = 0;
  private swayTargetY = 0;
  private bobPhase = 0;
  private motionAmount = 0;
  private motionTarget = 0;
  private motionGrounded = true;
  private sprintAmount = 0;
  private sprintTarget = 0;
  private landingDip = 0;
  private flashRemaining = 0;
  private reloadRemaining = 0;
  private reloadDuration = 0;
  private switchRemaining = 0;
  private readonly euler = new THREE.Euler();
  private readonly compact: boolean;
  private readonly muzzleLight = new THREE.PointLight(0xffc089, 0, 5.5, 2);
  private readonly darkMaterial = new THREE.MeshStandardMaterial({
    color: 0x3a4350,
    emissive: 0x0e1a26,
    emissiveIntensity: 0.85,
    roughness: 0.5,
    metalness: 0.45,
    envMapIntensity: 1.15,
    flatShading: true,
  });
  private readonly metalMaterial = new THREE.MeshStandardMaterial({
    color: 0x98a3b4,
    emissive: 0x0d1621,
    emissiveIntensity: 0.45,
    roughness: 0.37,
    metalness: 0.72,
    envMapIntensity: 1.25,
    flatShading: true,
  });
  private readonly polymerMaterial = new THREE.MeshStandardMaterial({
    color: 0x252e3a,
    emissive: 0x0a1219,
    emissiveIntensity: 0.75,
    roughness: 0.9,
    metalness: 0.1,
    flatShading: true,
  });
  private readonly brassMaterial = new THREE.MeshStandardMaterial({
    color: 0xd8ad55,
    emissive: 0x2f2006,
    emissiveIntensity: 0.9,
    roughness: 0.34,
    metalness: 0.86,
    flatShading: true,
  });
  private readonly gripMaterial = new THREE.MeshStandardMaterial({
    color: 0x424b59,
    emissive: 0x0b141d,
    emissiveIntensity: 0.7,
    roughness: 0.82,
    metalness: 0.1,
    flatShading: true,
  });
  private readonly gloveMaterial = new THREE.MeshStandardMaterial({
    color: 0x4a5361,
    emissive: 0x0a1219,
    emissiveIntensity: 0.6,
    roughness: 0.76,
    metalness: 0.08,
    flatShading: true,
  });

  private readonly glove = this.buildGlove();

  private buildGlove(): THREE.Group {
    const glove = new THREE.Group();
    const pad = (w: number, h: number, d: number, x: number, y: number, z: number,
      material = this.gloveMaterial) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(x, y, z);
      glove.add(mesh);
      return mesh;
    };
    pad(0.105, 0.086, 0.15, -0.028, 0, 0);
    pad(0.044, 0.095, 0.09, -0.068, 0.045, 0.018).rotation.x = -0.48;
    for (let i = 0; i < 4; i++) {
      const z = -0.061 + i * 0.037;
      pad(0.095, 0.035, 0.032, 0.017, 0.012, z).rotation.z = 0.15;
      pad(0.035, 0.058, 0.032, 0.055, 0.046, z, this.darkMaterial).rotation.z = 0.23;
    }
    pad(0.135, 0.104, 0.064, -0.085, -0.037, 0.087, this.darkMaterial).rotation.y = -0.66;
    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.063, 0.095, 0.46, 9), this.darkMaterial,
    );
    sleeve.position.set(-0.227, -0.134, 0.228);
    sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0.68, -1).normalize());
    glove.add(sleeve);
    for (const offset of [0.04, 0.12]) {
      const cuff = new THREE.Mesh(
        new THREE.CylinderGeometry(0.081, 0.084, 0.025, 9), this.gloveMaterial,
      );
      cuff.quaternion.copy(sleeve.quaternion);
      cuff.position.set(0, offset, 0).applyQuaternion(cuff.quaternion).add(sleeve.position);
      glove.add(cuff);
    }
    mergeStaticMeshes(glove);
    return glove;
  }

  constructor(compact = false) {
    this.compact = compact;
    this.object.scale.setScalar(compact ? 0.85 : 0.94);
    this.muzzleLight.position.set(0, 0, -0.9);
    this.object.add(this.muzzleLight);
    for (const weapon of WEAPON_ORDER) {
      const model = this.buildModel(weapon);
      this.models.set(weapon, model);
      this.object.add(model.group);
      model.group.visible = weapon === this.current;
    }
    this.applyTransform(1);
  }

  setWeapon(weapon: WeaponId): void {
    if (weapon === this.current) {
      return;
    }
    const previous = this.models.get(this.current);
    if (previous) previous.flash.visible = false;
    this.flashRemaining = 0;
    this.recoil = 0;
    this.current = weapon;
    this.reloadRemaining = 0;
    this.reloadDuration = 0;
    this.switchRemaining = 0.22;
    for (const [id, model] of this.models) {
      model.group.visible = id === weapon;
    }
  }

  get weapon(): WeaponId {
    return this.current;
  }

  setAiming(aiming: boolean): void {
    this.aiming = aiming;
  }

  setMotion(
    lookX: number,
    lookY: number,
    speed: number,
    grounded: boolean,
    sprinting: boolean,
    crouching: boolean,
    phase: number,
  ): void {
    const scale = crouching ? 0.55 : 1;
    this.motionTarget =
      Math.min(1.45, speed / MAX_MOVE_SPEED) *
      (sprinting ? 1.25 : 1) *
      scale;
    if (grounded && !this.motionGrounded) this.landingDip = 0.055;
    this.motionGrounded = grounded;
    this.bobPhase = phase;
    this.sprintTarget = sprinting && !this.aiming && this.recoil < 0.08 ? 1 : 0;
    this.swayTargetX = Math.min(
      0.035,
      Math.max(-0.035, -lookX * 0.00042),
    );
    this.swayTargetY = Math.min(
      0.025,
      Math.max(-0.025, -lookY * 0.00034),
    );
  }

  reload(durationMs: number): void {
    if (this.reloadRemaining > 0) {
      return;
    }
    this.reloadDuration = durationMs / 1000;
    this.reloadRemaining = this.reloadDuration;
  }

  fire(recoilScale = 1): void {
    if (this.reloadRemaining > 0) {
      return;
    }
    const spec = WEAPONS[this.current];
    this.recoil = Math.max(this.recoil, spec.recoil * recoilScale);
    const model = this.models.get(this.current);
    if (!model) {
      return;
    }
    this.flashRemaining = model.flashDuration;
    model.flash.visible = true;
    model.flash.rotation.z = Math.random() * Math.PI * 2;
    model.flash.scale.setScalar(
      model.flashScale * (0.82 + Math.random() * 0.5),
    );
    for (const material of model.flashMaterials) {
      material.rotation = Math.random() * Math.PI * 2;
    }
    this.muzzleLight.position.copy(model.flash.position);
    this.muzzleLight.intensity = 2.2 + spec.recoil * 3.4;
    for (const part of model.parts) {
      part.amount = 1;
    }
  }

  muzzleWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    const model = this.models.get(this.current);
    if (!model) {
      return this.object.getWorldPosition(out);
    }
    // Only the flash and its ancestors need fresh matrices; updating the whole
    // gun subtree on every shot is wasted work.
    return model.flash.getWorldPosition(out);
  }


  update(delta: number): void {
    const model = this.models.get(this.current);
    this.recoil = THREE.MathUtils.damp(this.recoil, 0, 22, delta);
    this.motionAmount = THREE.MathUtils.damp(
      this.motionAmount,
      this.motionTarget,
      9,
      delta,
    );
    this.motionTarget = 0;
    this.swayX = THREE.MathUtils.damp(this.swayX, this.swayTargetX, 11, delta);
    this.swayY = THREE.MathUtils.damp(this.swayY, this.swayTargetY, 11, delta);
    this.swayTargetX = 0;
    this.swayTargetY = 0;
    this.sprintAmount = THREE.MathUtils.damp(this.sprintAmount, this.sprintTarget, 13, delta);
    this.landingDip *= Math.exp(-12 * delta);
    if (this.flashRemaining > 0) {
      this.flashRemaining -= delta;
      if (this.flashRemaining <= 0 && model) {
        model.flash.visible = false;
      }
    }
    this.muzzleLight.intensity = THREE.MathUtils.damp(
      this.muzzleLight.intensity,
      0,
      20,
      delta,
    );
    if (model) {
      for (const part of model.parts) {
        if (part.amount <= 0) {
          continue;
        }
        part.amount = THREE.MathUtils.damp(part.amount, 0, 30, delta);
        if (part.amount < 0.001) part.amount = 0;
        part.object.position
          .copy(part.restPosition)
          .addScaledVector(part.positionKick, part.amount);
        part.object.rotation.set(
          part.restRotation.x + part.rotationKick.x * part.amount,
          part.restRotation.y + part.rotationKick.y * part.amount,
          part.restRotation.z + part.rotationKick.z * part.amount,
        );
      }
    }

    if (this.reloadRemaining > 0) {
      this.reloadRemaining = Math.max(0, this.reloadRemaining - delta);
    }
    if (this.switchRemaining > 0) {
      this.switchRemaining = Math.max(0, this.switchRemaining - delta);
    }

    this.applyTransform(delta);
  }

  private applyTransform(delta: number): void {
    const model = this.models.get(this.current);
    if (!model) {
      return;
    }

    const target = this.aiming ? model.adsPosition : model.basePosition;
    const targetX = target.x * (this.compact ? 0.48 : 1);
    const targetZ = target.z * (this.compact ? 1.06 : 1);
    const reloadRatio =
      this.reloadDuration > 0 ? this.reloadRemaining / this.reloadDuration : 0;
    const progress = 1 - reloadRatio;
    const reach = THREE.MathUtils.smoothstep(progress, 0.04, 0.26) *
      (1 - THREE.MathUtils.smoothstep(progress, 0.71, 0.94));
    const pull = THREE.MathUtils.smoothstep(progress, 0.26, 0.44) *
      (1 - THREE.MathUtils.smoothstep(progress, 0.52, 0.71));
    const reloadDip = Math.sin(reloadRatio * Math.PI) * (model.magazine ? 0.055 : 0.12);
    model.supportHand.position.copy(model.handRest);
    if (model.magazine) {
      model.magazine.position.set(-pull * 0.055, -pull * 0.29, pull * 0.032);
      model.supportHand.position.y += (-0.21 - model.handRest.y) * reach;
      model.supportHand.position.z += (model.magazineZ - model.handRest.z) * reach;
      model.supportHand.position.add(model.magazine.position);
    } else {
      model.supportHand.position.z += reach * 0.24;
      model.supportHand.position.y -= reach * 0.08;
    }
    const switchDip = this.switchRemaining * 0.9;

    const swayScale = this.aiming ? 0.28 : 1;
    const groundedScale = this.motionGrounded ? swayScale : 0.2;
    const bobX =
      Math.cos(this.bobPhase) * 0.012 * this.motionAmount * groundedScale;
    const bobY =
      Math.sin(this.bobPhase * 2) * 0.011 * this.motionAmount * groundedScale;

    const blend = 1 - Math.exp(-(this.aiming ? 20 : 15) * delta);
    // Include motion in the target so sway doesn't accumulate at high FPS.
    this.object.position.x = THREE.MathUtils.lerp(
      this.object.position.x,
      targetX + this.swayX * swayScale + bobX - reloadDip * 0.55,
      blend,
    );
    this.object.position.y = THREE.MathUtils.lerp(
      this.object.position.y,
      target.y - reloadDip + reach * 0.115 - switchDip - this.landingDip - this.sprintAmount * 0.04
        + this.swayY * swayScale + bobY,
      blend,
    );
    this.object.position.z = THREE.MathUtils.lerp(
      this.object.position.z,
      targetZ + this.recoil * 0.15 - reach * 0.125,
      blend,
    );

    this.euler.set(
      this.recoil * 0.18 - reloadDip * 0.8 + this.swayY * swayScale - this.sprintAmount * 0.11,
      (this.aiming ? 0 : -0.1) + this.swayX * swayScale + this.sprintAmount * 0.19,
      (this.aiming ? 0 : -0.045) -
        this.recoil * 0.025 -
        this.swayX * swayScale - reloadDip * 2.6 - reach * 0.38 - this.sprintAmount * 0.16,
    );
    this.object.quaternion.setFromEuler(this.euler);
  }

  private buildModel(weapon: WeaponId): GunModel {
    const spec = WEAPONS[weapon];
    const group = new THREE.Group();
    const compactAuto = weapon === "mp5" || weapon === "mp40";
    const assaultRifle = weapon === "ak47" || weapon === "groza";
    const accentMaterial = new THREE.MeshStandardMaterial({
      color: spec.accent,
      emissive: spec.accent,
      emissiveIntensity: 1.15,
      roughness: 0.35,
      metalness: 0.3,
      flatShading: true,
    });
    const lensMaterial = new THREE.MeshBasicMaterial({
      color: spec.accent,
      toneMapped: false,
    });

    const addBox = (
      width: number,
      height: number,
      depth: number,
      x: number,
      y: number,
      z: number,
      material: THREE.Material,
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(width, height, depth),
        material,
      );
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    };

    const addCylinder = (
      radius: number,
      length: number,
      x: number,
      y: number,
      z: number,
      material: THREE.Material,
      segments = 10,
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, length, segments, 1),
        material,
      );
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(x, y, z);
      group.add(mesh);
      return mesh;
    };

    const addLens = (
      radius: number,
      x: number,
      y: number,
      z: number,
      faceForward: boolean,
    ): THREE.Mesh => {
      const lens = new THREE.Mesh(
        new THREE.CircleGeometry(radius, 18),
        lensMaterial,
      );
      lens.position.set(x, y, z);
      lens.rotation.y = faceForward ? Math.PI : 0;
      group.add(lens);
      return lens;
    };

    const addRail = (
      y: number,
      zCenter: number,
      length: number,
      material: THREE.Material,
    ): void => {
      addBox(0.06, 0.014, length, 0, y, zCenter, material);
      const teeth = Math.max(4, Math.round(length / 0.052));
      for (let index = 0; index < teeth; index += 1) {
        addBox(
          0.07,
          0.011,
          0.014,
          0,
          y + 0.012,
          zCenter - length / 2 + ((index + 0.5) * length) / teeth,
          this.darkMaterial,
        );
      }
    };

    const parts: GunPart[] = [];
    const addPart = (
      object: THREE.Object3D,
      positionKick = new THREE.Vector3(),
      rotationKick = new THREE.Vector3(),
    ): void => {
      parts.push({
        object,
        restPosition: object.position.clone(),
        restRotation: object.rotation.clone(),
        positionKick,
        rotationKick,
        amount: 0,
      });
    };

    let flashZ = -0.8;
    let supportY = -0.12;
    let supportZ = -0.4;
    const magazine = compactAuto || assaultRifle ? new THREE.Group() : null;
    const magazineZ = weapon === "groza" ? 0.12 : weapon === "mp40" ? -0.31 : -0.19;

    if (magazine) {
      const steel = this.metalMaterial;
      const dark = this.darkMaterial;
      const grip = compactAuto ? this.polymerMaterial : this.gripMaterial;
      const bullpup = weapon === "groza";
      const muzzle = weapon === "ak47" ? -1.06 : weapon === "mp40" ? -0.89 : -0.76;
      flashZ = muzzle - 0.055;
      supportY = -0.1;
      supportZ = weapon === "mp40" ? -0.31 : -0.46;
      addRail(compactAuto ? 0.082 : 0.096, -0.048, 0.38, dark);
      for (const side of [-1, 1]) {
        addBox(0.009, 0.036, 0.153, side * 0.063, 0.006, 0.068, steel);
        for (const z of [0.01, 0.122]) {
          addCylinder(0.009, 0.012, side * 0.068, 0.006, z, dark, 6).rotation.z = Math.PI / 2;
        }
        addBox(0.016, 0.035, 0.055, side * 0.04, 0.117, -0.068, dark);
      }
      addCylinder(0.018, -muzzle - 0.28, 0, 0.015, (muzzle - 0.28) / 2, steel);
      addCylinder(0.03, 0.085, 0, 0.015, muzzle, dark);
      addCylinder(0.032, 0.012, 0, 0.015, muzzle + 0.034, accentMaterial);
      addBox(0.074, 0.2, 0.095, 0, -0.14, bullpup ? -0.12 : 0.08, grip).rotation.x = 0.24;
      addBox(0.022, 0.02, 0.16, 0, -0.11, bullpup ? -0.2 : 0, steel);

      if (compactAuto) {
        const folding = weapon === "mp40";
        addCylinder(0.063, 0.52, 0, 0.016, -0.09, steel);
        addBox(0.1, 0.084, 0.46, 0, -0.035, -0.08, dark);
        for (const side of [-1, 1]) {
          addCylinder(0.014, 0.31, side * 0.048, -0.014, 0.27, steel);
          addBox(0.008, 0.012, 0.2, side * 0.062, 0.01, -0.08, accentMaterial);
        }
        addBox(0.115, 0.16, 0.035, 0, -0.05, 0.43, grip);
        if (folding) {
          addBox(0.098, 0.16, 0.103, 0, -0.086, -0.31, dark);
          magazine.add(addBox(0.068, 0.28, 0.083, 0, -0.27, -0.31, steel));
          for (let i = 0; i < 5; i++) {
            addCylinder(0.069, 0.016, 0, 0.016, 0.055 + i * 0.023, dark);
          }
          addCylinder(0.033, 0.12, 0, 0.015, -0.41, dark);
        } else {
          addBox(0.106, 0.115, 0.286, 0, -0.008, -0.483, grip);
          addCylinder(0.024, 0.32, 0, 0.052, -0.475, dark);
          const lower = addBox(0.064, 0.14, 0.087, 0, -0.271, -0.217, steel);
          lower.rotation.x = 0.32;
          magazine.add(lower, addBox(0.064, 0.15, 0.087, 0, -0.14, -0.197, steel));
          for (let i = 0; i < 6; i++) {
            addBox(0.111, 0.078, 0.012, 0, -0.021, -0.4 - i * 0.036, dark);
          }
        }
      } else {
        const furniture = new THREE.MeshStandardMaterial({
          color: bullpup ? 0x536043 : 0xb76536,
          map: bullpup ? null : walnutGrain(),
          roughness: 0.72,
          flatShading: true,
        });
        addBox(0.126, 0.146, 0.62, 0, 0, -0.042, dark);
        addCylinder(0.055, 0.54, 0, 0.04, -0.035, steel);
        for (let i = 0; i < 3; i++) {
          const segment = addBox(0.073, 0.103, 0.135, 0, -0.112 - i * 0.086,
            magazineZ - i * i * 0.012, steel);
          segment.rotation.x = i * 0.24;
          magazine.add(segment);
        }
        if (bullpup) {
          addBox(0.137, 0.17, 0.18, 0, 0, 0.256, furniture);
          addBox(0.13, 0.12, 0.224, 0, 0, -0.444, furniture);
          addBox(0.068, 0.19, 0.075, 0, -0.132, -0.45, grip);
          addBox(0.069, 0.03, 0.41, 0, 0.168, -0.12, steel);
          for (const z of [-0.3, 0.065]) addBox(0.066, 0.092, 0.04, 0, 0.127, z, dark);
        } else {
          addBox(0.112, 0.152, 0.27, 0, -0.028, 0.37, furniture).rotation.x = 0.14;
          addBox(0.12, 0.146, 0.046, 0, -0.012, 0.261, dark);
          addBox(0.073, 0.026, 0.172, 0, 0.055, 0.38, grip).rotation.x = 0.14;
          for (let i = 0; i < 6; i++) {
            const ridge = addBox(0.076, 0.01, 0.007, 0, 0.077 - i * 0.0035, 0.31 + i * 0.025, dark);
            ridge.rotation.x = 0.14;
          }
          for (const z of [-0.63, -0.56, -0.49, -0.42]) {
            addBox(0.121, 0.018, 0.036, 0, 0.019, z, dark);
          }
          addBox(0.118, 0.094, 0.34, 0, -0.02, -0.52, furniture);
          addCylinder(0.042, 0.27, 0, 0.05, -0.503, furniture);
          addCylinder(0.021, 0.2, 0, 0.053, -0.727, steel);
          addBox(0.044, 0.082, 0.043, 0, 0.04, -0.82, dark).rotation.x = 0.42;
        }
        for (const side of [-1, 1]) {
          addBox(0.008, 0.013, 0.22, side * 0.064, 0.026, -0.064, accentMaterial);
        }
      }

      // Open reflex sight: keep the target visible through the housing.
      if (weapon !== "groza") {
        addBox(0.078, 0.05, 0.12, 0, 0.097, -0.06, this.darkMaterial);
        addBox(0.078, 0.009, 0.05, 0, 0.187, -0.06, this.metalMaterial);
        for (const side of [-1, 1]) {
          addBox(0.009, 0.065, 0.05, side * 0.034, 0.153, -0.06, this.darkMaterial);
          addBox(0.009, 0.005, 0.008, side * 0.034, 0.152, -0.033, accentMaterial);
        }
        // The HUD supplies the SMG dot; a second dot on the model drifts with recoil.
        if (!compactAuto) addLens(0.0022, 0, 0.152, -0.057, false);
      }

      addBox(
        0.012,
        0.08,
        0.016,
        0,
        0.065,
        muzzle + 0.11,
        accentMaterial,
      );
      const chargingHandle = addBox(
        0.03,
        0.045,
        0.11,
        compactAuto ? -0.075 : 0.078,
        0.025,
        -0.03,
        accentMaterial,
      );
      addPart(
        chargingHandle,
        new THREE.Vector3(0, 0, 0.065),
        new THREE.Vector3(0, 0, 0.16),
      );
    } else if (weapon === "dmr") {
      flashZ = -1.18;
      supportY = -0.11;
      supportZ = -0.52;
      addBox(0.13, 0.15, 0.62, 0, 0, -0.14, this.darkMaterial);
      addBox(0.11, 0.12, 0.3, 0, 0.005, -0.5, this.darkMaterial);
      addRail(0.088, -0.12, 0.4, this.darkMaterial);
      addCylinder(0.018, 0.4, 0, 0.02, -0.9, this.metalMaterial);
      addCylinder(0.028, 0.08, 0, 0.02, -1.12, this.darkMaterial);
      addCylinder(0.031, 0.014, 0, 0.02, -1.075, accentMaterial);
      addBox(0.1, 0.045, 0.26, 0, -0.05, -0.52, this.metalMaterial);

      addCylinder(0.045, 0.34, 0, 0.21, -0.16, this.darkMaterial, 12);
      addCylinder(0.058, 0.09, 0, 0.21, -0.36, this.darkMaterial, 12);
      addCylinder(0.055, 0.07, 0, 0.21, 0.03, this.darkMaterial, 12);
      addLens(0.045, 0, 0.21, -0.406, true);
      addLens(0.04, 0, 0.21, 0.066, false);
      addBox(0.06, 0.05, 0.035, 0, 0.16, -0.27, this.darkMaterial);
      addBox(0.06, 0.05, 0.035, 0, 0.16, -0.05, this.darkMaterial);

      addBox(0.11, 0.15, 0.3, 0, -0.005, 0.34, this.darkMaterial);
      addBox(0.1, 0.05, 0.16, 0, 0.07, 0.3, this.darkMaterial);
      addBox(0.114, 0.17, 0.03, 0, -0.005, 0.5, this.gripMaterial);
      for (const side of [-1, 1]) {
        addBox(0.006, 0.03, 0.32, side * 0.066, 0.0, -0.14, accentMaterial);
      }
      const grip = addBox(
        0.082,
        0.2,
        0.11,
        0,
        -0.165,
        0.1,
        this.gripMaterial,
      );
      grip.rotation.x = 0.28;
      addBox(0.02, 0.016, 0.11, 0, -0.1, 0.0, this.darkMaterial);
      addBox(0.02, 0.05, 0.016, 0, -0.075, -0.05, this.darkMaterial);
      addBox(0.014, 0.036, 0.014, 0, -0.078, 0.0, this.metalMaterial);
      const magazine = addBox(
        0.074,
        0.24,
        0.13,
        0,
        -0.2,
        -0.12,
        this.darkMaterial,
      );
      magazine.rotation.x = -0.14;
      addBox(0.08, 0.03, 0.145, 0, -0.32, -0.105, accentMaterial);
      const bolt = addBox(
        0.035,
        0.04,
        0.16,
        0.09,
        0.035,
        0.02,
        accentMaterial,
      );
      addPart(
        bolt,
        new THREE.Vector3(0, 0, 0.07),
        new THREE.Vector3(0, 0, 0.24),
      );
    } else if (weapon === "lmg") {
      flashZ = -1.27;
      supportY = -0.12;
      supportZ = -0.68;
      addBox(0.18, 0.18, 0.66, 0, 0, -0.16, this.darkMaterial);
      addBox(0.15, 0.15, 0.46, 0, 0.005, -0.68, this.darkMaterial);
      addCylinder(0.078, 0.02, 0, 0.005, -0.5, accentMaterial);
      addCylinder(0.078, 0.02, 0, 0.005, -0.72, accentMaterial);
      addCylinder(0.017, 0.28, 0, 0.02, -1.02, this.metalMaterial);
      addCylinder(0.03, 0.09, 0, 0.02, -1.2, this.darkMaterial);
      addBox(0.1, 0.05, 0.26, 0, -0.06, -0.68, this.metalMaterial);
      addCylinder(0.017, 0.12, 0, 0.02, -0.47, this.metalMaterial);

      addBox(0.2, 0.24, 0.28, 0, -0.2, -0.02, this.gripMaterial);
      addBox(0.208, 0.05, 0.29, 0, -0.31, -0.02, this.darkMaterial);
      addBox(0.05, 0.03, 0.02, 0.08, -0.12, -0.16, accentMaterial);
      for (let index = 0; index < 4; index += 1) {
        addBox(
          0.026,
          0.02,
          0.032,
          0.02,
          -0.1 + index * 0.022,
          -0.16 + index * 0.012,
          this.brassMaterial,
        );
      }

      addBox(0.09, 0.2, 0.12, 0, -0.15, 0.12, this.gripMaterial);
      addBox(0.11, 0.16, 0.24, 0, -0.005, 0.32, this.darkMaterial);
      addBox(0.115, 0.19, 0.03, 0, -0.005, 0.45, this.gripMaterial);
      addBox(0.02, 0.016, 0.11, 0, -0.09, 0.02, this.darkMaterial);
      const topRail = addBox(
        0.07,
        0.035,
        0.4,
        0,
        0.11,
        -0.16,
        accentMaterial,
      );
      addPart(
        topRail,
        new THREE.Vector3(0, 0.02, 0),
        new THREE.Vector3(-0.2, 0, 0),
      );
      addBox(0.05, 0.06, 0.3, 0.095, 0.04, -0.16, this.darkMaterial);
      for (const side of [-1, 1]) {
        const leg = addBox(
          0.025,
          0.025,
          0.24,
          side * 0.06,
          -0.07,
          -0.52,
          this.metalMaterial,
        );
        leg.rotation.x = -0.35;
      }
    } else if (weapon === "shotgun") {
      flashZ = -1.04;
      supportY = -0.12;
      supportZ = -0.56;
      addBox(0.14, 0.15, 0.52, 0, 0, -0.15, this.darkMaterial);
      addCylinder(0.028, 0.55, 0, 0.045, -0.72, this.metalMaterial);
      addCylinder(0.02, 0.48, 0, -0.02, -0.65, this.metalMaterial);
      addBox(0.05, 0.05, 0.1, 0, -0.02, -0.36, this.darkMaterial);
      addBox(0.014, 0.03, 0.016, 0, 0.088, -0.97, accentMaterial);

      const pump = new THREE.Group();
      pump.position.set(0, -0.025, -0.56);
      const pumpBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.105, 0.1, 0.26),
        this.gripMaterial,
      );
      pump.add(pumpBody);
      for (let index = 0; index < 5; index += 1) {
        const rib = new THREE.Mesh(
          new THREE.BoxGeometry(0.108, 0.012, 0.014),
          this.darkMaterial,
        );
        rib.position.set(0, 0, -0.1 + index * 0.048);
        pump.add(rib);
      }
      group.add(pump);
      addPart(pump, new THREE.Vector3(0, 0, 0.11));

      addBox(0.11, 0.14, 0.28, 0, -0.005, 0.28, this.darkMaterial);
      addBox(0.11, 0.05, 0.16, 0, 0.07, 0.24, this.darkMaterial);
      addBox(0.114, 0.16, 0.03, 0, -0.005, 0.44, this.gripMaterial);
      const grip = addBox(
        0.08,
        0.19,
        0.11,
        0,
        -0.15,
        0.12,
        this.gripMaterial,
      );
      grip.rotation.x = 0.24;
      addBox(0.02, 0.016, 0.1, 0, -0.09, 0.02, this.darkMaterial);
      addBox(0.02, 0.05, 0.016, 0, -0.068, -0.03, this.darkMaterial);
      addBox(0.014, 0.036, 0.014, 0, -0.07, 0.02, this.metalMaterial);
      addBox(0.012, 0.03, 0.34, 0.072, 0.005, -0.35, accentMaterial);
      for (let index = 0; index < 3; index += 1) {
        addBox(
          0.026,
          0.026,
          0.052,
          -0.078,
          -0.02,
          0.0 + index * 0.062,
          this.brassMaterial,
        );
      }
    } else if (weapon === "sniper") {
      flashZ = -1.36;
      supportY = -0.12;
      supportZ = -0.64;
      addBox(0.12, 0.15, 0.7, 0, 0, -0.2, this.darkMaterial);
      addBox(0.1, 0.03, 0.4, 0, 0.085, -0.2, this.metalMaterial);
      addCylinder(0.018, 0.52, 0, 0.02, -0.95, this.metalMaterial);
      addCylinder(0.033, 0.12, 0, 0.02, -1.27, this.darkMaterial);
      addCylinder(0.036, 0.014, 0, 0.02, -1.21, accentMaterial);
      for (const side of [-1, 1]) {
        addBox(0.026, 0.014, 0.05, side * 0.03, 0.02, -1.26, this.darkMaterial);
      }

      addCylinder(0.048, 0.36, 0, 0.21, -0.2, this.darkMaterial, 14);
      addCylinder(0.066, 0.1, 0, 0.21, -0.42, this.darkMaterial, 14);
      addCylinder(0.06, 0.08, 0, 0.21, 0.02, this.darkMaterial, 14);
      addLens(0.052, 0, 0.21, -0.472, true);
      addLens(0.045, 0, 0.21, 0.062, false);
      addBox(0.065, 0.05, 0.04, 0, 0.155, -0.32, this.darkMaterial);
      addBox(0.065, 0.05, 0.04, 0, 0.155, -0.05, this.darkMaterial);
      addCylinder(0.012, 0.03, 0, 0.258, -0.18, accentMaterial);

      addBox(0.1, 0.16, 0.34, 0, -0.01, 0.38, this.darkMaterial);
      addBox(0.09, 0.05, 0.2, 0, 0.08, 0.32, this.darkMaterial);
      addBox(0.105, 0.18, 0.03, 0, -0.01, 0.56, this.gripMaterial);
      for (const side of [-1, 1]) {
        addBox(0.006, 0.03, 0.4, side * 0.061, 0.0, -0.2, accentMaterial);
      }
      const grip = addBox(
        0.082,
        0.2,
        0.11,
        0,
        -0.17,
        0.1,
        this.gripMaterial,
      );
      grip.rotation.x = 0.3;
      addBox(0.02, 0.016, 0.11, 0, -0.1, 0.0, this.darkMaterial);
      addBox(0.02, 0.05, 0.016, 0, -0.075, -0.05, this.darkMaterial);
      addBox(0.014, 0.036, 0.014, 0, -0.078, 0.0, this.metalMaterial);
      const magazine = addBox(
        0.072,
        0.22,
        0.13,
        0,
        -0.19,
        -0.16,
        this.darkMaterial,
      );
      magazine.rotation.x = -0.12;
      addBox(0.078, 0.03, 0.145, 0, -0.3, -0.15, accentMaterial);
      const bolt = addBox(
        0.035,
        0.04,
        0.16,
        0.088,
        0.03,
        0.05,
        accentMaterial,
      );
      addPart(
        bolt,
        new THREE.Vector3(0, 0, 0.085),
        new THREE.Vector3(0, 0, 0.38),
      );
      for (const side of [-1, 1]) {
        const leg = addBox(
          0.022,
          0.022,
          0.28,
          side * 0.05,
          -0.11,
          -0.58,
          this.metalMaterial,
        );
        leg.rotation.x = -0.25;
      }
    }

    const supportHand = this.glove.clone();
    supportHand.position.set(0, supportY + 0.015, supportZ);
    group.add(supportHand);

    const flashColor = new THREE.Color(spec.accent).lerp(
      new THREE.Color(0xffd59a),
      0.55,
    );
    const flashMaterials: THREE.SpriteMaterial[] = [];
    const flash = new THREE.Group();
    const starMaterial = new THREE.SpriteMaterial({
      map: getFlashStarTexture(),
      color: flashColor,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
      fog: false,
    });
    const star = new THREE.Sprite(starMaterial);
    star.scale.setScalar(0.26);
    star.renderOrder = 10;
    flash.add(star);
    flashMaterials.push(starMaterial);
    const glowMaterial = new THREE.SpriteMaterial({
      map: getFlashGlowTexture(),
      color: flashColor,
      transparent: true,
      opacity: 0.7,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
      fog: false,
    });
    const glow = new THREE.Sprite(glowMaterial);
    glow.scale.setScalar(0.38);
    glow.renderOrder = 9;
    flash.add(glow);
    flashMaterials.push(glowMaterial);
    flash.position.set(0, 0.015, flashZ);
    flash.visible = false;
    group.add(flash);

    const basePosition =
      weapon === "shotgun" ? new THREE.Vector3(0.25, -0.2, -0.52) :
      weapon === "lmg" ? new THREE.Vector3(0.26, -0.2, -0.55) :
      weapon === "sniper" ? new THREE.Vector3(0.23, -0.18, -0.54) :
      new THREE.Vector3(0.24, -0.19, compactAuto ? -0.52 : -0.54);
    const adsPosition =
      weapon === "sniper" ? new THREE.Vector3(0, -0.212, -0.34) :
      weapon === "dmr" ? new THREE.Vector3(0, -0.212, -0.36) :
      weapon === "shotgun" ? new THREE.Vector3(0, -0.09, -0.46) :
      weapon === "lmg" ? new THREE.Vector3(0, -0.112, -0.46) :
      new THREE.Vector3(0, -0.152 * this.object.scale.y, -0.4);
    const flashScale =
      weapon === "shotgun" ? 1.5 : weapon === "sniper" ? 1.3 :
      weapon === "lmg" ? 1.18 : weapon === "dmr" ? 1.1 : compactAuto ? 0.82 : 1;
    const flashDuration =
      weapon === "sniper" ? 0.095 : weapon === "shotgun" ? 0.085 :
      weapon === "dmr" ? 0.07 : weapon === "lmg" ? 0.06 : compactAuto ? 0.032 : 0.055;

    const keep = new Set<THREE.Object3D>([flash, supportHand]);
    if (magazine) {
      mergeStaticMeshes(magazine);
      group.add(magazine);
      keep.add(magazine);
    }
    for (const part of parts) {
      keep.add(part.object);
    }
    mergeStaticMeshes(group, keep);

    // Position is driven entirely by the outer gun object in applyTransform.
    // Keeping a base offset here as well would double it and prevent the
    // sights from centering while aiming.
    return {
      group,
      supportHand,
      handRest: supportHand.position.clone(),
      magazine,
      magazineZ,
      flash,
      flashMaterials,
      basePosition,
      adsPosition,
      accentMaterial,
      parts,
      flashScale,
      flashDuration,
    };
  }
}
