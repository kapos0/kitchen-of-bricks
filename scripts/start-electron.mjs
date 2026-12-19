import { spawn } from 'child_process';
import fs from 'fs';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const electronBinary = require('electron');

function needsNoSandboxOnLinux() {
  if (process.platform !== 'linux') return false;

  // Check if Electron's chrome-sandbox helper is actually root-owned SUID (04755)
  try {
    const path = require('path');
    const helper = path.join(path.dirname(electronBinary), 'chrome-sandbox');
    if (fs.existsSync(helper)) {
      const st = fs.statSync(helper);
      if (st.uid === 0 && (st.mode & 0o4000) !== 0) {
        return false;
      }
    }
  } catch {
    // ignore stat failure and check kernel restriction directly
  }

  // Ubuntu 24.04+/26.04 restricts unprivileged user namespaces via AppArmor
  try {
    const sysctl = '/proc/sys/kernel/apparmor_restrict_unprivileged_userns';
    if (fs.existsSync(sysctl) && fs.readFileSync(sysctl, 'utf8').trim() === '1') {
      return true;
    }
  } catch {
    // ignore
  }

  return false;
}

const extraArgs = process.argv.slice(2);
const hasExplicitSandboxFlag = extraArgs.some(
  (arg) => arg === '--no-sandbox' || arg === '--disable-setuid-sandbox',
);

const args = [
  '.',
  ...(!hasExplicitSandboxFlag && needsNoSandboxOnLinux() ? ['--no-sandbox'] : []),
  ...extraArgs,
];

const childEnv = { ...process.env };
delete childEnv.ELECTRON_RUN_AS_NODE;

const child = spawn(electronBinary, args, {
  stdio: 'inherit',
  env: childEnv,
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});

child.on('error', (err) => {
  console.error('[Brick\'kitchen] Failed to launch Electron:', err.message);
  process.exit(1);
});
