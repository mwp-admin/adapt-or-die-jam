import * as THREE from 'three';

// Metal with no environment map renders near-black from the top-down camera, so this is a light, low-metalness steel.
// Materials are per germ: Fx tints a bound body's materials on a hit, which must not flash every shell.
const steel = () => new THREE.MeshStandardMaterial({ color: 0xd6dee8, roughness: 0.3, metalness: 0.2, flatShading: true });
const ridge = () => new THREE.MeshStandardMaterial({ color: 0x8793a3, roughness: 0.4, metalness: 0.3 });
const rim = () => new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.7 });

/** dome radius relative to the body: just over it, so the body colour still shows below and in front (from above a bigger cap hides it) */
const R = 1.08;
/** how far down the sphere the dome reaches (polar angle, fraction of PI): ~60% of the body's height from the top */
const REACH = 0.56;

/**
 * A steel dome over the top ~60% of a germ (the face, +Z, stays open), with ridges, so "armored" reads at a glance.
 * Added for `model.shape: "shelled"`; the weakness itself is the character's `resist` data.
 */
export function buildShell(r: number): THREE.Group {
  const g = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(r * R, 14, 8, 0, Math.PI * 2, 0, Math.PI * REACH), steel());
  g.add(dome);
  // A dark band where the steel meets the body: reads as "armor worn over a germ".
  const band = new THREE.Mesh(new THREE.TorusGeometry(r * R * Math.sin(Math.PI * REACH) * 0.99, r * 0.13, 6, 24), rim());
  band.rotation.x = Math.PI / 2;
  band.position.y = r * R * Math.cos(Math.PI * REACH);
  g.add(band);
  for (const [t, s] of [[0.35, 0.98], [0.68, 0.9]] as const) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * R * Math.sin(Math.PI * REACH * t) * s, r * 0.09, 6, 20), ridge());
    ring.rotation.x = Math.PI / 2;
    ring.position.y = r * R * Math.cos(Math.PI * REACH * t);
    g.add(ring);
  }
  // Tipped back so the open side is the face.
  g.rotation.x = -0.75;
  g.position.set(0, r * 1.0, -r * 0.12);
  return g;
}
