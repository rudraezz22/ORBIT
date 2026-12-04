export const CHAT_HISTORY_LIMIT = 8;
export const CHAT_HISTORY_MAX_CHARS = 4000;

export function newChatPath(id = crypto.randomUUID()) {
  return `/chat?id=${encodeURIComponent(id)}`;
}

export const CHAT_SESSION_TITLE_MAX_CHARS = 40;

/**
 * Build the first-message chat title for a brand new session.
 * @param {unknown} text
 * @param {number} maxChars
 * @returns {string}
 */
export function sessionTitleFromQuestion(text, maxChars = CHAT_SESSION_TITLE_MAX_CHARS) {
  const normalized = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!normalized) return 'Chat';
  return normalized.length > maxChars
    ? normalized.slice(0, maxChars) + '...'
    : normalized;
}

export function chatHistoryPayload(messages, limit = CHAT_HISTORY_LIMIT, maxChars = CHAT_HISTORY_MAX_CHARS) {
  return messages.slice(-limit).flatMap((message) => {
    const text = String(message?.text ?? '').trim().slice(0, maxChars);
    if (!text) return [];
    return [{
      role: message.isUser ? 'user' : 'assistant',
      text,
    }];
  });
}
