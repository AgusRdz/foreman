// A QR code, for the address a phone opens to pair: text as bytes, error correction level M, versions 1 to 10.

const ECC_LENGTH = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ALIGNMENT = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const MASKS = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

const sizeOf = (version) => version * 4 + 17;

// How many codewords fit once the fixed patterns are taken out.
function capacityOf(version) {
  const n = ALIGNMENT[version - 1].length;
  let modules = (16 * version + 128) * version + 64;
  if (n) modules -= (25 * n - 10) * n - 55;
  if (version >= 7) modules -= 36;
  return Math.floor(modules / 8);
}
const dataLengthOf = (version) => capacityOf(version) - ECC_LENGTH[version - 1] * BLOCKS[version - 1];

function multiply(a, b) {
  let product = 0;
  for (let i = 7; i >= 0; i--) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d);
    product ^= ((b >>> i) & 1) * a;
  }
  return product;
}

function eccOf(data, length) {
  const divisor = [...Array(length - 1).fill(0), 1];
  let root = 1;
  for (let i = 0; i < length; i++) {
    for (let j = 0; j < length; j++) divisor[j] = multiply(divisor[j], root) ^ (divisor[j + 1] ?? 0);
    root = multiply(root, 2);
  }
  const rest = Array(length).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest.shift();
    rest.push(0);
    divisor.forEach((d, i) => { rest[i] ^= multiply(d, factor); });
  }
  return rest;
}

// The text with its length, padding and error correction, its blocks interleaved.
function codewordsOf(bytes, version) {
  const bits = [];
  const put = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  const room = dataLengthOf(version);
  put(4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const byte of bytes) put(byte, 8);
  put(0, Math.min(4, room * 8 - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
  for (let pad = 0xec; data.length < room; pad ^= 0xec ^ 0x11) data.push(pad);

  const count = BLOCKS[version - 1];
  const short = Math.floor(room / count);
  const shorts = count - (room % count);
  const blocks = [];
  for (let i = 0, at = 0; i < count; i++) {
    const length = short + (i < shorts ? 0 : 1);
    const part = data.slice(at, at + length);
    blocks.push({ part, ecc: eccOf(part, ECC_LENGTH[version - 1]) });
    at += length;
  }
  const out = [];
  for (let i = 0; i <= short; i++) for (const { part } of blocks) if (i < part.length) out.push(part[i]);
  for (let i = 0; i < ECC_LENGTH[version - 1]; i++) for (const { ecc } of blocks) out.push(ecc[i]);
  return out;
}

function remainder(value, generator, length) {
  let rest = value;
  for (let i = 0; i < length; i++) rest = (rest << 1) ^ ((rest >>> (length - 1)) * generator);
  return (value << length) | rest;
}

function draw(version, codewords, mask) {
  const size = sizeOf(version);
  const dark = Array.from({ length: size }, () => Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => Array(size).fill(false));
  const set = (x, y, on) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    dark[y][x] = Boolean(on);
    fixed[y][x] = true;
  };
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  const square = (cx, cy, radius, light) => {
    for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) set(cx + dx, cy + dy, !light.includes(Math.max(Math.abs(dx), Math.abs(dy))));
  };
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) square(x, y, 4, [2, 4]);
  const at = ALIGNMENT[version - 1];
  for (const x of at) for (const y of at) if (!((x === 6 && (y === 6 || y === size - 7)) || (x === size - 7 && y === 6))) square(x, y, 2, [1]);

  // Level M is 0 in these bits.
  const format = remainder(mask, 0x537, 10) ^ 0x5412;
  const bit = (value, i) => (value >>> i) & 1;
  for (let i = 0; i < 15; i++) {
    set(8, i < 6 ? i : i < 8 ? i + 1 : size - 15 + i, bit(format, i));
    set(i < 8 ? size - 1 - i : i === 8 ? 7 : 14 - i, 8, bit(format, i));
  }
  set(8, size - 8, true);
  if (version >= 7) {
    const info = remainder(version, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      set(size - 11 + (i % 3), Math.floor(i / 3), bit(info, i));
      set(Math.floor(i / 3), size - 11 + (i % 3), bit(info, i));
    }
  }

  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      for (const x of [right, right - 1]) {
        const y = ((right + 1) & 2) === 0 ? size - 1 - step : step;
        if (fixed[y][x]) continue;
        dark[y][x] = Boolean(bit(codewords[i >>> 3] ?? 0, 7 - (i & 7))) !== MASKS[mask](x, y);
        i += 1;
      }
    }
  }
  return dark;
}

// How hard a mask makes the code to read: long runs, squares, what looks like a corner, and too much of one color.
function penaltyOf(dark) {
  const size = dark.length;
  const lines = [...dark, ...dark.map((_, x) => dark.map((row) => row[x]))].map((line) => line.map(Number).join(''));
  let penalty = 0;
  for (const line of lines) {
    for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) penalty += run.length - 2;
    penalty += 40 * [...line.matchAll(/(?=10111010000|00001011101)/g)].length;
  }
  for (let y = 1; y < size; y++) for (let x = 1; x < size; x++) if (dark[y][x] === dark[y - 1][x] && dark[y][x] === dark[y][x - 1] && dark[y][x] === dark[y - 1][x - 1]) penalty += 3;
  const share = dark.flat().filter(Boolean).length / (size * size);
  return penalty + 10 * Math.floor(Math.abs(share - 0.5) * 20);
}

// The rows of the code, each a list of whether its squares are dark.
export function qrCode(text) {
  const bytes = new TextEncoder().encode(text);
  const version = BLOCKS.findIndex((_, i) => bytes.length + (i + 1 < 10 ? 2 : 3) <= dataLengthOf(i + 1)) + 1;
  if (!version) throw new Error('too long for a QR code');
  const codewords = codewordsOf(bytes, version);
  return MASKS.map((_, mask) => draw(version, codewords, mask)).reduce((best, next) => (penaltyOf(next) < penaltyOf(best) ? next : best));
}

const SVG = 'http://www.w3.org/2000/svg';
const QUIET = 4;

export function qrImage(text, label) {
  const rows = qrCode(text);
  const size = rows.length + QUIET * 2;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.setAttribute('class', 'qr');
  const squares = document.createElementNS(SVG, 'path');
  squares.setAttribute('d', rows.flatMap((row, y) => row.map((on, x) => (on ? `M${x + QUIET} ${y + QUIET}h1v1h-1z` : ''))).join(''));
  svg.append(squares);
  return svg;
}
