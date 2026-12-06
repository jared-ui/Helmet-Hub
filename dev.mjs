import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const phpCandidates = [
  'C:\\xampp\\php\\php.exe',
  'php'
];
const phpBin = phpCandidates.find((p) => p === 'php' || fs.existsSync(p)) || 'php';

const backendDir = path.join(__dirname, 'backend');
const backendIndex = path.join(backendDir, 'index.php');
const frontendDir = path.join(__dirname, 'frontend');

console.log('===================================================================');
console.log(' HelmetHub · Starting PHP 8 Backend (8000) + React Frontend (5173)');
console.log('===================================================================');

// 0. Start XAMPP MySQL (MariaDB) if it is installed and not running yet,
//    so the app saves to MySQL (visible in Workbench / `mysql -u root`) and not the SQLite fallback.
const mysqld = 'C:\\xampp\\mysql\\bin\\mysqld.exe';
const net = await import('net');
const mysqlUp = await new Promise((resolve) => {
  const s = net.connect(3306, '127.0.0.1');
  s.once('connect', () => { s.end(); resolve(true); });
  s.once('error', () => resolve(false));
});
if (mysqlUp) {
  console.log('[MySQL] already running on 127.0.0.1:3306');
} else if (fs.existsSync(mysqld)) {
  console.log('[MySQL] starting XAMPP MySQL on 127.0.0.1:3306 ...');
  spawn(mysqld, ['--defaults-file=C:\\xampp\\mysql\\bin\\my.ini', '--standalone'], {
    cwd: 'C:\\xampp',
    detached: true,
    stdio: 'ignore',
  }).unref();
  await new Promise((r) => setTimeout(r, 3000));
} else {
  console.log('[MySQL] XAMPP not found - the backend will use the SQLite fallback.');
}

// 1. Start PHP built-in server on 127.0.0.1:8000
const phpProc = spawn(phpBin, ['-S', '127.0.0.1:8000', '-t', backendDir, backendIndex], {
  stdio: 'inherit',
  shell: false,
});

phpProc.on('error', (err) => {
  console.error('[PHP Backend Error]:', err.message);
});

// 2. Start Vite React dev server in ./frontend
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const viteProc = spawn(npmCmd, ['run', 'dev'], {
  cwd: frontendDir,
  stdio: 'inherit',
  shell: true,
});

const cleanup = () => {
  try { phpProc.kill(); } catch {}
  try { viteProc.kill(); } catch {}
  process.exit(0);
};

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
viteProc.on('exit', cleanup);
