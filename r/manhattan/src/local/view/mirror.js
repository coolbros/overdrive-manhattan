// The rear-view mirror. It shows what is behind the cab, whoever is in the back seat, and, because
// nobody thought to hide it from the staff, Rook's objective marker.

import * as THREE from 'three';

export const HIDDEN_LAYER = 2; // markers, paths and ghosts: visible in the mirror or through the glasses
export const BACKSEAT_LAYER = 3;

export function createMirror(renderer, scene) {
  const target = new THREE.WebGLRenderTarget(640, 176, { type: THREE.HalfFloatType, samples: 0 });
  const cam = new THREE.PerspectiveCamera(26, 640 / 176, 0.35, 420);
  cam.layers.enable(HIDDEN_LAYER);
  cam.layers.enable(BACKSEAT_LAYER);
  const overlay = new THREE.Scene();
  const flat = new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: target.texture, depthTest: false, depthWrite: false, fog: false }));
  // Mirrors swap left and right.
  const uv = plane.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
  overlay.add(plane);
  // The back seat. It fills the bottom of the glass, so the road starts where a rear window would.
  const seat = new THREE.Group();
  const cloth = new THREE.MeshBasicMaterial({ color: 0x15131f });
  const pads = new THREE.MeshBasicMaterial({ color: 0x211d2e });
  const put = (geometry, material, x, y, z) => { const o = new THREE.Mesh(geometry, material); o.position.set(x, y, z); o.layers.set(BACKSEAT_LAYER); seat.add(o); };
  put(new THREE.BoxGeometry(4.4, 0.6, 0.16), cloth, 0, 0.93, -1.75);
  for (const x of [-0.42, 0.42]) put(new THREE.CapsuleGeometry(0.075, 0.2, 4, 12).rotateZ(Math.PI / 2), pads, x, 1.29, -1.72);
  scene.add(seat);
  let frame = 0;

  // `rect` is the on-screen glass in CSS pixels.
  function render(car, rect, { every = 2, look = 0 } = {}) {
    if (frame++ % every === 0) {
      const f = [Math.sin(car.yaw), Math.cos(car.yaw)];
      cam.position.set(car.x + f[0] * 0.55, 1.62, car.z + f[1] * 0.55);
      const a = car.yaw + Math.PI + look;
      cam.lookAt(cam.position.x + Math.sin(a) * 10, 1.36, cam.position.z + Math.cos(a) * 10);
      seat.position.set(car.x, 0, car.z);
      seat.rotation.y = car.yaw;
      const shown = car.mesh.visible;
      car.mesh.visible = false;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, cam);
      renderer.setRenderTarget(null);
      car.mesh.visible = shown;
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    plane.scale.set(rect.width / w, rect.height / h, 1);
    plane.position.set((rect.left + rect.width / 2) / w, 1 - (rect.top + rect.height / 2) / h, 0);
    const auto = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(overlay, flat);
    renderer.autoClear = auto;
  }
  return { render, cam };
}
