import test from 'node:test';
import assert from 'node:assert/strict';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { BodyField, MAX_BODIES } from '../src/entities/bodyField.js';
import { AIR_END } from '../src/entities/visibility.js';

const animal = (distance, scale = 40, body = {}) => {
  const root = new Object3D();
  root.position.set(0, 0, -distance);
  root.scale.setScalar(scale);
  return { root, point: root.position, actor: {}, body: { size: 1, solid: 1, glow: [1, 1, 1], ...body } };
};
const camera = new PerspectiveCamera();

test('clouds get the largest animals in view, and never more than they can hold', () => {
  const field = new BodyField(), herd = Array.from({ length: 12 }, (_, i) => animal(100 + i * 40));
  herd[2].root.visible = false;
  field.update(herd, camera, 1 / 60);
  assert.equal(field.count, MAX_BODIES);
  const places = field.spheres.map(s => -s.z);
  assert.deepEqual(places, [100, 140, 220, 260, 300, 340]);
});

test('a long animal counts as three spheres along its body', () => {
  const field = new BodyField(), chain = animal(200, 100, { size: 0.1, long: 0.3, axis: 'z' });
  chain.root.rotation.y = Math.PI / 2;
  field.update([chain], camera, 1 / 60);
  assert.equal(field.count, 3);
  const [a, b, c] = field.spheres.map(s => new Vector3(s.x, s.y, s.z));
  assert.ok(Math.abs(a.distanceTo(c) - 60) < 1e-3 && b.distanceTo(new Vector3(0, 0, -200)) < 1e-3);
});

test('its shade and glow fade with distance and never jump when animals trade places', () => {
  const field = new BodyField(), near = Array.from({ length: MAX_BODIES }, (_, i) => animal(60 + i * 10)), roamer = animal(AIR_END + 60);
  field.update([roamer], camera, 1 / 60);
  assert.ok(field.count === 0 || field.glow[0].w < 0.02);
  // Flies in past the others, so the smallest one gives up its place.
  const total = () => { let sum = 0; for (let i = 0; i < field.count; i++) sum += field.glow[i].w; return sum; };
  let last = null;
  for (let d = 600; d > 40; d -= 0.5) {
    roamer.root.position.z = -d;
    field.update([...near, roamer], camera, 1 / 60);
    if (last !== null) assert.ok(Math.abs(total() - last) < 0.12, `jump at ${d}`);
    last = total();
  }
});

test('vapour trails off behind the way it flies, and a wrap of the origin leaves it alone', () => {
  const field = new BodyField(), flyer = animal(150);
  for (let i = 0; i < 240; i++) { flyer.root.position.x += 20 / 60; field.update([flyer], camera, 1 / 60); }
  assert.ok(field.drift[0].x < -0.8 && Math.abs(field.drift[0].y) < 0.1);
  const before = field.drift[0].clone();
  flyer.root.position.y += 1600;
  field.update([flyer], camera, 1 / 60);
  flyer.root.position.y -= 1600;
  field.update([flyer], camera, 1 / 60);
  assert.ok(before.sub(field.drift[0]).length() < 0.05);
});

test('an animal without a proper place never reaches the clouds, and is welcome back after', () => {
  const field = new BodyField(), lost = animal(150);
  lost.root.position.x = NaN;
  field.update([lost, animal(200)], camera, 1 / 60);
  assert.equal(field.count, 1);
  lost.root.position.x = 0;
  field.update([lost], camera, 1 / 60);
  field.update([lost], camera, 1 / 60);
  assert.ok([field.spheres[0], field.drift[0]].every(v => v.toArray().every(Number.isFinite)));
});
