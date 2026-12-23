// npm run build: makes the release of this platform in dist/: foreman-<platform>-<arch>/ with the executable, the
// node-pty addon, the page and xterm, then the same folder as a .tar.gz with its SHA-256. The executable is this Node with
// foreman's code inside (a single executable application), so it is built on each platform for that platform.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const modules = path.join(root, 'node_modules');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const { platform, arch } = process;
const name = `foreman-${platform}-${arch}`;
const dist = path.join(root, 'dist');
const work = path.join(dist, '.work');
const out = path.join(dist, name);
const exe = path.join(out, platform === 'win32' ? 'foreman.exe' : 'foreman');
// The fuse postject looks for, fixed by Node for single executable applications.
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

const run = (file, args) => execFileSync(file, args, { stdio: 'inherit' });
const copy = (from, to) => fs.cpSync(from, to, { recursive: true });

fs.rmSync(out, { recursive: true, force: true });
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

// One CommonJS file, which is what a single executable application runs. node-pty is loaded from beside the executable.
await build({
  entryPoints: [path.join(root, 'src', 'cli.js')],
  outfile: path.join(work, 'foreman.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['node-pty'],
  define: { __FOREMAN_VERSION__: JSON.stringify(version), 'import.meta.url': 'undefined' },
  logLevel: 'warning',
});

fs.writeFileSync(path.join(work, 'sea.json'), JSON.stringify({ main: path.join(work, 'foreman.cjs'), output: path.join(work, 'foreman.blob'), disableExperimentalSEAWarning: true }));
run(process.execPath, ['--experimental-sea-config', path.join(work, 'sea.json')]);

fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(process.execPath, exe);
fs.chmodSync(exe, 0o755);
if (platform === 'darwin') run('codesign', ['--remove-signature', exe]);
run(process.execPath, [path.join(modules, 'postject', 'dist', 'cli.js'), exe, 'NODE_SEA_BLOB', path.join(work, 'foreman.blob'), '--sentinel-fuse', FUSE, ...(platform === 'darwin' ? ['--macho-segment-name', 'NODE_SEA'] : [])]);
// Apple silicon runs nothing unsigned; an ad-hoc signature is enough for a binary that was not downloaded by a browser.
if (platform === 'darwin') run('codesign', ['--sign', '-', exe]);

// node-pty at run time: its code, its manifest, and the addon it built or the prebuilt one for this platform.
const pty = path.join(modules, 'node-pty');
const ptyOut = path.join(out, 'lib', 'node_modules', 'node-pty');
for (const part of ['lib', 'package.json']) copy(path.join(pty, part), path.join(ptyOut, part));
const built = path.join(pty, 'build', 'Release');
if (fs.existsSync(built)) {
  for (const file of fs.readdirSync(built).filter((f) => f.endsWith('.node') || f === 'spawn-helper' || f.endsWith('.dll') || f.endsWith('.exe'))) copy(path.join(built, file), path.join(ptyOut, 'build', 'Release', file));
}
const prebuilt = path.join(pty, 'prebuilds', `${platform}-${arch}`);
if (fs.existsSync(prebuilt)) copy(prebuilt, path.join(ptyOut, 'prebuilds', `${platform}-${arch}`));
for (const helper of [path.join(ptyOut, 'build', 'Release', 'spawn-helper'), path.join(ptyOut, 'prebuilds', `${platform}-${arch}`, 'spawn-helper')]) {
  if (fs.existsSync(helper)) fs.chmodSync(helper, 0o755);
}

copy(path.join(root, 'public'), path.join(out, 'public'));
const vendor = {
  'xterm.js': '@xterm/xterm/lib/xterm.js',
  'xterm.css': '@xterm/xterm/css/xterm.css',
  'addon-fit.js': '@xterm/addon-fit/lib/addon-fit.js',
  'addon-web-links.js': '@xterm/addon-web-links/lib/addon-web-links.js',
  'addon-unicode11.js': '@xterm/addon-unicode11/lib/addon-unicode11.js',
};
for (const [file, from] of Object.entries(vendor)) copy(path.join(modules, from), path.join(out, 'vendor', file));

const archive = `${name}.tar.gz`;
run('tar', ['-czf', path.join(dist, archive), '-C', dist, name]);
const hash = createHash('sha256').update(fs.readFileSync(path.join(dist, archive))).digest('hex');
fs.writeFileSync(path.join(dist, `${archive}.sha256`), `${hash}  ${archive}\n`);
fs.rmSync(work, { recursive: true, force: true });
console.log(`built ${path.relative(root, out)} and ${archive} (foreman ${version})`);
