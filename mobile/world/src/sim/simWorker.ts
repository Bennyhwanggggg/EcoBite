import { runSimCommand, toWireReply, type SimWorkerState, type WireRequest } from './simThread';

const state: SimWorkerState = { session: null, lastBucket: -1 };

type SimWorkerScope = {
  onmessage: ((event: MessageEvent<WireRequest>) => void) | null;
  postMessage: (message: unknown) => void;
};
const scope = self as unknown as SimWorkerScope;

scope.onmessage = (event) => {
  const request = event.data;
  if (request.op === 'ping') {
    scope.postMessage({ id: request.id, ping: true, thread: 'worker' });
    return;
  }
  try {
    const started = performance.now();
    const result = runSimCommand(state, request, {
      forceSnapshot: request.forceSnapshot,
      visualImmediate: request.visualImmediate,
    });
    scope.postMessage(toWireReply(request, result, performance.now() - started, 'worker'));
  } catch (err) {
    scope.postMessage({
      id: request.id,
      error: err instanceof Error ? err.message : String(err),
      thread: 'worker',
    });
  }
};
