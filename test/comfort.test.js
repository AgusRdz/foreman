import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEUTRAL, fromProfile, fromReadingTest, parseDiopters } from '../public/comfort.js';

const size = (input) => fromProfile(input).values.fontSize;

test('a prescription is read as written on it, and anything else is refused', () => {
  assert.equal(parseDiopters('-2.00'), -2);
  assert.equal(parseDiopters('+1,25'), 1.25);
  assert.equal(parseDiopters(' 0.75 '), 0.75);
  assert.equal(parseDiopters(''), null);
  for (const bad of ['abc', '-2.000', '25', '1e2', '--1']) assert.ok(Number.isNaN(parseDiopters(bad)), bad);
});

test('with nothing given, the usual settings', () => {
  const { values, reasons } = fromProfile({});
  assert.deepEqual(values, NEUTRAL);
  assert.match(reasons[0], /Nothing to change/);
});

test('myopia follows harmonia-vision\'s steps (18px from -1.50, 20px from -3.00, 22px from -5.00) and never shrinks as it grows', () => {
  assert.equal(size({ sphere: -2, cylinder: -0.25, conditions: { myopia: true, astigmatism: true } }), 19);
  assert.equal(size({ sphere: -1.5 }), 18);
  assert.equal(size({ sphere: -1 }), 16);
  assert.equal(size({ sphere: -0.5 }), 15);
  assert.equal(size({ conditions: { myopia: true } }), 16);
  assert.equal(size({ sphere: -3.5 }), 21);
  assert.equal(size({ sphere: -6 }), 22);
  let last = 0;
  for (let s = 0; s <= 8; s += 0.25) {
    const now = size({ sphere: -s });
    assert.ok(now >= last, `${-s}: ${now} < ${last}`);
    last = now;
  }
});

test('eye strain and ghosting each add a size', () => {
  assert.equal(size({ sphere: -1, conditions: { eyeStrain: true, blurGhosting: true } }), 18);
});

test('astigmatism and crowding give the lines and letters room, in steps a terminal draws', () => {
  const { values } = fromProfile({ cylinder: -1, conditions: { astigmatism: true } });
  assert.equal(values.letterSpacing, 1);
  assert.ok(values.lineHeight > 1 && values.lineHeight <= 1.5);
  assert.equal(Math.round(values.lineHeight * 20), values.lineHeight * 20);
  assert.equal(fromProfile({ conditions: { crowding: true } }).values.letterSpacing, 1);
  assert.equal(fromProfile({ conditions: { eyeStrain: true } }).values.lineHeight, 1.3);
});

test('a heavier weight only for strong myopia with ghosting, and never with light sensitivity', () => {
  assert.equal(fromProfile({ sphere: -4, conditions: { blurGhosting: true } }).values.fontWeight, 500);
  assert.equal(fromProfile({ sphere: -4, conditions: { blurGhosting: true, photophobia: true } }).values.fontWeight, 400);
});

test('everything stays within what the terminal settings take, whatever the input', () => {
  const all = { myopia: true, astigmatism: true, photophobia: true, eyeStrain: true, blurGhosting: true, crowding: true };
  const { values } = fromProfile({ sphere: -20, cylinder: -20, conditions: all });
  assert.ok(values.fontSize <= 32 && values.lineHeight <= 2 && values.letterSpacing <= 4);
  assert.equal(fromProfile({ sphere: 3 }).values.fontSize, 20);
});

test('the reading test gives one size above the smallest line read without effort', () => {
  assert.equal(fromReadingTest(14).values.fontSize, 15);
  assert.equal(fromReadingTest(32).values.fontSize, 32);
  assert.match(fromReadingTest(18).reasons[0], /19px.*18px/);
});
