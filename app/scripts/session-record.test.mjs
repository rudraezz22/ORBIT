import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeSessionName,
  normalizeSessionMessages,
  parseStoredMessages,
  resolveSessionName,
} from '../lib/session-record.mjs';

test('an update without a name keeps the existing session name', () => {
  assert.equal(resolveSessionName('Renamed chat', null), 'Renamed chat');
  assert.equal(resolveSessionName('Renamed chat', ''), 'Renamed chat');
  assert.equal(resolveSessionName('Renamed chat', '   '), 'Renamed chat');
});

test('an explicit name still wins and is trimmed', () => {
  assert.equal(resolveSessionName('Old', '  New title  '), 'New title');
});

test('a new session without any name gets a fallback', () => {
  assert.equal(resolveSessionName(null, null), 'Chat');
});

test('session names are collapsed and bounded', () => {
  assert.equal(normalizeSessionName('  two\n lines  '), 'two lines');
  assert.equal(normalizeSessionName(''), null);
  assert.equal(normalizeSessionName('x'.repeat(500))?.length, 120);
});

test('stored session messages survive corrupt or unexpected JSON', () => {
  assert.deepEqual(parseStoredMessages('[{"text":"hi"}]'), [{ text: 'hi' }]);
  assert.deepEqual(parseStoredMessages('[{"text":"hi"}]'.slice(1)), []);
  assert.deepEqual(parseStoredMessages('{"not":"an array"}'), []);
  assert.deepEqual(parseStoredMessages(''), []);
  assert.deepEqual(parseStoredMessages(null), []);
  assert.deepEqual(parseStoredMessages([{ text: 'object' }]), [{ text: 'object' }]);
});

test('request payloads reject non-array messages', () => {
  assert.equal(normalizeSessionMessages('nope'), null);
  assert.deepEqual(normalizeSessionMessages([]), []);
  assert.deepEqual(normalizeSessionMessages([{ text: 'hi' }]), [{ text: 'hi' }]);
});
