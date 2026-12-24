// Comfortable terminal text, from a reading test or from how someone's eyes are. The visual profile follows the
// recommendation engine of harmonia-vision (github.com/AgusRdz/harmonia-vision, MIT), calibrated on real use rather than
// theoretical minimums: with myopia, never a size that makes you lean into the screen. It is adapted to a terminal here:
// line height and letter spacing in the steps a terminal can draw, and no cursor width, since Claude Code draws its own.

export const LIMITS = {
  fontSize: [8, 32], lineHeight: [1, 2], letterSpacing: [0, 4], fontWeight: [300, 700],
};
export const NEUTRAL = { fontSize: 14, lineHeight: 1, letterSpacing: 0, fontWeight: 400 };
export const TEST_SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 22, 24];
export const CONDITIONS = [
  ['myopia', 'Myopia', 'nearsighted'],
  ['astigmatism', 'Astigmatism', 'blurred or stretched letters'],
  ['eyeStrain', 'Eye strain', 'tired eyes after a while'],
  ['blurGhosting', 'Blur or ghosting', 'letters look doubled'],
  ['crowding', 'Crowding', 'dense text runs together'],
  ['photophobia', 'Light sensitivity', 'bright text glares'],
];

const clamp = (value, [min, max]) => Math.min(max, Math.max(min, value));
const round = (value, step) => Math.round(value / step) * step;
const tidy = (value) => Number(value.toFixed(2));

// What harmonia-vision found comfortable for myopia, by the sphere's size: 18px at -2.00, its reference.
function myopiaSize(sphere) {
  if (sphere >= 5) return 22;
  if (sphere >= 3) return Math.round(20 + ((sphere - 3) / 2) * 2);
  if (sphere >= 1.5) return Math.round(18 + ((sphere - 1.5) / 1.5) * 2);
  if (sphere >= 1) return Math.round(16 + ((sphere - 1) / 0.5) * 2);
  if (sphere >= 0.5) return Math.round(15 + (sphere - 0.5) / 0.5);
  return sphere > 0 ? 15 : 14;
}

// A diopter value as written on a prescription: -2.00, +1,25 or 0.75; empty is none, anything else is not a number.
export function parseDiopters(raw) {
  const value = String(raw ?? '').trim().replace(',', '.');
  if (!value) return null;
  if (!/^[+-]?\d{1,2}(\.\d{1,2})?$/.test(value)) return NaN;
  const n = Number(value);
  return Math.abs(n) <= 20 ? n : NaN;
}

// From the visual profile and, when given, the prescription. Returns the values and why each one changed.
export function fromProfile({ sphere = null, cylinder = null, conditions = {} }) {
  const reasons = [];
  const sph = Math.abs(sphere ?? 0);
  const cyl = Math.abs(cylinder ?? 0);
  const myopia = conditions.myopia || sph > 0;
  const astigmatism = conditions.astigmatism || cyl > 0;

  let fontSize = NEUTRAL.fontSize;
  if (myopia) {
    fontSize = conditions.myopia && !sph ? 16 : myopiaSize(sph);
    if (fontSize > NEUTRAL.fontSize) {
      reasons.push(sph ? `${fontSize}px for a sphere of ${sphere > 0 ? '+' : ''}${sphere.toFixed(2)}: read with relaxed focus, without leaning in.` : `${fontSize}px for myopia: less strain to focus.`);
    }
  }
  const boost = (conditions.eyeStrain ? 1 : 0) + (conditions.blurGhosting ? 1 : 0);
  if (boost) {
    fontSize += boost;
    reasons.push(`${fontSize}px: larger text takes less effort to focus and blurs less.`);
  }
  fontSize = clamp(fontSize, LIMITS.fontSize);

  // harmonia-vision's ratios (1.5 to 2.0) suit an editor; a terminal draws boxes and borders line against line, so it
  // gets half the extra space, which keeps them joined while giving the lines room.
  let lineHeight = NEUTRAL.lineHeight;
  if (astigmatism || conditions.crowding || conditions.eyeStrain) {
    let ratio = 1.5;
    if (astigmatism || conditions.crowding) ratio += Math.min(cyl * 0.15, 0.25) + (conditions.astigmatism ? 0.1 : 0) + (conditions.crowding ? 0.1 : 0);
    if (conditions.eyeStrain) ratio = Math.max(ratio, 1.6);
    ratio = Math.min(2, Math.max(1.4, ratio));
    lineHeight = clamp(tidy(round(1 + (ratio - 1) / 2, 0.05)), LIMITS.lineHeight);
    reasons.push(astigmatism || conditions.crowding
      ? `Line height ${lineHeight}: more room between lines makes each one easier to follow.`
      : `Line height ${lineHeight}: text that breathes tires the eyes less.`);
  }

  // A terminal spaces letters in whole pixels, so any spacing harmonia-vision asks for is at least one.
  let spacing = 0;
  if (astigmatism) spacing = Math.min(cyl * 0.3, 0.6) + (conditions.astigmatism ? 0.2 : 0);
  if (conditions.crowding) spacing = Math.max(spacing, 0.5);
  const letterSpacing = spacing > 0 ? clamp(Math.max(1, Math.round(spacing)), LIMITS.letterSpacing) : 0;
  if (letterSpacing) {
    reasons.push(astigmatism ? `${letterSpacing}px between letters: they blur into each other less.` : `${letterSpacing}px between letters: dense text runs together less.`);
  }

  let fontWeight = 400;
  if (conditions.blurGhosting && sph >= 3 && !conditions.photophobia) {
    fontWeight = 500;
    reasons.push('Weight 500: heavier strokes give sharper edges with strong myopia and ghosting.');
  }
  if (conditions.photophobia) reasons.push('Weight 400: lighter strokes look less bright.');

  if (!reasons.length) reasons.push('Nothing to change: the usual settings fit. Try the reading test, or adjust by hand.');
  return { values: { fontSize, lineHeight, letterSpacing, fontWeight }, reasons };
}

// From the smallest line someone reads without effort: one size up, as the margin for a long session.
export function fromReadingTest(smallest) {
  const fontSize = clamp(smallest + 1, LIMITS.fontSize);
  return {
    values: { ...NEUTRAL, fontSize },
    reasons: [`${fontSize}px: one size above the smallest you read without effort (${smallest}px), so it stays easy late in the day.`],
  };
}
