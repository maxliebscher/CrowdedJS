/**
 * Mount a baked crowd in a compatible module host. The pose belongs
 * to the current camera sample. A fixed world time can have multiple views.
 * The caller owns the crowd unless disposeCrowd is set.
 */
export function createCrowdModule({
  id = 'crowdedjs', crowd, scene, lights, disposeCrowd = false,
} = {}) {
  if (!crowd?.object || typeof crowd.setTime !== 'function' ||
      (disposeCrowd && typeof crowd.dispose !== 'function')) {
    throw new TypeError('createCrowdModule needs a crowd');
  }
  let context = null;
  let attached = null;
  let released = false;
  return {
    id,
    version: '0.1.0',
    crowd,
    ready: crowd.ready,
    init(ctx) {
      if (context || released) throw new Error('Crowd already mounted or released');
      const root = scene ?? ctx.engine?.scene;
      if (root && !crowd.object.parent) {
        root.add(crowd.object);
        attached = root;
      }
      context = ctx;
    },
    prepareView(view) {
      if (!context) return;
      const seconds = view?.sceneTime ?? context.signals?.time;
      if (!Number.isFinite(seconds)) throw new TypeError('Crowd needs finite sceneTime or signals.time');
      // Explicit null requests an uncropped reflection / cube map.
      const camera = view?.camera === undefined ? context.engine?.camera : view.camera;
      const sources = view?.lights === undefined ? lights : view.lights;
      crowd.setTime(seconds, camera, sources);
    },
    dispose() {
      if (!context) return;
      context = null;
      if (attached && crowd.object.parent === attached) attached.remove(crowd.object);
      attached = null;
      if (disposeCrowd) {
        released = true;
        crowd.dispose();
      }
    },
  };
}
