import { spawn, spawnSync } from 'node:child_process';
import { constants, accessSync, existsSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const vendor = join(root, 'vendor', 'formfabric');
const backend = join(vendor, 'backend');
const environment = join(vendor, '.venv');
const python = join(environment, 'Scripts', 'python.exe');
const vite = join(root, 'node_modules', 'vite', 'bin', 'vite.js');
const host = '127.0.0.1';
const editorPort = 8280;
const studioPort = 4184;
const noOpen = process.argv.includes('--no-open');
const children = [];

function run(command, args, description) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' });
  if (result.status !== 0) throw new Error(description + ' failed. See the message above.');
}

function findPython() {
  const candidates = [
    [join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python314', 'python.exe'), []],
    ['python.exe', []],
    ['py.exe', ['-3.14']],
  ];
  const check = 'import sys,struct; sys.exit(0 if sys.version_info[:2]==(3,14) and struct.calcsize("P")==8 else 1)';
  return candidates.find(([exe, args]) => spawnSync(exe, [...args, '-c', check], { stdio: 'ignore' }).status === 0);
}

function prepareEditor() {
  if (!existsSync(python)) {
    const selected = findPython();
    if (!selected) throw new Error('Install 64-bit Python 3.14 from python.org, then open Start-Workbench.cmd again.');
    run(selected[0], [...selected[1], '-m', 'venv', environment], 'Creating the FormFabric Python environment');
  }
  const ready = spawnSync(python, ['-c', 'import uvicorn, fastapi, python_multipart, keyring'], { stdio: 'ignore' });
  if (ready.status !== 0) {
    run(python, ['-m', 'pip', 'install', '-r', join(backend, 'requirements.txt')], 'Installing FormFabric dependencies');
  }
}

function npm(command, description) {
  run(process.env.ComSpec || 'cmd.exe', ['/d', '/c', command], description);
}

function start(command, args, cwd, env = process.env) {
  const child = spawn(command, args, { cwd, env, stdio: 'inherit', windowsHide: true });
  children.push(child);
  child.once('error', error => console.error(error.message));
  return child;
}

function editorEnvironment() {
  const selected = process.env.FORMFABRIC_DATA_DIR;
  if (selected) return process.env;
  const standard = join(homedir(), 'Formfabric');
  try {
    mkdirSync(standard, { recursive: true });
    accessSync(standard, constants.W_OK);
    return process.env;
  } catch {
    const fallback = join(root, '.formfabric-data');
    mkdirSync(fallback, { recursive: true });
    return { ...process.env, FORMFABRIC_DATA_DIR: fallback };
  }
}

function stop() {
  for (const child of children) {
    if (child.exitCode === null) child.kill();
  }
}

async function health(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(800) });
    const body = response.ok ? await response.json() : null;
    return body?.ok === true && body.app === 'formfabric';
  } catch {
    return false;
  }
}

function portFree(port) {
  return new Promise(resolve => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.listen(port, host, () => probe.close(() => resolve(true)));
  });
}

async function waitForEditor(child, url) {
  for (let attempt = 0; attempt < 40 && child.exitCode === null && child.pid; attempt++) {
    if (await health(url)) return;
    await delay(300);
  }
  throw new Error('The FormFabric service did not start on port 8280. Review its error above.');
}

async function launch() {
  const editorHealth = `http://${host}:${editorPort}/api/health`;
  const alreadyReady = await health(editorHealth);
  if (!alreadyReady && !(await portFree(editorPort))) {
    throw new Error('Port 8280 is already in use by another service. Close the program using that port, then try again.');
  }
  const availableStudioPorts = [studioPort, 4185, 4186];
  let port;
  for (const candidate of availableStudioPorts) {
    const url = `http://${host}:${candidate}/`;
    if (alreadyReady && await health(`${url}formfabric-health`)) {
      console.log(`The Workbench is already running at ${url}. Use the existing browser tab for Pattern & Seams.`);
      return;
    }
    if (await portFree(candidate)) {
      port = candidate;
      break;
    }
  }
  if (!port) throw new Error('The Workbench ports 4184 to 4186 are already in use. Close a previous Workbench window, then try again.');
  if (!existsSync(vite)) npm('npm.cmd ci --no-audit --no-fund', 'Installing Workbench dependencies');
  if (!existsSync(join(root, 'dist', 'index.html'))) npm('npm.cmd run build', 'Building the Workbench');
  if (!alreadyReady) {
    prepareEditor();
    const editor = start(python, ['-m', 'uvicorn', 'app.main:app', '--host', host, '--port', String(editorPort)], backend, editorEnvironment());
    await waitForEditor(editor, editorHealth);
    editor.once('exit', () => console.error('Pattern & Seams stopped. Close this window and open Start-Workbench.cmd to restart it.'));
  }
  const url = `http://${host}:${port}/`;
  console.log(`Open ${url} and choose Production > Pattern & Seams. Keep this window open.`);
  const args = [vite, 'preview', '--host', host, '--port', String(port)];
  if (!noOpen) args.push('--open');
  const studio = start(process.execPath, args, root);
  studio.once('exit', code => { stop(); process.exitCode = code ?? 0; });
  studio.once('error', () => { stop(); process.exitCode = 1; });
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
launch().catch(error => {
  console.error(error.message);
  stop();
  process.exitCode = 1;
});
