import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));

export const APP_DIRECTORY = path.resolve(scriptDirectory, '..');
export const PROJECT_ROOT = path.resolve(APP_DIRECTORY, '..');
export const APPLICATION_DATABASE_PATH = path.join(
  PROJECT_ROOT,
  'data',
  'database',
  'cognee.db',
);

export function configureProjectStorage(environment = process.env) {
  environment.APP_DATABASE_PATH = APPLICATION_DATABASE_PATH;
  return APPLICATION_DATABASE_PATH;
}

export const DEFAULT_FRONTEND_PORT = 3000;

/**
 * An inherited PORT=0 or an invalid PORT makes Next.js bind a random port,
 * so the documented http://localhost:3000 URL stops working.
 * @param {Record<string, string | undefined>} environment
 * @returns {number}
 */
export function sanitizeNextPortEnvironment(environment = process.env) {
  const raw = String(environment.PORT ?? '').trim();
  if (raw) {
    const port = Number(raw);
    if (Number.isInteger(port) && port >= 1 && port <= 65535) {
      return port;
    }
  }
  delete environment.PORT;
  return DEFAULT_FRONTEND_PORT;
}
