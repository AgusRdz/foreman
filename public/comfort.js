// Comfortable terminal text. What decides whether text reads easily is the angle it takes up in the eye: its x-height
// against the viewing distance and the size of a pixel. Reading is fluent from an x-height of about 0.2° (12 minutes of
// arc), and fastest from about 0.25° (15'), the critical print size; Legge & Bigelow 2011, Legge & Cheung 2004. So the
// recommendation aims for 12' at the screen as it really is, 15' for eyes that tire, and raises it for what blurs the
// text there: eyes not corrected for that distance, near focus that age has taken away. A prescription matters only
// for what the glasses at the screen leave uncorrected. This replaces the sphere-to-pixels table of harmonia-vision
// (github.com/AgusRdz/harmonia-vision), which this began from, with its line height and weight steps.

export const LIMITS = {
  fontSize: [8, 32], lineHeight: [1, 2], letterSpacing: [0, 4], fontWeight: [300, 700],
};
export const NEUTRAL = { fontSize: 14, lineHeight: 1, letterSpacing: 0, fontWeight: 400 };
export const TEST_SIZES = [11, 12, 13, 14, 15, 16, 18, 20, 22, 24];
export const DISTANCES = [[50, 'Laptop, about 50 cm'], [65, 'Desk monitor, about 65 cm'], [80, 'Far monitor, about 80 cm']];
export const CARD_MM = 85.6; // the width of a bank or ID card, ISO/IEC 7810 ID-1
export const FLUENT_ARCMIN = 12;
export const CRITICAL_ARCMIN = 15;
// Without a calibration: a pixel of about 110 per inch, between a laptop's (about 128) and a monitor's (about 92 to 109).
export const GUESSED_PX_MM = 0.23;
export const CONDITIONS = [
  ['eyeStrain', 'Eye strain', 'tired eyes after a while'],
  ['blurGhosting', 'Blur or ghosting', 'letters look soft or doubled'],
  ['crowding', 'Crowding', 'dense text runs together'],
  ['photophobia', 'Light sensitivity', 'bright text glares'],
];

const ARCMIN_PER_RADIAN = 3437.75;
const clamp = (value, [min, max]) => Math.min(max, Math.max(min, value));
const tidy = (value) => Number(value.toFixed(2));

// The angle, in minutes of arc, of the x-height of text of this size; xRatio is the font's x-height over its size.
export const xHeightArcmin = ({ fontSize, xRatio, pxMm, distanceCm }) => (fontSize * xRatio * pxMm * ARCMIN_PER_RADIAN) / (distanceCm * 10);
export const sizeFor = ({ arcmin, xRatio, pxMm, distanceCm }) => Math.ceil((arcmin * distanceCm * 10) / (ARCMIN_PER_RADIAN * xRatio * pxMm) - 1e-9);

// A diopter value as written on a prescription: -2.00, +1,25 or 0.75; empty is none, anything else is not a number.
export function parseDiopters(raw) {
  const value = String(raw ?? '').trim().replace(',', '.');
  if (!value) return null;
  if (!/^[+-]?\d{1,2}(\.\d{1,2})?$/.test(value)) return NaN;
  const n = Number(value);
  return Math.abs(n) <= 20 ? n : NaN;
}

const signed = (d) => `${d > 0 ? '+' : ''}${d.toFixed(2)}`;

// How far out of focus the screen is, in diopters, and why. The screen asks the eye to focus 1/distance diopters, plus
// the sphere the eye has uncorrected: a nearsighted eye is already focused near and needs less, or past its far point
// cannot focus at all; a farsighted one needs more. Comfortable sustained near focus is plenty young, and about 1.25 D
// from 45 unless the glasses at the screen are for near.
function defocusOf({ distanceCm, sphere, cylinder, glassesAtScreen, nearFocusLost }) {
  const own = glassesAtScreen ? 0 : sphere ?? 0;
  const need = 100 / distanceCm + own;
  const keeps = nearFocusLost ? 1.25 : 6;
  const notes = [];
  let defocus = need < 0 ? -need : Math.max(0, need - keeps);
  if (need < 0 && defocus >= 0.25) notes.push(`Without glasses, a sphere of ${signed(own)} sees sharply only to ${Math.round(100 / -own)} cm, closer than the screen.`);
  else if (own < 0) notes.push(`Without glasses, a sphere of ${signed(own)} still sees the screen sharply at ${distanceCm} cm.`);
  if (need > keeps) {
    notes.push(own > 0
      ? `Without glasses, a sphere of ${signed(own)} asks for more near focus at ${distanceCm} cm than the eye keeps after 45.`
      : `After 45, a screen at ${distanceCm} cm asks for more near focus than the eye keeps without glasses for near.`);
  } else if (nearFocusLost) notes.push(`At ${distanceCm} cm the screen is within the near focus the eye keeps after 45.`);
  if (!glassesAtScreen && cylinder !== null && Math.abs(cylinder) >= 0.5) {
    defocus += Math.abs(cylinder) / 2;
    notes.push(`A cylinder of ${signed(cylinder)} left uncorrected blurs every letter a little.`);
  }
  return { defocus: Math.min(defocus, 2), notes };
}

// From the screen as it is (distance and pixel size), the font's proportions and how the eyes are.
export function fromProfile({
  distanceCm = 65, pxMm = GUESSED_PX_MM, xRatio = 0.53, conditions = {}, sphere = null, cylinder = null, glassesAtScreen = true, nearFocusLost = false,
}) {
  const reasons = [];
  const advice = [];
  const { defocus, notes } = defocusOf({ distanceCm, sphere, cylinder, glassesAtScreen, nearFocusLost });
  // Blur raises the smallest size the eye resolves about in step with the defocus; this keeps the same margin above it.
  let arcmin = (conditions.eyeStrain ? CRITICAL_ARCMIN : FLUENT_ARCMIN) * (1 + defocus);
  if (conditions.blurGhosting) arcmin *= 1.1;
  arcmin = tidy(arcmin);

  const wanted = sizeFor({ arcmin, xRatio, pxMm, distanceCm });
  const fontSize = clamp(wanted, LIMITS.fontSize);
  reasons.push(`${fontSize}px gives an x-height of ${xHeightArcmin({ fontSize, xRatio, pxMm, distanceCm }).toFixed(1)}' at ${distanceCm} cm, aiming for ${arcmin}' (${conditions.eyeStrain ? `${CRITICAL_ARCMIN}', where reading is fastest, for eyes that tire` : `${FLUENT_ARCMIN}', where reading is fluent`}${defocus || conditions.blurGhosting ? ', raised for what blurs the text' : ''}).`);
  reasons.push(...notes);
  if (wanted > LIMITS.fontSize[1]) advice.push('Even 32px is not enough at this distance: sit closer, or zoom the page in.');
  if (defocus >= 0.5) advice.push(nearFocusLost && glassesAtScreen ? 'Glasses for the screen distance (computer or progressive lenses) would help more than a larger size.' : 'Wearing your glasses at the screen would help more than a larger size.');

  let lineHeight = NEUTRAL.lineHeight;
  const astigmatic = cylinder !== null && Math.abs(cylinder) >= 0.5;
  if (conditions.crowding || conditions.eyeStrain || (astigmatic && !glassesAtScreen)) {
    lineHeight = conditions.crowding || (astigmatic && !glassesAtScreen) ? 1.2 : 1.15;
    reasons.push(`Line height ${lineHeight}: more room between lines makes each easier to follow, and boxes and borders stay joined.`);
  }
  const letterSpacing = conditions.crowding ? 1 : 0;
  if (letterSpacing) reasons.push('1px between letters: dense text runs together less.');

  let fontWeight = 400;
  if (conditions.blurGhosting && !conditions.photophobia) {
    fontWeight = 500;
    reasons.push('Weight 500: heavier strokes keep their edges when letters look soft.');
  }
  if (conditions.photophobia) reasons.push('Weight 400: lighter strokes look less bright.');

  return { values: { fontSize, lineHeight, letterSpacing, fontWeight }, reasons, advice, arcmin };
}

// From the smallest line someone reads without effort, which already includes their eyes and screen: one size up, as
// the margin for a long session.
export function fromReadingTest(smallest) {
  const fontSize = clamp(smallest + 1, LIMITS.fontSize);
  return {
    values: { ...NEUTRAL, fontSize },
    reasons: [`${fontSize}px: one size above the smallest you read without effort (${smallest}px), so it stays easy late in the day.`],
    advice: [],
  };
}
