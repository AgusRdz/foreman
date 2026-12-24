// npm run build: makes a release in dist/: foreman-<platform>-<arch>/ with the executable, the node-pty addon, the page
// and xterm, then the same folder as a .tar.gz with its SHA-256. The executable is a Node with foreman's code inside (a
// single executable application). By default it is this machine's Node, for this platform. With
// `-- --target darwin-arm64 --node <path>` it is another platform's Node of this same version, which is how macOS
// is built on Linux; the macOS executable is then signed with rcodesign, which must be on PATH.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const modules = path.join(root, 'node_modules');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const option = (name) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : undefined;
};
const host = `${process.platform}-${process.arch}`;
const target = option('--target') ?? host;
const [platform, arch] = target.split('-');
// The blob is made by this Node and only runs in a Node of the same version, so another platform's Node must be one.
const base = option('--node') ?? process.execPath;
const native = target === host;
if (!native && !option('--node')) throw new Error(`building ${target} on ${host} needs --node with that platform's Node ${process.version}`);
const name = `foreman-${target}`;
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
fs.copyFileSync(base, exe);
fs.chmodSync(exe, 0o755);
const onMac = process.platform === 'darwin';
if (platform === 'darwin' && onMac) run('codesign', ['--remove-signature', exe]);
run(process.execPath, [path.join(modules, 'postject', 'dist', 'cli.js'), exe, 'NODE_SEA_BLOB', path.join(work, 'foreman.blob'), '--sentinel-fuse', FUSE, ...(platform === 'darwin' ? ['--macho-segment-name', 'NODE_SEA'] : [])]);
// Apple silicon runs nothing unsigned; an ad-hoc signature is enough for a binary that was not downloaded by a browser.
// rcodesign signs ad hoc when given no key, replacing the signature the injection broke.
if (platform === 'darwin') run(onMac ? 'codesign' : 'rcodesign', onMac ? ['--sign', '-', exe] : ['sign', exe]);

// node-pty at run time: its code, its manifest, and the addon it built here or the prebuilt one for the target. One it
// built is for this machine, so building another platform takes only the prebuilt one.
const pty = path.join(modules, 'node-pty');
const ptyOut = path.join(out, 'lib', 'node_modules', 'node-pty');
for (const part of ['lib', 'package.json']) copy(path.join(pty, part), path.join(ptyOut, part));
const built = path.join(pty, 'build', 'Release');
if (native && fs.existsSync(built)) {
  for (const file of fs.readdirSync(built).filter((f) => f.endsWith('.node') || f === 'spawn-helper' || f.endsWith('.dll') || f.endsWith('.exe'))) copy(path.join(built, file), path.join(ptyOut, 'build', 'Release', file));
}
const prebuilt = path.join(pty, 'prebuilds', `${platform}-${arch}`);
if (fs.existsSync(prebuilt)) copy(prebuilt, path.join(ptyOut, 'prebuilds', `${platform}-${arch}`));
else if (!native) throw new Error(`node-pty has no prebuilt addon for ${target}`);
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
  'addon-image.js': '@xterm/addon-image/lib/addon-image.js',
  'addon-image.js.LICENSE.txt': '@xterm/addon-image/lib/addon-image.js.LICENSE.txt',
};
for (const [file, from] of Object.entries(vendor)) copy(path.join(modules, from), path.join(out, 'vendor', file));
// The release carries foreman's license, and the notices of the MIT packages it bundles, as their license asks.
copy(path.join(root, 'LICENSE'), path.join(out, 'LICENSE'));
copy(path.join(pty, 'LICENSE'), path.join(ptyOut, 'LICENSE'));
copy(path.join(modules, '@xterm/xterm/LICENSE'), path.join(out, 'vendor', 'LICENSE'));

const archive = `${name}.tar.gz`;
run('tar', ['-czf', path.join(dist, archive), '-C', dist, name]);
const hash = createHash('sha256').update(fs.readFileSync(path.join(dist, archive))).digest('hex');
fs.writeFileSync(path.join(dist, `${archive}.sha256`), `${hash}  ${archive}\n`);
fs.rmSync(work, { recursive: true, force: true });
console.log(`built ${path.relative(root, out)} and ${archive} (foreman ${version})`);
