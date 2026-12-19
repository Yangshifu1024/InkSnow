import type * as THREE from 'three';

export const MIN_CAMERA_BETA = 0.08;
export const MAX_CAMERA_BETA = Math.PI / 2 - 0.03;

/**
 * Applies screen-space drag deltas to spherical camera angles in Three.js right-handed space.
 * Increasing `alpha` orbits the camera left around the target so the view rotates right when dragging right.
 */
export function applyCameraOrbitDelta(
  cam: { alpha: number; beta: number },
  dx: number,
  dy: number,
  sensX: number,
  sensY: number,
): void {
  cam.alpha += dx / sensX;
  cam.beta = Math.max(MIN_CAMERA_BETA, Math.min(MAX_CAMERA_BETA, cam.beta - dy / sensY));
}

/**
 * Computes and writes the spherical camera position in-place to avoid per-frame allocations.
 */
export function setSphericalCameraPosition(
  out: THREE.Vector3,
  targetX: number,
  targetY: number,
  targetZ: number,
  alpha: number,
  beta: number,
  radius: number,
): THREE.Vector3 {
  const sinBeta = Math.sin(beta);
  return out.set(
    targetX + radius * sinBeta * Math.cos(alpha),
    targetY + radius * Math.cos(beta),
    targetZ + radius * sinBeta * Math.sin(alpha),
  );
}
