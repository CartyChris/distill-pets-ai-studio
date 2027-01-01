// The open world is the largest single screen. Load its engine the first time
// someone opens it, and hold any early taps until it is ready.
let module;
const load = () => (module ||= import('./world-engine.js').catch((error) => { module = null; throw error; }));
export const warmWorld = () => { load().catch(() => {}); };

export function createLazyWorld(options, { onReady = () => {}, onError = () => {} } = {}) {
  let engine = null,
    canvas = null,
    starting = null;
  const waiting = [];
  function start() {
    starting ||= load().then(({ createWorldEngine }) => {
      engine = createWorldEngine(options);
      if (canvas) engine.mount(canvas);
      for (const [type, payload] of waiting.splice(0)) engine.command(type, payload);
      onReady();
      return engine;
    }).catch((error) => {
      starting = null;
      onError(error);
      throw error;
    });
    return starting;
  }
  const quiet = () => { start().catch(() => {}); };
  return {
    mount(next) {
      canvas = next;
      if (engine) engine.mount(next);
      else if (next) quiet();
    },
    command(type, payload) {
      if (engine) return engine.command(type, payload);
      if (waiting.length < 40) waiting.push([type, payload]);
      if (canvas) quiet();
      return this.metrics();
    },
    metrics: () => engine?.metrics() || {
      loading: true, biome: '', following: options.getState().follow || 'milo', navigation: null,
      play: null, paused: false, mounted: false, runningLoops: 0, resources: 0, frames: 0, assets: 0,
    },
    directory: () => engine?.directory() || [],
    capture: async (settings) => (engine || (await start())).capture(settings),
    destroy() { canvas = null; waiting.length = 0; engine?.destroy(); },
  };
}
