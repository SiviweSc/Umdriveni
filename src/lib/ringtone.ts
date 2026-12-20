'use client';
/**
 * Umdriveni ringtones, made with the Web Audio API (no sound files to download).
 *  - 'trip'  a phone-style ring: a fast warbling double ring, then a pause, again and again, like an incoming call
 *  - 'sos'   an urgent alarm: rising and falling siren
 *  - 'ping'  one short chime (chat messages)
 * Phones only allow sound after the person has touched the page once, so unlockAudio() runs on the first tap.
 */
type Kind = 'trip' | 'sos';

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) {
      const C = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new C();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  } catch { return null; }
}

/** Call once at start-up: the first touch/click/key anywhere unlocks sound for later rings. */
export function unlockAudio() {
  if (typeof window === 'undefined') return;
  const go = () => {
    const a = audio();
    if (a) { const o = a.createOscillator(), g = a.createGain(); g.gain.value = 0; o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + 0.01); }
    ['pointerdown', 'keydown', 'touchstart'].forEach((e) => window.removeEventListener(e, go));
  };
  ['pointerdown', 'keydown', 'touchstart'].forEach((e) => window.addEventListener(e, go, { passive: true }));
}

/** One ring cycle starting at time t; returns its length in seconds. */
function cycle(a: AudioContext, out: AudioNode, kind: Kind, t: number): number {
  if (kind === 'sos') {
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(650, t);
    o.frequency.linearRampToValueAtTime(1250, t + 0.55);
    o.frequency.linearRampToValueAtTime(650, t + 1.1);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + 0.03);
    g.gain.setValueAtTime(0.22, t + 1.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 1.2);
    return 1.25;
  }
  // classic telephone: two bursts of a warbling dual tone (~20 Hz trill), 0.4 s each, then a 2 s pause
  for (const start of [0, 0.6]) {
    const s = t + start, e = s + 0.4;
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.3, s + 0.02);
    g.gain.setValueAtTime(0.3, e - 0.03); g.gain.exponentialRampToValueAtTime(0.0001, e);
    // the trill: a square-wave LFO switching the volume on and off 20 times a second
    const trill = a.createGain(); trill.gain.value = 0.5;
    const lfo = a.createOscillator(), lfoAmp = a.createGain();
    lfo.type = 'square'; lfo.frequency.value = 20; lfoAmp.gain.value = 0.5;
    lfo.connect(lfoAmp); lfoAmp.connect(trill.gain);
    for (const f of [1046.5, 1318.5]) { // C6 + E6: bright and easy to hear over traffic
      const o = a.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      o.connect(trill); o.start(s); o.stop(e + 0.02);
    }
    trill.connect(g); g.connect(out);
    lfo.start(s); lfo.stop(e + 0.02);
  }
  return 3.0;
}

let stopCurrent: (() => void) | null = null;

/**
 * Start ringing. Keeps ringing (with vibration) until stop() is called or maxSeconds passes.
 * Only one ring plays at a time: starting a new one stops the old one.
 */
export function startRing(kind: Kind = 'trip', maxSeconds = 180): () => void {
  stopCurrent?.();
  const a = audio();
  let stopped = false, timer: ReturnType<typeof setTimeout> | undefined;
  const master = a ? a.createGain() : null;
  if (a && master) { master.gain.value = 1; master.connect(a.destination); }
  const until = Date.now() + maxSeconds * 1000;
  const vib = kind === 'sos' ? [600, 200, 600, 200, 600] : [400, 200, 400, 1000];
  const loop = () => {
    if (stopped || Date.now() > until) return stop();
    let len = 3;
    if (a && master) { if (a.state === 'suspended') a.resume().catch(() => {}); len = cycle(a, master, kind, a.currentTime + 0.05); }
    try { navigator.vibrate?.(vib); } catch { /* no vibration */ }
    timer = setTimeout(loop, len * 1000);
  };
  const stop = () => {
    if (stopped) return; stopped = true;
    if (timer) clearTimeout(timer);
    try { master?.gain.setValueAtTime(0, a!.currentTime); master?.disconnect(); } catch { /* already gone */ }
    try { navigator.vibrate?.(0); } catch { /* no vibration */ }
    if (stopCurrent === stop) stopCurrent = null;
  };
  stopCurrent = stop;
  loop();
  return stop;
}

/** Ring a set number of times, then stop on its own (for things that don't need an answer). */
export function ringTimes(kind: Kind = 'trip', times = 2) { return startRing(kind, kind === 'sos' ? times * 1.25 : times * 3 - 1); }

export function stopRing() { stopCurrent?.(); }
