import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_MOVE_SPEED } from "../shared/constants";
import { spreadDirection } from "../shared/combat";
import { WEAPONS, shotSpread } from "../shared/weapons";

test("settled ADS follows the reticle without collapsing the shotgun pattern", () => {
  const aim = { x: 0.6, y: 0, z: -0.8 };
  for (const spec of Object.values(WEAPONS)) {
    const settled = shotSpread(spec, true, 0, true, false);
    if (spec.pellets === 1) {
      assert.deepEqual(spreadDirection(aim, settled), aim, spec.name);
    } else {
      assert.ok(settled > 0);
    }
    assert.ok(shotSpread(spec, true, 0, false, false) > settled);
  }
});

test("SMG spread stays inside a 15 cm radius at 15 m while running at normal speed", () => {
  for (const spec of [WEAPONS.mp5, WEAPONS.mp40]) {
    const hip = shotSpread(spec, false, MAX_MOVE_SPEED, true, false);
    const aimed = shotSpread(spec, true, MAX_MOVE_SPEED * 0.52, true, false);
    assert.ok(hip * 15 < 0.15);
    assert.ok(aimed > 0 && aimed * 15 < 0.025);
    assert.ok(shotSpread(spec, false, MAX_MOVE_SPEED, true, true) < hip);
  }
});
