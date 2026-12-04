import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('shared database path is project-root based, not working-directory based', async () => {
  const originalWorkingDirectory = process.cwd();
  const temporaryDirectory = mkdtempSync(
    path.join(os.tmpdir(), 'cognee-storage-path-test-'),
  );

  try {
    process.chdir(temporaryDirectory);
    const storage = await import(
      `./project-storage.mjs?cwd-test=${Date.now()}`
    );
    const environment = {};
    const resolvedPath = storage.configureProjectStorage(environment);
    const expectedPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '..',
      '..',
      'data',
      'database',
      'cognee.db',
    );

    assert.equal(resolvedPath, expectedPath);
    assert.equal(environment.APP_DATABASE_PATH, expectedPath);
    assert.equal(path.isAbsolute(resolvedPath), true);
  } finally {
    process.chdir(originalWorkingDirectory);
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test('an inherited PORT=0 does not make Next.js bind a random port', async () => {
  const storage = await import('./project-storage.mjs');
  const environment = { PORT: '0' };

  assert.equal(storage.sanitizeNextPortEnvironment(environment), 3000);
  assert.equal('PORT' in environment, false);
});

test('a valid PORT is preserved and invalid values are dropped', async () => {
  const storage = await import('./project-storage.mjs');

  assert.equal(storage.sanitizeNextPortEnvironment({ PORT: '4321' }), 4321);
  assert.equal('PORT' in { PORT: '4321' }, true);

  const invalid = { PORT: 'nope' };
  assert.equal(storage.sanitizeNextPortEnvironment(invalid), 3000);
  assert.equal('PORT' in invalid, false);
});
