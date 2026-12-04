import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CHAT_HISTORY_MAX_CHARS,
  chatHistoryPayload,
  newChatPath,
  sessionTitleFromQuestion,
} from '../lib/chat-session.mjs';

test('new chat uses a distinct session URL so /chat remounts', () => {
  const first = newChatPath('11111111-1111-1111-1111-111111111111');
  const second = newChatPath('22222222-2222-2222-2222-222222222222');
  assert.equal(first, '/chat?id=11111111-1111-1111-1111-111111111111');
  assert.notEqual(first, second);
  assert.notEqual(first, '/chat');
});

test('a new session is named from the first question', () => {
  assert.equal(sessionTitleFromQuestion('  What is gravity?  '), 'What is gravity?');
  assert.equal(sessionTitleFromQuestion(''), 'Chat');
  const title = sessionTitleFromQuestion('x'.repeat(200));
  assert.equal(title.length, 43);
  assert.ok(title.endsWith('...'));
});

test('chat history is truncated instead of sending oversized assistant text', () => {
  const payload = chatHistoryPayload([
    { isUser: true, text: 'What is gravity?' },
    { isUser: false, text: 'A'.repeat(CHAT_HISTORY_MAX_CHARS + 50) },
  ]);
  assert.equal(payload[0].role, 'user');
  assert.equal(payload[1].role, 'assistant');
  assert.equal(payload[1].text.length, CHAT_HISTORY_MAX_CHARS);
});
