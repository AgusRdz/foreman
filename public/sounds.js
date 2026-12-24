// Each sound is a few soft notes made in the page, so there are no audio files: [frequency in Hz, start, length in seconds].
const SOUNDS = {
  nudge: [[523, 0, 0.35], [659, 0.14, 0.5]],
  knock: [[392, 0, 0.16], [392, 0.17, 0.22]],
  lantern: [[440, 0, 0.5], [554, 0.16, 0.5], [659, 0.32, 0.8]],
  question: [[494, 0, 0.25], [659, 0.18, 0.5]],
  'soft-bell': [[784, 0, 1.2]],
  settle: [[659, 0, 0.35], [523, 0.14, 0.6]],
  'warm-chord': [[440, 0, 0.9], [554, 0.04, 0.9], [659, 0.08, 0.9]],
  'low-pair': [[294, 0, 0.3], [392, 0.16, 0.5]],
};
export const SOUND_OPTIONS = [
  ['nudge', 'Nudge'], ['knock', 'Knock'], ['lantern', 'Lantern'], ['question', 'Question'], ['soft-bell', 'Soft bell'], ['settle', 'Settle'], ['warm-chord', 'Warm chord'], ['low-pair', 'Low pair'],
];
const VOLUME = 0.16;
const ATTACK = 0.015;
// A file is played below full volume, nearer the built-in sounds, which are quiet.
const OWN_VOLUME = 0.6;
export const OWN_PREFIX = 'own:';
// What plays for each event when the sound chosen for it is one of one's own that cannot be played.
export const DEFAULT_SOUNDS = { waitingSound: 'nudge', doneSound: 'settle' };

let audio = null;

// A sound of one's own plays from its file; one that is gone, or that this browser cannot play, gives way to fallback.
async function playOwn(name, fallback) {
  const player = new Audio(`/sounds/${encodeURIComponent(name)}`);
  player.volume = OWN_VOLUME;
  try {
    await player.play();
  } catch {
    if (fallback) await playSound(fallback);
  }
}

// fallback is the built-in sound to play when id is one of one's own that cannot be played.
export async function playSound(id, fallback) {
  // Until the page has been clicked or typed in, the browser holds sound back and would play it late.
  if (!navigator.userActivation.hasBeenActive) return;
  if (id.startsWith(OWN_PREFIX)) return playOwn(id.slice(OWN_PREFIX.length), fallback);
  audio ??= new AudioContext();
  await audio.resume();
  const soften = new BiquadFilterNode(audio, { type: 'lowpass', frequency: 1800 });
  soften.connect(audio.destination);
  for (const [frequency, at, length] of SOUNDS[id] ?? SOUNDS[fallback] ?? []) {
    const start = audio.currentTime + at;
    const note = new OscillatorNode(audio, { type: 'triangle', frequency });
    const gain = new GainNode(audio, { gain: 0 });
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(VOLUME, start + ATTACK);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    note.connect(gain).connect(soften);
    note.start(start);
    note.stop(start + length);
  }
}
