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
