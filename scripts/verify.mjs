import { spawnSync } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const npxCmd = isWin ? 'npx.cmd' : 'npx';

const steps = [
  { name: 'Automated Tests (npm test)', cmd: npmCmd, args: ['test'] },
  { name: 'TypeScript Type Check (npx tsc --noEmit)', cmd: npxCmd, args: ['tsc', '--noEmit'] },
  { name: 'Production Build (npm run build)', cmd: npmCmd, args: ['run', 'build'], unsetNodeEnv: true },
];

for (const step of steps) {
  console.log(`\n=== Running: ${step.name} ===`);
  const childEnv = { ...process.env };
  if (step.unsetNodeEnv) {
    delete childEnv.NODE_ENV;
  }

  const res = spawnSync(step.cmd, step.args, {
    stdio: 'inherit',
    env: childEnv,
    shell: isWin,
  });

  if (res.status !== 0) {
    console.error(`\nFAIL: ${step.name} exited with code ${res.status ?? 1}.`);
    process.exit(res.status ?? 1);
  }
}

console.log('\nPASS: All tests, TypeScript checks, and production build succeeded.');
