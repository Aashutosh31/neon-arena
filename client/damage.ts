import * as THREE from "three";
import { MAP_OBJECTS, MAP_ROOFS, MAP_WINDOWS, type MapObject } from "../shared/map";
import type { Vec3 } from "../shared/types";

const hidden = new THREE.Matrix4().makeTranslation(0, -100, 0);
const hips = MAP_ROOFS.filter(roof => roof.style === "hip");
const capacity = 320;
const intact: readonly number[] = [];

// Chip the corners of one shared slab; coincident face vertices must move together.
function slabGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry().toNonIndexed();
  const p = geometry.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    p.setXYZ(i, x * (0.92 + 0.33 * y - 0.12 * z),
      y * (0.89 + 0.31 * z + 0.17 * x), z * (0.86 - 0.36 * x));
  }
  geometry.computeVertexNormals();
  return geometry;
}

interface Fragment {
  slot: number;
  start: THREE.Vector3;
  velocity: THREE.Vector3;
  size: THREE.Vector3;
  age: number;
  duration: number;
  spin: number;
}

/** The simulation removes cover. Falling slabs and rubble are cosmetic only. */
export class DamageView {
  readonly removed = new Set<MapObject>();
  private previous = intact;
  private readonly cracks = new THREE.LineSegments(
    new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x080709 }),
  );
  private readonly rubble = new THREE.InstancedMesh(
    slabGeometry(), new THREE.MeshLambertMaterial(), capacity,
  );
  private readonly moving = new Map<number, Fragment>();
  private readonly transform = new THREE.Object3D();
  private next = 0;
  private initialized = false;
  private readonly restore: (() => void)[] = [];
  onCollapse?: (position: Vec3) => void;

  constructor(
    scene: THREE.Scene,
    private readonly map: THREE.InstancedMesh,
    private readonly trim: THREE.InstancedMesh,
    private readonly trimmed: MapObject[],
    private readonly panels: THREE.Mesh,
    private readonly hipMesh: THREE.InstancedMesh,
    private readonly refreshShadows: () => void,
  ) {
    this.rubble.count = 0;
    // Select the colored instance shader before the first explosion.
    this.rubble.setColorAt(0, new THREE.Color());
    this.rubble.frustumCulled = false;
    this.rubble.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.cracks.visible = false;
    this.cracks.frustumCulled = false;
    scene.add(this.cracks, this.rubble);
  }

  clear(): void {
    for (const restore of this.restore) restore();
    if (this.removed.size) this.refreshShadows();
    this.restore.length = 0;
    this.removed.clear();
    this.moving.clear();
    this.next = this.rubble.count = 0;
    this.previous = intact;
    this.initialized = this.cracks.visible = false;
  }

  sync(damage: readonly number[] = intact): void {
    const animate = this.initialized;
    this.initialized = true;
    if (damage === this.previous || (damage.length === this.previous.length &&
        damage.every((id, i) => id === this.previous[i]))) return;
    if (!damage.length) return this.clear();
    this.previous = damage;
    const lines: number[] = [];
    let changed = false;
    for (const id of damage) {
      const index = Math.abs(id) - 1;
      const box = MAP_OBJECTS[index];
      if (!box || this.removed.has(box)) continue;
      if (id < 0) {
        this.fracture(box, lines);
        continue;
      }
      changed = true;
      this.removed.add(box);
      this.hide(this.map, index);
      if (box.id.endsWith("-roof")) {
        this.hide(this.trim, this.trimmed.indexOf(box));
        this.hide(this.hipMesh, hips.findIndex(roof => `${roof.building}-roof` === box.id));
      }
      if (box.structure) this.hidePanels(box);
      if (box.structure || box.id.endsWith("-roof")) this.collapse(box, animate);
    }
    if (changed) this.refreshShadows();
    this.cracks.visible = lines.length > 0;
    if (!lines.length) return;
    let positions = this.cracks.geometry.getAttribute("position");
    if (!positions || positions.count * 3 < lines.length) {
      this.cracks.geometry.dispose();
      this.cracks.geometry = new THREE.BufferGeometry();
      positions = new THREE.BufferAttribute(new Float32Array(Math.max(3072, lines.length * 2)), 3);
      this.cracks.geometry.setAttribute("position", positions);
    }
    positions.array.set(lines);
    positions.needsUpdate = true;
    this.cracks.geometry.setDrawRange(0, lines.length / 3);
  }

  private hide(mesh: THREE.InstancedMesh, index: number): void {
    if (index < 0) return;
    const original = new THREE.Matrix4();
    mesh.getMatrixAt(index, original);
    mesh.setMatrixAt(index, hidden);
    mesh.instanceMatrix.needsUpdate = true;
    this.restore.push(() => {
      mesh.setMatrixAt(index, original);
      mesh.instanceMatrix.needsUpdate = true;
    });
  }

  private hidePanels(box: MapObject): void {
    const attr = this.panels.geometry.getAttribute("position");
    MAP_WINDOWS.forEach((panel, i) => {
      if (panel.building !== box.structure!.building || panel.side !== box.structure!.side ||
          panel.y >= box.y + box.height || panel.y + panel.height <= box.y ||
          Math.abs(panel.x - box.x) > (box.width + panel.width) / 2 + 0.01 ||
          Math.abs(panel.z - box.z) > (box.depth + panel.depth) / 2 + 0.01) return;
      // facadePanels batches each window/sign as two consecutive triangles.
      const start = i * 6;
      if (attr.getY(start) < 0) return;
      const heights = Array.from({ length: 6 }, (_, j) => attr.getY(start + j));
      for (let j = 0; j < 6; j++) attr.setY(start + j, -100);
      attr.needsUpdate = true;
      this.restore.push(() => {
        heights.forEach((y, j) => attr.setY(start + j, y));
        attr.needsUpdate = true;
      });
    });
  }

  private fracture(box: MapObject, lines: number[]): void {
    // Zigzag cracks on both exposed faces, including the underside of roofs.
    const roof = !box.structure;
    const alongX = box.width >= box.depth;
    for (const face of [-1, 1]) {
      const point = (u: number, v: number) => {
        if (roof) return [box.x + u * box.width, box.y + box.height / 2 +
          face * (box.height / 2 + 0.025), box.z + v * box.depth];
        return [
          box.x + (alongX ? u * box.width : face * (box.width / 2 + 0.015)),
          box.y + (v + 0.5) * box.height,
          box.z + (alongX ? face * (box.depth / 2 + 0.015) : u * box.depth),
        ];
      };
      let last = point(0, -0.5);
      for (let k = 1; k <= 14; k++) {
        const v = k / 14 - 0.5;
        const next = point(Math.sin(k * 2.7) * 0.14, v);
        lines.push(...last, ...next);
        if (k % 3 === 0) lines.push(...next, ...point(k % 2 ? -0.44 : 0.44, v - 0.1));
        last = next;
      }
    }
  }

  private collapse(box: MapObject, animate: boolean): void {
    const nx = Math.ceil(box.width / 2.4), nz = Math.ceil(box.depth / 2.4);
    const ny = Math.ceil(box.height / 1.6);
    const size = new THREE.Vector3(box.width / nx, box.height / ny, box.depth / nz);
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) {
      const center = new THREE.Vector3(
        box.x + (i + 0.5 - nx / 2) * size.x,
        box.y + (j + 0.5) * size.y,
        box.z + (k + 0.5 - nz / 2) * size.z,
      );
      this.fragment(center, size, 2.4, animate);
    }
    if (animate) this.onCollapse?.({ x: box.x, y: box.y + 0.6, z: box.z });
  }

  burst(point: Vec3): void {
    for (let i = 0; i < 18; i++) {
      const r = 0.05 + Math.random() * 0.14;
      this.fragment(new THREE.Vector3().copy(point), new THREE.Vector3(r, r * 0.6, r), 9, true);
    }
  }

  private fragment(start: THREE.Vector3, size: THREE.Vector3, force: number, animate: boolean): void {
    const slot = this.next++ % capacity;
    const velocity = new THREE.Vector3(Math.random() - 0.5, Math.random(), Math.random() - 0.5)
      .multiplyScalar(force);
    const duration = (velocity.y + Math.sqrt(velocity.y ** 2 + 32 * start.y)) / 16;
    const spin = Math.random() * 8 - 4;
    this.moving.set(slot, { slot, start, size, velocity, duration, spin, age: animate ? 0 : duration });
    this.rubble.count = Math.min(this.next, capacity);
    this.rubble.setColorAt(slot, new THREE.Color(0x787572).multiplyScalar(0.4 + Math.random()));
    this.rubble.instanceColor!.needsUpdate = true;
  }

  update(delta: number): void {
    if (!this.moving.size) return;
    const obj = this.transform;
    for (const part of this.moving.values()) {
      const { start, velocity, size, duration, spin, slot } = part;
      part.age += delta;
      const t = Math.min(duration, part.age);
      obj.position.copy(start).addScaledVector(velocity, t);
      obj.position.y -= 8 * t * t;
      obj.scale.copy(size).multiplyScalar(0.95);
      obj.rotation.set(spin * t, spin * t * 0.6, -spin * t * 0.7);
      if (t >= duration) {
        // Flatten the settled debris below step height so breaches stay readable.
        obj.scale.set(Math.min(size.x, 0.86), Math.min(size.y, 0.17), Math.min(size.z, 0.86));
        obj.position.y = obj.scale.y * 0.45;
        obj.rotation.set(0.09, spin, -0.06);
        this.moving.delete(slot);
      }
      obj.updateMatrix();
      this.rubble.setMatrixAt(slot, obj.matrix);
    }
    this.rubble.instanceMatrix.needsUpdate = true;
  }
}
