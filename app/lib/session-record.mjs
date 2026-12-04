export const SESSION_NAME_MAX_CHARS = 120;

/**
 * @param {unknown} value
 * @returns {string | null}
 */
export function normalizeSessionName(value) {
  const name = String(value ?? '').replace(/\s+/g, ' ').trim();
  return name ? name.slice(0, SESSION_NAME_MAX_CHARS) : null;
}

/**
 * Keep an existing session name when the caller does not supply a new one, so
 * sending another message never overwrites a user rename.
 *
 * @param {unknown} existingName
 * @param {unknown} incomingName
 * @param {string} fallback
 * @returns {string}
 */
export function resolveSessionName(existingName, incomingName, fallback = 'Chat') {
  return (
    normalizeSessionName(incomingName)
    ?? normalizeSessionName(existingName)
    ?? fallback
  );
}

/**
 * @param {unknown} value
 * @returns {unknown[] | null}
 */
export function normalizeSessionMessages(value) {
  return Array.isArray(value) ? value : null;
}

/**
 * Parse a stored messages column without breaking the whole session list.
 *
 * @param {unknown} value
 * @returns {unknown[]}
 */
export function parseStoredMessages(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
