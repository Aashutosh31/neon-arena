import { test } from "node:test";
import assert from "node:assert/strict";
import { Scene, Vector3 } from "three";
import { RemoteManager } from "../client/remotes";
import { GameSimulation } from "../shared/game";
import { nearestCoverDistance, rayPlayerDistance } from "../shared/combat";
import { MAP_OBJECTS, movementCandidates } from "../shared/map";
import { PLAYER_HALF_DEPTH, PLAYER_HALF_WIDTH } from "../shared/constants";

test("grid queries agree with full-map cover and movement checks", () => {
  const full = MAP_OBJECTS.slice();
  for (let i = 0; i < 384; i++) {
    const origin = { x: (i * 37) % 136 - 68, z: (i * 29) % 133 - 66, y: i % 12 + 0.6 };
    const direction = new Vector3(i % 3 ? Math.sin(i) : 0, -0.12, i % 5 ? Math.cos(i) : 0).normalize();
    assert.equal(nearestCoverDistance(origin, direction, 260),
      nearestCoverDistance(origin, direction, 260, full));
    const overlapping = MAP_OBJECTS.filter(box =>
      Math.abs(box.x - origin.x) < box.width / 2 + PLAYER_HALF_WIDTH &&
      Math.abs(box.z - origin.z) < box.depth / 2 + PLAYER_HALF_DEPTH);
    const candidates = movementCandidates(origin);
    assert.ok(overlapping.every(box => candidates.includes(box)));
  }
});

test("a falling opponent is immediately unhittable, stays down, then respawns upright", () => {
  const manager = new RemoteManager(new Scene(), []);
  const state = new GameSimulation("tdm").addPlayer("target", "Target", "bravo");
  manager.update(state);
  const { group, ring } = manager.get(state.id)!;
  manager.fall(state.id);
  assert.equal(manager.hittableTargets.length, 0);
  assert.equal(ring.visible, false);
  for (let i = 0; i < 36; i++) {
    manager.update({ ...state, health: 0 });
    manager.updateVisuals(1 / 60);
  }
  assert.ok(group.visible);
  assert.ok(Math.abs(new Vector3(0, 1, 0).applyQuaternion(group.quaternion).y) < 0.01);
  for (let i = 0; i < 70; i++) manager.updateVisuals(1 / 60);
  assert.equal(group.visible, false);
  manager.update(state);
  assert.equal(group.visible, true);
  assert.equal(ring.visible, true);
  assert.equal(manager.hittableTargets.length, 1);
  assert.equal(group.position.y, state.position.y);
  assert.equal(new Vector3(0, 1, 0).applyQuaternion(group.quaternion).y, 1);
});

test("a visible strafing target stays aligned, but a clear miss is not pulled in", () => {
  const manager = new RemoteManager(new Scene(), []);
  const sim = new GameSimulation("tdm");
  const shooter = sim.addPlayer("a", "A", "alpha");
  const enemy = sim.addPlayer("b", "B", "bravo");
  shooter.position = { x: 0, y: 0, z: 60 };
  enemy.position = { x: 0, y: 0, z: 42 };
  manager.update(enemy);
  enemy.position.x = 0.72;
  manager.update(enemy);
  const origin = new Vector3(0, 1.6, 60);
  const direction = new Vector3(0, 0, -1);
  assert.equal(rayPlayerDistance(origin, direction, enemy), null);
  manager.alignShot(origin, direction, shooter, 24);
  assert.ok(rayPlayerDistance(origin, direction, enemy));
  const miss = new Vector3(-0.08, 0, -1).normalize();
  const before = miss.clone();
  manager.alignShot(origin, miss, shooter, 24);
  assert.ok(miss.equals(before));
});
