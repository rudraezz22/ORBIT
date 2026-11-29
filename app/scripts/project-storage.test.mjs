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
