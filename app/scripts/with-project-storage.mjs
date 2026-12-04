import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  APP_DIRECTORY,
  configureProjectStorage,
  sanitizeNextPortEnvironment,
} from './project-storage.mjs';

configureProjectStorage();
sanitizeNextPortEnvironment();
const require = createRequire(import.meta.url);
const nextCli = require.resolve('next/dist/bin/next');
const command = process.argv[2];

if (!['dev', 'build', 'start'].includes(command)) {
  throw new Error('Expected one of: dev, build, start.');
}

const child = spawn(process.execPath, [nextCli, command], {
  cwd: APP_DIRECTORY,
  env: process.env,
  stdio: 'inherit',
});

child.on('error', (error) => {
  console.error('Unable to start Next.js:', error);
  process.exitCode = 1;
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.exitCode = signal === 'SIGINT' ? 130 : 1;
  } else {
    process.exitCode = code ?? 1;
  }
});
