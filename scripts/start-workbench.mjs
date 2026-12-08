import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const backend = resolve('vendor/formfabric/backend');
const python = resolve('vendor/formfabric/.venv/Scripts/python.exe');
if (!existsSync(python)) {
  console.error('Install FormFabric dependencies with Setup-FormFabric.cmd first.');
  process.exit(1);
}
const editor = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '8280'], { cwd: backend, stdio: 'inherit', windowsHide: true });
const studio = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--open'], { stdio: 'inherit', windowsHide: true });
const stop = () => { editor.kill(); studio.kill(); };
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
editor.once('error', error => { console.error(error.message); stop(); process.exitCode = 1; });
studio.once('exit', code => { stop(); process.exitCode = code ?? 0; });
