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
