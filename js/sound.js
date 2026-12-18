// Petits bruitages synthétisés (pas de fichiers audio à télécharger).
let ctx = null;
export let soundOn = true;
export const setSound = v => { soundOn = v; };

function tok(t0, freq, dur, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(freq, t0);
  o.frequency.exponentialRampToValueAtTime(freq * 0.55, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

export function play(kind) {
  if (!soundOn) return;
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    const t = ctx.currentTime;
    if (kind === 'capture') { tok(t, 520, 0.07, 0.35); tok(t + 0.05, 380, 0.09, 0.3); }
    else if (kind === 'check') { tok(t, 700, 0.08, 0.3); tok(t + 0.07, 900, 0.1, 0.22); }
    else if (kind === 'good') { tok(t, 660, 0.09, 0.22); tok(t + 0.08, 990, 0.14, 0.2); }
    else if (kind === 'bad') { tok(t, 300, 0.12, 0.25); tok(t + 0.09, 220, 0.16, 0.22); }
    else tok(t, 440, 0.08, 0.35);
  } catch { /* audio indisponible */ }
}
