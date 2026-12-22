import assert from 'node:assert/strict';
import test from 'node:test';
import { HDRPipeline } from '../src/rendering/HDRPipeline.js';

// Drive the real target sizing logic without creating a WebGL context.
function play(pipeline, fps, seconds) {
  for (let i = 0; i < fps * seconds; i++) {
    pipeline.updateAdaptivePerformance(1000 / fps, 1 / fps);
  }
}

function createPipeline(t, preset) {
  const originalWindow = globalThis.window;
  globalThis.window = { devicePixelRatio: 1 };
  t.after(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  });
  const pipeline = new HDRPipeline({ setDrawingBufferSize() {} }, {});
  pipeline.resize(2560, 1440);
  pipeline.setQuality(preset);
  return pipeline;
}

test('every quality preset covers the full ray without gaps or overlapping intervals', t => {
  const p = createPipeline(t, 'cinematic');
  for (const preset of ['medium', 'high', 'ultra', 'cinematic']) {
    p.setQuality(preset);
    const { uMaxSteps, uMarchIntervals } = p.cloudMaterial.uniforms;
    const intervals = uMarchIntervals.value;
    let end = 0;
    for (let i = 0; i < uMaxSteps.value; ++i) {
      const start = intervals[i * 2], size = intervals[i * 2 + 1];
      assert.ok(Math.abs(start - end) < 0.001, `${preset} interval ${i}`);
      assert.ok(size > 0 && Number.isFinite(size));
      end = start + size;
    }
    assert.ok(end >= 4600, preset);
  }
});

test('cloud and scene resizes preserve the last complete frame until the next resolve', t => {
  const p = createPipeline(t, 'cinematic');
  const frame = () => {
    const target = p._prepareHistoryTarget();
    assert.deepEqual([target.width, target.height], [p.volWidth, p.volHeight]);
    const metadata = target.textures[1].image;
    assert.deepEqual([metadata.width, metadata.height], [p.volWidth, p.volHeight]);
    p.historyIndex = 1 - p.historyIndex;
    p.historyValid = true;
    return target;
  };

  let previous = frame();
  for (const resize of [
    () => play(p, 30, 0.6), // just the cloud buffer
    () => p.setRenderScale(0.75),
    () => p.setQuality('ultra'),
  ]) {
    const oldWidth = previous.width;
    resize();
    assert.notEqual(p.volWidth, oldWidth);
    assert.ok(p.historyValid);
    assert.equal(p.cloudHistoryTargets[p.historyIndex], previous);
    const next = frame();
    assert.notEqual(next, previous);
    assert.equal(previous.width, oldWidth);
    previous = next;
  }
  frame();
  assert.ok(p.cloudHistoryTargets.every(target => target.width === p.volWidth));
  p.resetHistory();
  assert.equal(p.historyValid, false);
});

for (const preset of ['ultra', 'cinematic']) {
  test(`${preset} recovers at 60 Hz and respects manual and capture resolution`, t => {
    const pipeline = createPipeline(t, preset);
    const start = pipeline.width;
    play(pipeline, 28, 4);
    const reduced = pipeline.width;
    assert.ok(reduced < start);
    play(pipeline, 60, 5);
    assert.equal(pipeline.width, reduced);
    play(pipeline, 60, 5);
    assert.ok(pipeline.width > reduced);

    pipeline.setRenderScale(0.75);
    play(pipeline, 26, 6);
    const reducedClouds = pipeline.volWidth;
    play(pipeline, 60, 10);
    assert.ok(pipeline.volWidth > reducedClouds);
    assert.deepEqual([pipeline.width, pipeline.height], [1920, 1080]);

    pipeline.autoScaleEnabled = false;
    pipeline.setQuality(preset);
    play(pipeline, 20, 10);
    assert.equal(pipeline.width, 2560);
    assert.equal(pipeline.dynamicVolScale, pipeline.preset.volScale);
  });
}
