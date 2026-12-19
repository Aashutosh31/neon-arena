import { test } from "node:test";
import assert from "node:assert/strict";
import { Destruction } from "../shared/destruction";
import { GameSimulation } from "../shared/game";
import { GRENADE_FUSE_MS } from "../shared/constants";
import { MAP_OBJECTS, sphereHitsMap } from "../shared/map";
import { hasLineOfSight } from "../shared/combat";
import { simulateMovement } from "../shared/movement";

const wall = MAP_OBJECTS.find(box => box.structure?.building === "northline" &&
  box.structure.side === "south" && box.width > 4)!;
const roof = MAP_OBJECTS.find(box => box.id === "northline-roof")!;
const input = {
  forward: false, backward: false, left: false, right: false,
  jump: false, yaw: 0, ads: false, sprint: false, crouch: false,
};

test("grenades travel the same distance through frame stalls and regular ticks", () => {
  const game = new GameSimulation("tdm");
  const now = Date.now();
  const start = game.addPlayer("p", "Player", "alpha").position;
  game.start(now);
  const thrown = { x: 0, y: 0, z: -1 };
  game.throwGrenade("p", thrown, now);
  for (let ms = 50; ms <= 1000; ms += 50) game.update(now + ms, 0.05);
  const first = game.getState(now + 1000).grenades[0].position;
  assert.ok(first.z < start.z - 10);
  game.update(now + GRENADE_FUSE_MS);
  game.throwGrenade("p", thrown, now + 2000);
  game.update(now + 3000, 0.05);
  assert.deepEqual(game.getState(now + 3000).grenades[0].position, first);
});

test("a breach opens movement, shots and grenade paths only in its own match", () => {
  const match = new Destruction(), other = new Destruction();
  const point = { x: wall.x, y: 1, z: wall.z };
  match.blast(point, 1000);
  for (const { removed } of [match, other]) {
    const open = removed === match.removed;
    assert.equal(sphereHitsMap(point.x, 1, point.z, 0.16, removed), !open);
    assert.equal(hasLineOfSight({ ...point, z: point.z - 1 }, { ...point, z: point.z + 1 }, removed), open);
    const player = {
      position: { ...point, y: 0, z: wall.z + 1.5 }, grounded: true, height: 1.8,
      velocity: { x: 0, y: 0, z: 0 }, accumulator: 0,
    };
    for (let i = 0; i < 14; i++) {
      simulateMovement(player, { ...input, forward: true }, 0.05, { removed });
    }
    assert.equal(player.position.z < wall.z, open);
  }
  const cracked = match.snapshot!.filter(id => id < 0);
  assert.ok(cracked.length);
  match.update(1500);
  assert.ok(cracked.every(id => match.snapshot!.includes(id)));
  match.update(3500);
  assert.ok(cracked.every(id => match.snapshot!.includes(-id)));
  match.reset();
  assert.equal(match.removed.size, 0);
  assert.equal(match.snapshot, undefined);
});

test("a roof holds after one breach, then fails with its fixtures and drops its occupant", () => {
  const match = new Destruction();
  match.blast(wall, 1000);
  match.update(4000);
  assert.ok(!match.removed.has(roof));
  for (const box of MAP_OBJECTS) {
    if (box.structure?.building === "northline" && box.structure.kind === "wall") {
      match.blast(box, 5000);
    }
  }
  const player = {
    position: { x: roof.x, y: roof.y + roof.height, z: roof.z },
    velocity: { x: 0, y: 0, z: 0 }, accumulator: 0, height: 1.8, grounded: true,
  };
  simulateMovement(player, input, 0.05, match);
  assert.ok(player.grounded);
  match.update(8000);
  assert.ok(match.removed.has(roof));
  assert.ok([...match.removed].some(box => box.id === "northline-hvac"));
  assert.ok(![...match.removed].some(box => box.id.startsWith("wall-")));
  simulateMovement(player, input, 0.05, match);
  assert.ok(!player.grounded && player.position.y < roof.y + roof.height);
});
