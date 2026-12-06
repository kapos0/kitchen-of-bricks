const fs = require('fs');
const path = require('path');

/**
 * electron-builder afterPack hook:
 * On Linux AppImage mounts (where FUSE cannot host a root-owned SUID chrome-sandbox),
 * Ubuntu 24.04+/26.04 sets kernel.apparmor_restrict_unprivileged_userns=1 which causes
 * Chromium to abort on double-click unless --no-sandbox is passed.
 * This lightweight POSIX wrapper preserves normal sandboxing when unprivileged userns
 * is allowed, and transparently falls back to --no-sandbox only when restricted.
 */
exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'linux') return;

  const execName = context.packager.executableName;
  const binPath = path.join(context.appOutDir, execName);
  const realBinPath = path.join(context.appOutDir, `${execName}.bin`);

  if (!fs.existsSync(binPath) || fs.existsSync(realBinPath)) return;

  fs.renameSync(binPath, realBinPath);

  const wrapper = `#!/bin/sh
unset ELECTRON_RUN_AS_NODE
HERE="$(dirname "$(readlink -f "$0")")"
RESTRICTED=0
if [ -r /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]; then
  if [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = "1" ]; then
    RESTRICTED=1
  fi
fi
if [ "$RESTRICTED" = "1" ]; then
  exec "$HERE/${execName}.bin" --no-sandbox "$@"
else
  exec "$HERE/${execName}.bin" "$@"
fi
`;

  fs.writeFileSync(binPath, wrapper, { mode: 0o755 });
};
