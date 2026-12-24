import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rotateLogs } from '../src/server/logs.js';

test("a server log past the limit is kept as .1 and emptied, with the writer's file still in place", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'foreman-logs-'));
  fs.writeFileSync(path.join(home, 'server.out.log'), 'x'.repeat(50));
  fs.writeFileSync(path.join(home, 'server.err.log'), 'small');
  const writer = fs.openSync(path.join(home, 'server.out.log'), 'a');
  assert.deepEqual(rotateLogs(home, 20), ['server.out.log']);
  assert.equal(fs.readFileSync(path.join(home, 'server.out.log.1'), 'utf8'), 'x'.repeat(50));
  fs.writeSync(writer, 'next');
  fs.closeSync(writer);
  assert.equal(fs.readFileSync(path.join(home, 'server.out.log'), 'utf8'), 'next');
  assert.equal(fs.readFileSync(path.join(home, 'server.err.log'), 'utf8'), 'small');
  assert.deepEqual(rotateLogs(path.join(home, 'missing'), 20), []);
});
