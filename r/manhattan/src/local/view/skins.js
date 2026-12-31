// Each person arrives as a dozen flat-coloured pieces hung on the same bones. Drawn that way, a busy
// pavement is thousands of draw calls. This welds a character into one mesh with painted vertices,
// keeping the names of the pieces so that a coat can still be dyed.

import * as THREE from 'three';

const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
// People have to read at a glance on a dark street: a little of their own colour, and a cool edge.
// With high-contrast cues switched on, the edge becomes a hard white outline.
const outlined = { value: 0 };
export const outlinePeople = (on) => { outlined.value = on ? 1 : 0; };
cloth.onBeforeCompile = (shader) => {
  shader.uniforms.outlined = outlined;
  shader.fragmentShader = `uniform float outlined;\n${shader.fragmentShader}`;
  shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    float edge = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
    totalEmissiveRadiance += diffuseColor.rgb * 0.24 + vec3(0.32, 0.42, 0.85) * edge * edge * edge * 0.34;
    totalEmissiveRadiance += outlined * (diffuseColor.rgb * 0.3 + vec3(1.0, 0.98, 0.86) * smoothstep(0.42, 0.62, edge) * 1.6);`);
};
cloth.name = 'cloth';

export function weld(template) {
  if (!template || template.welded) return template;
  template.welded = true;
  const parts = [];
  template.scene.updateMatrixWorld(true);
  template.scene.traverse((o) => { if (o.isSkinnedMesh) parts.push(o); });
  const plain = parts.every((o) => !Array.isArray(o.material) && !o.material.map && !o.morphTargetInfluences?.length);
  if (parts.length < 2 || !plain) return template;

  // Several skins, usually with the same bones in the same rest pose. Keep one entry for each.
  const bones = [];
  const inverses = [];
  const where = new Map();
  const slotFor = (bone, inverse) => {
    const key = `${bone.uuid}:${inverse.elements.map((v) => v.toFixed(4)).join()}`;
    if (!where.has(key)) {
      where.set(key, bones.length);
      bones.push(bone);
      inverses.push(inverse.clone());
    }
    return where.get(key);
  };
  let verts = 0;
  let count = 0;
  for (const o of parts) {
    verts += o.geometry.attributes.position.count;
    count += o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count;
  }
  const position = new Float32Array(verts * 3);
  const normal = new Float32Array(verts * 3);
  const color = new Float32Array(verts * 3);
  const skinIndex = new Uint16Array(verts * 4);
  const skinWeight = new Float32Array(verts * 4);
  const index = new Uint32Array(count);
  const slots = [];
  let v = 0;
  let n = 0;
  const p = new THREE.Vector3();
  for (const o of parts) {
    const g = o.geometry;
    const a = g.attributes;
    const map = o.skeleton.bones.map((b, i) => slotFor(b, o.skeleton.boneInverses[i]));
    const turn = new THREE.Matrix3().getNormalMatrix(o.bindMatrix);
    const c = o.material.color;
    for (let i = 0; i < a.position.count; i++) {
      p.fromBufferAttribute(a.position, i).applyMatrix4(o.bindMatrix).toArray(position, (v + i) * 3);
      p.fromBufferAttribute(a.normal, i).applyMatrix3(turn).normalize().toArray(normal, (v + i) * 3);
      color.set([c.r, c.g, c.b], (v + i) * 3);
      for (let k = 0; k < 4; k++) {
        skinIndex[(v + i) * 4 + k] = map[a.skinIndex.getComponent(i, k)] ?? 0;
        skinWeight[(v + i) * 4 + k] = a.skinWeight.getComponent(i, k);
      }
    }
    const total = g.index ? g.index.count : a.position.count;
    for (let i = 0; i < total; i++) index[n + i] = v + (g.index ? g.index.getX(i) : i);
    slots.push({ name: o.material.name, start: v, count: a.position.count });
    v += a.position.count;
    n += total;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  geometry.userData.slots = slots;

  const mesh = new THREE.SkinnedMesh(geometry, cloth);
  mesh.name = 'person';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const home = parts[0].parent;
  for (const o of parts) o.removeFromParent();
  home.add(mesh);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones, inverses), new THREE.Matrix4());
  mesh.updateMatrixWorld(true);
  // Bounds in the resting pose, with room for an arm in the air. They let people off screen be skipped.
  mesh.computeBoundingBox();
  mesh.computeBoundingSphere();
  mesh.boundingSphere.radius *= 1.4;
  return template;
}

// Repaint the first piece that `wanted` accepts. The geometry is shared, so only the colours are copied.
export function dye(model, wanted, hex) {
  const c = new THREE.Color(hex);
  model.traverse((o) => {
    const slot = o.geometry?.userData.slots?.find((s) => wanted(s.name));
    if (!slot) return;
    const g = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(o.geometry.attributes)) g.setAttribute(name, name === 'color' ? attribute.clone() : attribute);
    g.setIndex(o.geometry.index);
    g.userData = o.geometry.userData;
    for (let i = slot.start; i < slot.start + slot.count; i++) g.attributes.color.setXYZ(i, c.r, c.g, c.b);
    o.geometry = g;
  });
}
