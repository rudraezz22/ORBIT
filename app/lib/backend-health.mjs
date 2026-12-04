/**
 * @typedef {{
 *   status: 'ok',
 *   llm_provider: string,
 *   llm_model: string,
 *   ollama_reachable: boolean,
 *   ollama_generation_status: 'unknown' | 'available' | 'degraded',
 *   ollama_generation_error: string | null,
 *   graph_provider: string
 * }} BackendHealth
 */

/**
 * @param {unknown} value
 * @returns {BackendHealth}
 */
export function parseBackendHealth(value) {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Backend health response was invalid.');
  }

  const data = /** @type {Record<string, unknown>} */ (value);
  if (
    data.status !== 'ok'
    || typeof data.llm_provider !== 'string'
    || typeof data.llm_model !== 'string'
    || typeof data.ollama_reachable !== 'boolean'
    || typeof data.graph_provider !== 'string'
  ) {
    throw new Error('Backend health response was invalid.');
  }

  const generationStatus = data.ollama_generation_status;
  const validGenerationStatus = generationStatus === 'available'
    || generationStatus === 'degraded'
    || generationStatus === 'unknown';

  return {
    status: 'ok',
    llm_provider: data.llm_provider,
    llm_model: data.llm_model,
    ollama_reachable: data.ollama_reachable,
    ollama_generation_status: validGenerationStatus ? generationStatus : 'unknown',
    ollama_generation_error: typeof data.ollama_generation_error === 'string'
      ? data.ollama_generation_error
      : null,
    graph_provider: data.graph_provider,
  };
}

/**
 * @param {BackendHealth | null} health
 */
export function classifyBackendHealth(health) {
  if (!health) return { connected: false, aiWarning: false };
  const connected = health.status === 'ok';
  const aiWarning = connected
    && health.llm_provider === 'ollama'
    && (!health.ollama_reachable || health.ollama_generation_status === 'degraded');

  return { connected, aiWarning };
}
