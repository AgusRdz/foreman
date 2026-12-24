import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromProfile, fromReadingTest, parseDiopters, sizeFor, xHeightArcmin } from '../public/comfort.js';

// A 13" laptop at its default scaling (about 128 pixels per inch) and a 27" 1440p monitor (about 109).
const LAPTOP = { pxMm: 0.1975, distanceCm: 50, xRatio: 0.53 };
const DESK = { pxMm: 0.233, distanceCm: 65, xRatio: 0.53 };
const size = (input) => fromProfile(input).values.fontSize;

test('a prescription is read as written on it, and anything else is refused', () => {
  assert.equal(parseDiopters('-2.00'), -2);
  assert.equal(parseDiopters('+1,25'), 1.25);
  assert.equal(parseDiopters(' 0.75 '), 0.75);
  assert.equal(parseDiopters(''), null);
  for (const bad of ['abc', '-2.000', '25', '1e2', '--1']) assert.ok(Number.isNaN(parseDiopters(bad)), bad);
});

test('the angle of the x-height follows size, pixel and distance, and sizeFor is its inverse', () => {
  assert.equal(xHeightArcmin({ ...LAPTOP, fontSize: 14 }).toFixed(1), '10.1');
  assert.equal(xHeightArcmin({ ...DESK, fontSize: 14 }).toFixed(1), '9.1');
  for (const arcmin of [9, 12, 15, 20]) {
    const px = sizeFor({ ...DESK, arcmin });
    assert.ok(xHeightArcmin({ ...DESK, fontSize: px }) >= arcmin && xHeightArcmin({ ...DESK, fontSize: px - 1 }) < arcmin, String(arcmin));
  }
});

test('healthy, corrected eyes get 12 minutes of arc: the size depends on the screen, not on the prescription', () => {
  assert.equal(size(LAPTOP), 17);
  assert.equal(size(DESK), 19);
  assert.equal(size({ ...DESK, distanceCm: 80 }), 23);
  assert.equal(size({ ...LAPTOP, sphere: -2, cylinder: -0.25 }), 17);
  assert.equal(size({ ...LAPTOP, sphere: +3 }), 17);
});

test('eyes that tire get 15 minutes of arc, and soft letters a little more and a heavier weight', () => {
  assert.equal(size({ ...LAPTOP, conditions: { eyeStrain: true } }), 21);
  const soft = fromProfile({ ...LAPTOP, conditions: { blurGhosting: true } });
  assert.equal(soft.values.fontSize, 19);
  assert.equal(soft.values.fontWeight, 500);
  assert.equal(fromProfile({ ...LAPTOP, conditions: { blurGhosting: true, photophobia: true } }).values.fontWeight, 400);
});

test('without glasses, mild myopia still sees the screen, stronger myopia blurs it and is told to wear them', () => {
  const mild = fromProfile({ ...DESK, sphere: -1, glassesAtScreen: false });
  assert.equal(mild.values.fontSize, 19);
  assert.match(mild.reasons.join(' '), /still sees the screen sharply/);
  const strong = fromProfile({ ...DESK, sphere: -3, glassesAtScreen: false });
  assert.ok(strong.values.fontSize > 19);
  assert.match(strong.reasons.join(' '), /sharply only to 33 cm/);
  assert.match(strong.advice.join(' '), /Wearing your glasses/);
});

test('after 45, a close screen without glasses for near asks for more, a far one does not', () => {
  const close = fromProfile({ ...LAPTOP, nearFocusLost: true });
  assert.ok(close.values.fontSize > 17);
  assert.match(close.advice.join(' '), /computer or progressive/);
  assert.equal(size({ ...LAPTOP, distanceCm: 80, nearFocusLost: true }), size({ ...LAPTOP, distanceCm: 80 }));
  assert.ok(size({ ...LAPTOP, sphere: 2, glassesAtScreen: false, nearFocusLost: true }) > close.values.fontSize);
  assert.equal(size({ ...LAPTOP, sphere: -2, glassesAtScreen: false, nearFocusLost: true }), 17);
});

test('crowding and uncorrected astigmatism give lines and letters room, in steps a terminal draws', () => {
  assert.deepEqual(fromProfile({ ...DESK, conditions: { crowding: true } }).values, { fontSize: 19, lineHeight: 1.2, letterSpacing: 1, fontWeight: 400 });
  assert.equal(fromProfile({ ...DESK, cylinder: -1, glassesAtScreen: false }).values.lineHeight, 1.2);
  assert.equal(fromProfile({ ...DESK, cylinder: -1 }).values.lineHeight, 1);
});

test('a size past what the terminal takes is capped, with what to do instead', () => {
  const far = fromProfile({ pxMm: 0.18, distanceCm: 150, xRatio: 0.5, conditions: { eyeStrain: true }, sphere: -4, glassesAtScreen: false });
  assert.equal(far.values.fontSize, 32);
  assert.match(far.advice.join(' '), /sit closer/);
});

test('the reading test gives one size above the smallest line read without effort', () => {
  assert.equal(fromReadingTest(14).values.fontSize, 15);
  assert.equal(fromReadingTest(32).values.fontSize, 32);
  assert.match(fromReadingTest(18).reasons[0], /19px.*18px/);
});
