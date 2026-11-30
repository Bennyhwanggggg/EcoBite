import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const mobileDir = fileURLToPath(new URL('../mobile/', import.meta.url));
const mobileNodeModules = new URL('../mobile/node_modules/', import.meta.url);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const run = (args) => {
  const result = spawnSync(npm, args, {
    cwd: mobileDir,
    stdio: 'inherit',
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
};

if (!existsSync(mobileNodeModules)) {
  console.log('Installing EcoBite mobile dependencies...');
  run(['install']);
} else {
  console.log('EcoBite mobile dependencies already installed; skipping install.');
}

run(['run', 'start']);
