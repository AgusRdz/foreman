import { api } from './api.js';
import { el } from './dom.js';
import { panel } from './form.js';
import { ageLabel } from './keys.js';
import { qrImage } from './qr.js';

const KINDS = { phone: 'Phone', tablet: 'Tablet' };

// Kept across redraws of the form, like Health: none of this waits for Save.
export function createPhoneSection() {
  const body = el('div', {}, el('p', { class: 'muted' }, 'Checking\u2026'));
  const node = panel('Phone access', 'Read your sessions, write to them and answer what they ask from your phone, over your own private network with Tailscale. Nothing is open to the internet.', body);
  let state = null;
  let pairing = null;
  let failed = null;
  let busy = false;
  let expiry = null;

  function show(next) {
    state = next;
    // Paired since: the code did its work.
    if (pairing && (!state.on || state.devices.some((d) => d.kind === pairing.kind && d.pairedAt >= pairing.at))) pairing = null;
    draw();
  }

  async function act(fn) {
    if (busy) return;
    busy = true;
    failed = null;
    draw();
    try {
      await fn();
    } catch (err) {
      failed = err.message;
    } finally {
      busy = false;
      draw();
    }
  }
  const change = (fields) => act(async () => show(await api('POST', '/api/phone-access', fields)));
  const remove = (id) => act(async () => show(await api('POST', '/api/phone-access/remove', { id })));
  const pair = (kind) => act(async () => {
    pairing = { at: new Date().toISOString(), ...await api('POST', '/api/phone-access/pair', { kind }) };
    clearTimeout(expiry);
    expiry = setTimeout(draw, Date.parse(pairing.until) - Date.now() + 100);
  });

  const button = (label, onclick, kind = '') => el('button', { type: 'button', class: `btn sm ${kind}`, disabled: busy, onclick }, label);

  const problem = () => state.problem && el('p', { class: 'status-error', role: 'alert' }, state.problem.message, ' ',
    state.problem.url && el('a', { href: state.problem.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open the page for it'));

  const facts = () => el('ul', { class: 'phone-facts' },
    el('li', {}, 'This computer has to be awake and online.'),
    el('li', {}, 'A phone runs one VPN at a time: turning another one on there disconnects foreman.'),
    el('li', {}, 'Tailscale encrypts the connection to foreman on any Wi-Fi, but by default not the rest of what the phone does.'),
    el('li', {}, state.on ? 'The name of this computer in Tailscale is in the public certificate logs.'
      : el('strong', {}, 'Turning it on asks for a certificate, which puts the name of this computer in Tailscale in public logs for good. Rename it in Tailscale first if the name says too much.')));

  function pairingBox() {
    if (Date.parse(pairing.until) <= Date.now()) {
      return el('div', { class: 'phone-pair' }, el('p', {}, 'The code is too old now.'), button('New code', () => pair(pairing.kind), 'primary'));
    }
    return el('div', { class: 'phone-pair' },
      qrImage(pairing.url, 'QR code with the address to pair'),
      el('ol', {},
        el('li', {}, `On the ${pairing.kind}, install Tailscale and sign in to the same network.`),
        el('li', {}, 'Point its camera at this code and open the link.'),
        el('li', {}, 'Press Pair. If it asks for the code, it is ', el('code', { class: 'phone-code' }, pairing.code), '.'),
        el('li', { class: 'muted' }, 'It works once, for five minutes. The first time, the page can take a while to open.'),
        el('li', { class: 'muted' }, 'On an iPhone or iPad, Safari and an app on the Home Screen count as two devices: add the page to the Home Screen before you pair, and type the code in there.')),
      button('Cancel', () => { pairing = null; draw(); }));
  }

  function deviceLine(kind) {
    const device = state.devices.find((d) => d.kind === kind);
    return el('div', { class: 'phone-device' },
      el('div', {}, el('strong', {}, KINDS[kind]), ' ',
        el('span', { class: 'muted' }, device ? `${device.name}, paired ${ageLabel(device.pairedAt)} ago, last seen ${ageLabel(device.lastSeenAt)} ago` : 'none paired')),
      device ? [button('Replace', () => pair(kind)), button('Remove', () => remove(device.id), 'danger')] : button(`Pair a ${kind}`, () => pair(kind), 'primary'));
  }

  function draw() {
    const error = failed && el('p', { class: 'status-error', role: 'alert' }, failed);
    if (!state) return body.replaceChildren(error || el('p', { class: 'muted' }, 'Checking\u2026'));
    const hasTablet = state.devices.some((d) => d.kind === 'tablet');
    return body.replaceChildren(...(state.on ? [
      el('p', {}, 'On, at ', el('code', {}, `https://${state.address}`)),
      problem(), error,
      deviceLine('phone'),
      state.tablet && deviceLine('tablet'),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: state.tablet, disabled: busy || hasTablet, onchange: (ev) => change({ tablet: ev.target.checked }) }), hasTablet ? 'A tablet too (remove it to turn this off)' : 'A tablet too'),
      pairing && pairingBox(),
      el('p', { class: 'muted' }, 'A paired device can do in your sessions whatever you can: remove one you lose.'),
      facts(),
      button(busy ? 'Working\u2026' : 'Turn off', () => change({ on: false })),
    ] : [
      facts(), problem(), error,
      button(busy ? 'Asking Tailscale\u2026' : 'Turn on', () => change({ on: true }), 'primary'),
    ]).filter(Boolean));
  }

  async function refresh() {
    try {
      show(await api('GET', '/api/phone-access'));
    } catch (err) {
      failed = err.message;
      draw();
    }
  }

  return { node, refresh };
}
