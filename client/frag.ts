import * as THREE from "three";
import { mergeStaticMeshes } from "./merge";

const shell = new THREE.MeshStandardMaterial({
  color: 0x68704a, metalness: 0.36, roughness: 0.72, flatShading: true,
});
const steel = new THREE.MeshStandardMaterial({
  color: 0x929b98, metalness: 0.72, roughness: 0.34,
});
const paint = new THREE.MeshStandardMaterial({ color: 0xeaba4c, roughness: 0.58 });

function model(): THREE.Group {
  const group = new THREE.Group();
  const profile = [[0, -0.145], [0.075, -0.131], [0.115, -0.09],
    [0.136, -0.035], [0.136, 0.035], [0.112, 0.09], [0.07, 0.124], [0, 0.124]];
  const body = new THREE.Mesh(new THREE.LatheGeometry(
    profile.map(([x, y]) => new THREE.Vector2(x, y)), 14,
  ), shell);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.106, 0.12, 0.022, 14), paint);
  band.position.y = 0.092;
  const seam = new THREE.Mesh(new THREE.TorusGeometry(0.136, 0.006, 4, 14), shell);
  seam.rotation.x = Math.PI / 2;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.049, 0.063, 0.058, 10), steel);
  cap.position.y = 0.144;
  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.174, 0.021, 0.051), steel);
  latch.position.set(0.04, 0.182, 0);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.235, 0.05), steel);
  lever.position.set(0.143, 0.068, 0);
  lever.rotation.z = 0.18;
  const pin = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.006, 5, 14), steel);
  pin.position.set(-0.068, 0.125, 0.052);
  group.add(body, band, seam, cap, latch, lever, pin);
  mergeStaticMeshes(group);
  return group;
}

export const fragModel = model();
