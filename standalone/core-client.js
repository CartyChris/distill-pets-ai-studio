import { LearningEngine as BaseLearningEngine } from '../src/learning-core/client.js';
import workerSource from 'distill:embedded-worker';

function createWorker() {
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  try {
    return new Worker(url);
  } finally {
    // Some browsers defer the first read of the blob until construction returns.
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}

export class LearningEngine extends BaseLearningEngine {
  constructor(options = {}) {
    super({ workerFactory: createWorker, ...options });
  }
}
