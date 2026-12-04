import assert from 'node:assert/strict';
import test from 'node:test';
import {
  documentListViewState,
  documentStatusLabel,
  parseDocumentsResponse,
} from '../lib/document-list.mjs';

const existingPartialDocument = {
  id: 'existing-id',
  filename: 'notes.txt',
  content_type: 'text/plain',
  status: 'partial',
  chunk_count: 3,
  created_at: 1700000000000,
  error: 'Graph extraction was incomplete.',
};

test('parses persisted documents including partial records', () => {
  assert.deepEqual(parseDocumentsResponse({
    documents: [existingPartialDocument],
  }), [existingPartialDocument]);
});

test('preserves a genuinely empty document list', () => {
  assert.deepEqual(parseDocumentsResponse({ documents: [] }), []);
});

test('rejects malformed or missing document-list responses', () => {
  assert.throws(
    () => parseDocumentsResponse({}),
    /Document list response was invalid/,
  );
  assert.throws(
    () => parseDocumentsResponse({ documents: [{ ...existingPartialDocument, status: null }] }),
    /Document list contained an invalid record/,
  );
});

test('maps all persisted ingestion statuses to clear display labels', () => {
  assert.equal(documentStatusLabel('ingested'), 'Completed');
  assert.equal(documentStatusLabel('completed'), 'Completed');
  assert.equal(documentStatusLabel('partial'), 'Partial');
  assert.equal(documentStatusLabel('processing'), 'Processing');
  assert.equal(documentStatusLabel('failed'), 'Failed');
});

test('keeps an unknown backend status visible instead of implying completion', () => {
  assert.equal(documentStatusLabel('mystery'), 'Unknown (mystery)');
});

test('distinguishes an empty knowledge base from listing failures', () => {
  assert.equal(documentListViewState(false, null, 0), 'empty');
  assert.equal(documentListViewState(false, 'database unavailable', 0), 'error');
  assert.equal(documentListViewState(false, 'temporary network error', 2), 'documents-with-error');
  assert.equal(documentListViewState(true, null, 0), 'loading');
});
