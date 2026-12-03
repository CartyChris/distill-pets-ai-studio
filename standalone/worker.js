import artifact from '../src/learning-core/distill_pets_core.wasm';
import { evaluateCore } from '../src/learning-core/reference.js';
import { instantiateCore } from '../src/learning-core/wasm.js';

let engine = 'JavaScript worker';
const ready = instantiateCore(artifact).then(run => {
  const probe = run({ version: 1, operation: 'plan_session', tasks: 1, rounds: 1, reference: false, maxTokens: 1 });
  if (!probe.ok || probe.result.plannedCalls !== 3) throw Error('Embedded core self-check failed');
  engine = 'Rust / WebAssembly';
  return run;
}).catch(() => evaluateCore);

self.onmessage = async ({ data }) => {
  const { id, input } = data;
  const run = await ready;
  let result;
  try {
    result = run(input);
  } catch {
    engine = 'JavaScript worker';
    result = evaluateCore(input);
  }
  self.postMessage({ id, result, engine });
};
