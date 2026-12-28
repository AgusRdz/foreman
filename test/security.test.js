import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRequest } from '../src/server/security.js';

const base = { method: 'GET', port: 7430, headers: { host: '127.0.0.1:7430' } };
const check = (over) => checkRequest({ ...base, ...over, headers: { ...base.headers, ...over?.headers } });

test('loopback hosts on the right port pass', () => {
  assert.equal(check().ok, true);
  assert.equal(check({ headers: { host: 'localhost:7430' } }).ok, true);
});

test('a Host that is not this server is refused (DNS rebinding)', () => {
  for (const host of ['evil.example:7430', '127.0.0.1:9999', '127.0.0.1', undefined, 'localhost.evil.com:7430']) {
    const r = check({ headers: { host } });
    assert.equal(r.ok, false, String(host));
    assert.equal(r.status, 403);
  }
});

test('a cross-origin Origin is refused, a same-origin one passes, no Origin passes', () => {
  assert.equal(check({ headers: { origin: 'https://evil.example' } }).ok, false);
  assert.equal(check({ headers: { origin: 'http://127.0.0.1:7431' } }).ok, false);
  assert.equal(check({ headers: { origin: 'http://localhost:7430' } }).ok, true);
  assert.equal(check({ headers: { origin: 'http://127.0.0.1:7430' } }).ok, true);
});

test('POST needs application/json, with or without a charset', () => {
  assert.equal(check({ method: 'POST', headers: { 'content-type': 'text/plain' } }).status, 415);
  assert.equal(check({ method: 'POST' }).status, 415);
  assert.equal(check({ method: 'POST', headers: { 'content-type': 'application/json' } }).ok, true);
  assert.equal(check({ method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' } }).ok, true);
  assert.equal(check({ method: 'PUT', headers: { 'content-type': 'application/x-www-form-urlencoded' } }).status, 415);
});

test('an image body type is accepted only where the route asks for it', () => {
  const headers = { 'content-type': 'image/png' };
  assert.equal(check({ method: 'POST', headers, bodyType: 'image' }).ok, true);
  assert.equal(check({ method: 'POST', headers: { 'content-type': 'text/html' }, bodyType: 'image' }).status, 415);
  assert.equal(check({ method: 'POST', headers }).status, 415);
});

test('a file body is application/octet-stream, and accepted only where the route asks for it', () => {
  const headers = { 'content-type': 'application/octet-stream' };
  assert.equal(check({ method: 'POST', headers, bodyType: 'file' }).ok, true);
  assert.equal(check({ method: 'POST', headers: { 'content-type': 'text/plain' }, bodyType: 'file' }).status, 415);
  assert.equal(check({ method: 'POST', bodyType: 'file' }).status, 415);
  assert.equal(check({ method: 'POST', headers }).status, 415);
});

test('a WebSocket upgrade must carry an allowed Origin', () => {
  assert.equal(check({ upgrade: true }).ok, false);
  assert.equal(check({ upgrade: true, headers: { origin: 'https://evil.example' } }).ok, false);
  assert.equal(check({ upgrade: true, headers: { origin: 'http://127.0.0.1:7430' } }).ok, true);
});
