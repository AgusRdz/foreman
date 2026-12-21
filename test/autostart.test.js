import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { autostartFile, autostartInstalled, installAutostart, startupDir, uninstallAutostart, vbsScript } from '../src/autostart.js';

const SPEC = {
  node: 'C:\\Program Files\\nodejs\\node.exe',
  script: 'C:\\dev\\my repo\\src\\server\\index.js',
  home: 'C:\\Users\\me\\.foreman',
};

const decode = (file) => {
  const bytes = fs.readFileSync(file);
  assert.deepEqual([...bytes.subarray(0, 2)], [0xff, 0xfe]);
  return bytes.subarray(2).toString('utf16le');
};
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `foreman-${name}-`));

test('the Startup folder is under the roaming profile, and unknown without one', () => {
  assert.equal(startupDir({ APPDATA: 'C:\\Users\\me\\AppData\\Roaming' }), path.join('C:\\Users\\me\\AppData\\Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup'));
  assert.equal(startupDir({}), null);
  assert.equal(autostartFile('D:\\startup'), path.join('D:\\startup', 'foreman.vbs'));
});

test('the script starts node on the server hidden, without waiting, with both logs appended in the foreman home', () => {
  const text = vbsScript(SPEC);
  const [, literal, window, wait] = /\.Run "(.*)", (\d), (\w+)\s*$/m.exec(text);
  assert.deepEqual([window, wait], ['0', 'False']);
  assert.equal(
    literal.replaceAll('""', '"'),
    'cmd /c ""C:\\Program Files\\nodejs\\node.exe" "C:\\dev\\my repo\\src\\server\\index.js" >>"C:\\Users\\me\\.foreman\\server.out.log" 2>>"C:\\Users\\me\\.foreman\\server.err.log""',
  );
});

test('install writes one file into the folder, creates what is missing, and a second run changes nothing', () => {
  const dir = path.join(tmp('as'), 'Startup');
  const home = path.join(tmp('as-home'), 'state');
  const first = installAutostart({ dir, ...SPEC, home });
  assert.deepEqual([first.changed, first.file], [true, path.join(dir, 'foreman.vbs')]);
  assert.equal(decode(first.file), vbsScript({ ...SPEC, home }));
  assert.equal(fs.existsSync(home), true);
  assert.equal(autostartInstalled(dir), true);
  assert.equal(installAutostart({ dir, ...SPEC, home }).changed, false);
  assert.equal(installAutostart({ dir, ...SPEC, home, script: 'C:\\elsewhere\\index.js' }).changed, true);
  assert.match(decode(first.file), /elsewhere/);
});

test('uninstall removes only foreman\'s file, and says so when there was nothing to remove', () => {
  const dir = tmp('as-un');
  fs.writeFileSync(path.join(dir, 'other.lnk'), 'keep');
  installAutostart({ dir, ...SPEC, home: tmp('as-un-home') });
  assert.equal(uninstallAutostart({ dir }).removed, true);
  assert.deepEqual(fs.readdirSync(dir), ['other.lnk']);
  assert.equal(autostartInstalled(dir), false);
  assert.equal(uninstallAutostart({ dir }).removed, false);
  assert.equal(uninstallAutostart({ dir: path.join(dir, 'nope') }).removed, false);
});
