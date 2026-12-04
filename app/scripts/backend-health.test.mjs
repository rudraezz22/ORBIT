import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyBackendHealth, parseBackendHealth } from '../lib/backend-health.mjs';

const healthyBackend = (overrides = {}) => ({
  status: 'ok',
  llm_provider: 'ollama',
  llm_model: 'qwen3:4b',
  ollama_reachable: true,
  ollama_generation_status: 'available',
  ollama_generation_error: null,
  graph_provider: 'kuzu',
  ...overrides,
});

test('reachable backend is connected with Ollama available', () => {
  const result = classifyBackendHealth(parseBackendHealth(healthyBackend()));
  assert.deepEqual(result, { connected: true, aiWarning: false });
});

test('backend request failure is disconnected without an AI warning', () => {
  assert.deepEqual(classifyBackendHealth(null), {
    connected: false,
    aiWarning: false,
  });
});

test('reachable backend stays connected when Ollama is unavailable', () => {
  const health = parseBackendHealth(healthyBackend({ ollama_reachable: false }));
  assert.deepEqual(classifyBackendHealth(health), {
    connected: true,
    aiWarning: true,
  });
});

test('generation failures warn about AI without disconnecting the backend', () => {
  const health = parseBackendHealth(healthyBackend({
    ollama_generation_status: 'degraded',
    ollama_generation_error: 'ReadTimeout',
  }));
  assert.deepEqual(classifyBackendHealth(health), {
    connected: true,
    aiWarning: true,
  });
});

test('the indicator recovers from a temporary Ollama failure', () => {
  const unavailable = classifyBackendHealth(parseBackendHealth(
    healthyBackend({ ollama_reachable: false }),
  ));
  const recovered = classifyBackendHealth(parseBackendHealth(healthyBackend()));
  assert.deepEqual(unavailable, { connected: true, aiWarning: true });
  assert.deepEqual(recovered, { connected: true, aiWarning: false });
});

test('non-healthy backend responses are rejected', () => {
  assert.throws(
    () => parseBackendHealth(healthyBackend({ status: 'unavailable' })),
    /health response was invalid/,
  );
});
