/* ============================================================
   1. REAL AUDIBLE SOUNDSCAPE + HERTZ SLEEP ENGINE (with Progress)
   ============================================================ */
export function createSoundEngine() {
  let ctx = null;
  let masterGain = null;
  let activeNodes = [];
  let activeIntervals = [];
  let tickInterval = null;

  const state = {
    playing: false,
    mode: 'room', // 'room' | 'sleep'
    track: 'breeze',
    durationSec: 15 * 60,
    elapsedSec: 0,
    volume: 0.35,
    listeners: new Set(),
  };

  function notify() {
    for (const fn of state.listeners) {
      try { fn(getSnapshot()); } catch {}
    }
  }

  function computeFadeFactor() {
    if (!state.playing || state.durationSec <= 0) return 1;
    const fadeWindowSec = state.durationSec >= 120 ? 60 : Math.max(5, Math.floor(state.durationSec * 0.25));
    const remainingSec = Math.max(0, state.durationSec - state.elapsedSec);
    if (remainingSec >= fadeWindowSec) return 1;
    return Math.pow(Math.max(0, remainingSec / fadeWindowSec), 1.4);
  }

  function getSnapshot() {
    const percent = state.durationSec > 0
      ? Math.min(100, (state.elapsedSec / state.durationSec) * 100)
      : ((state.elapsedSec % 60) / 60) * 100;
    const fadeFactor = computeFadeFactor();
    return {
      playing: state.playing,
      mode: state.mode,
      track: state.track,
      durationSec: state.durationSec,
      elapsedSec: state.elapsedSec,
      volume: state.volume,
      percent,
      fadeFactor,
      fading: state.playing && state.durationSec > 0 && fadeFactor < 1,
    };
  }

  function ensureContext() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!ctx) ctx = new Ctx();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  }

  function makePinkNoiseBuffer(audioCtx, seconds = 4) {
    const len = audioCtx.sampleRate * seconds;
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const out = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    return buf;
  }

  // Brown (red) noise: integrated white noise — deep, soft rumble often used for focus
  function makeBrownNoiseBuffer(audioCtx, seconds = 8) {
    const len = audioCtx.sampleRate * seconds;
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const out = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      out[i] = last * 3.2;
    }
    // Soft crossfade at the loop seam to avoid an audible click
    const fade = Math.min(len >> 3, Math.floor(audioCtx.sampleRate * 0.25));
    for (let i = 0; i < fade; i++) {
      const t = i / fade;
      out[len - fade + i] = out[len - fade + i] * (1 - t) + out[i] * t;
    }
    return buf;
  }

  function clearNodes() {
    for (const id of activeIntervals) clearInterval(id);
    activeIntervals = [];
    clearInterval(tickInterval);
    tickInterval = null;
    for (const node of activeNodes) {
      try { if (typeof node.stop === 'function') node.stop(); } catch {}
      try { node.disconnect(); } catch {}
    }
    activeNodes = [];
    if (masterGain) {
      try { masterGain.disconnect(); } catch {}
      masterGain = null;
    }
  }

  function playSoftChime(audioCtx, dest, freq, peak = 0.09, dur = 2.6) {
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + dur + 0.05);
  }

  function buildRoomGraph(audioCtx, dest, track) {
    const noiseBuf = track === 'brown' ? makeBrownNoiseBuffer(audioCtx, 8) : makePinkNoiseBuffer(audioCtx, track === 'pink' ? 8 : 4);
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;

    const filter = audioCtx.createBiquadFilter();
    const bedGain = audioCtx.createGain();

    if (track === 'brown') {
      filter.type = 'lowpass';
      filter.frequency.value = 1100;
      filter.Q.value = 0.3;
      bedGain.gain.value = 0.95;
    } else if (track === 'pink') {
      filter.type = 'lowpass';
      filter.frequency.value = 7000;
      filter.Q.value = 0.3;
      bedGain.gain.value = 0.5;
    } else if (track === 'breeze') {
      filter.type = 'bandpass';
      filter.frequency.value = 520;
      filter.Q.value = 0.7;
      bedGain.gain.value = 0.55;

      // Gentle breeze swell LFO
      const lfo = audioCtx.createOscillator();
      const lfoGain = audioCtx.createGain();
      lfo.frequency.value = 0.14;
      lfoGain.gain.value = 210;
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
      lfo.start();
      activeNodes.push(lfo, lfoGain);

      // Occasional soft wooden wind-chime tone so user immediately hears calm presence
      const pentatonic = [392, 440, 523.25, 587.33, 659.25];
      playSoftChime(audioCtx, dest, 523.25, 0.08, 2.4);
      activeIntervals.push(setInterval(() => {
        if (!state.playing) return;
        const f = pentatonic[Math.floor(Math.random() * pentatonic.length)];
        playSoftChime(audioCtx, dest, f, 0.065, 2.6);
      }, 4200));
    } else if (track === 'water') {
      filter.type = 'bandpass';
      filter.frequency.value = 880;
      filter.Q.value = 0.9;
      bedGain.gain.value = 0.52;

      const drops = [660, 740, 880, 987.77, 1174.66];
      playSoftChime(audioCtx, dest, 784, 0.09, 0.45);
      activeIntervals.push(setInterval(() => {
        if (!state.playing) return;
        const f = drops[Math.floor(Math.random() * drops.length)];
        playSoftChime(audioCtx, dest, f, 0.075, 0.42);
      }, 1700));
    } else if (track === 'rain') {
      filter.type = 'lowpass';
      filter.frequency.value = 2100;
      filter.Q.value = 0.4;
      bedGain.gain.value = 0.62;
    } else if (track === 'bowl') {
      // 'bowl': Warm Bowl Drone — resonant singing-bowl harmonics with slow breathing shimmer
      filter.type = 'lowpass';
      filter.frequency.value = 340;
      bedGain.gain.value = 0.18;
      for (const [hz, vol, lfoHz] of [[196, 0.12, 0.05], [293.66, 0.06, 0.037], [392, 0.03, 0.029]]) {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        const lfo = audioCtx.createOscillator();
        const lfoG = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = hz;
        g.gain.value = vol;
        lfo.frequency.value = lfoHz;
        lfoG.gain.value = vol * 0.28;
        lfo.connect(lfoG);
        lfoG.connect(g.gain);
        osc.connect(g);
        g.connect(dest);
        osc.start();
        lfo.start();
        activeNodes.push(osc, g, lfo, lfoG);
      }
      playSoftChime(audioCtx, dest, 392, 0.055, 5.2);
      activeIntervals.push(setInterval(() => {
        if (!state.playing) return;
        const notes = [196, 293.66, 392, 440];
        playSoftChime(audioCtx, dest, notes[Math.floor(Math.random() * notes.length)], 0.05, 5.4);
      }, 9500));
    } else if (track === 'horizon') {
      // 'horizon': Still Horizon — slow warm open-fifth ambient pad for hours of quiet focus or rest
      filter.type = 'lowpass';
      filter.frequency.value = 480;
      bedGain.gain.value = 0.22;
      const padFilter = audioCtx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 620;
      padFilter.connect(dest);
      activeNodes.push(padFilter);
      for (const [hz, vol, lfoHz] of [[130.81, 0.11, 0.04], [196, 0.08, 0.031], [293.66, 0.05, 0.023]]) {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        const lfo = audioCtx.createOscillator();
        const lfoG = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = hz;
        g.gain.value = vol;
        lfo.frequency.value = lfoHz;
        lfoG.gain.value = vol * 0.24;
        lfo.connect(lfoG);
        lfoG.connect(g.gain);
        osc.connect(g);
        g.connect(padFilter);
        osc.start();
        lfo.start();
        activeNodes.push(osc, g, lfo, lfoG);
      }
    } else {
      // 'night': soft warm harmonic drone + quiet breeze
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      bedGain.gain.value = 0.34;
      for (const [hz, vol] of [[220, 0.11], [329.63, 0.06]]) {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = hz;
        g.gain.value = vol;
        osc.connect(g);
        g.connect(dest);
        osc.start();
        activeNodes.push(osc, g);
      }
    }

    src.connect(filter);
    filter.connect(bedGain);
    bedGain.connect(dest);
    src.start();
    activeNodes.push(src, filter, bedGain);
  }

  function buildSleepHzGraph(audioCtx, dest, channelId) {
    // Whisper-soft pink air bed underneath pure Hz tones for warmth
    const noiseBuf = makePinkNoiseBuffer(audioCtx, 4);
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const lp = audioCtx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 300;
    const bg = audioCtx.createGain();
    bg.gain.value = 0.14;
    src.connect(lp);
    lp.connect(bg);
    bg.connect(dest);
    src.start();
    activeNodes.push(src, lp, bg);

    if (channelId === 'delta' || channelId === 'theta') {
      const base = channelId === 'delta' ? 200 : 220;
      const diff = channelId === 'delta' ? 2.5 : 6.0;
      const pairs = [[base, -0.85], [base + diff, 0.85]];
      for (const [freq, panVal] of pairs) {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        g.gain.value = 0.16;
        if (typeof audioCtx.createStereoPanner === 'function') {
          const pan = audioCtx.createStereoPanner();
          pan.pan.value = panVal;
          osc.connect(g);
          g.connect(pan);
          pan.connect(dest);
          activeNodes.push(osc, g, pan);
        } else {
          osc.connect(g);
          g.connect(dest);
          activeNodes.push(osc, g);
        }
        osc.start();
      }
      return;
    }

    const hzMap = { '432': 432, '528': 528, '174': 174, '396': 396 };
    const mainHz = hzMap[channelId] || 432;
    const osc1 = audioCtx.createOscillator();
    const g1 = audioCtx.createGain();
    osc1.type = 'sine';
    osc1.frequency.value = mainHz;
    g1.gain.value = 0.16;
    osc1.connect(g1);
    g1.connect(dest);
    osc1.start();

    const osc2 = audioCtx.createOscillator();
    const g2 = audioCtx.createGain();
    osc2.type = 'sine';
    osc2.frequency.value = mainHz / 2;
    g2.gain.value = 0.09;
    osc2.connect(g2);
    g2.connect(dest);
    osc2.start();

    activeNodes.push(osc1, g1, osc2, g2);
  }

  function start(mode, track, durationMinutes, resetElapsed = true) {
    const audioCtx = ensureContext();
    if (!audioCtx) return false;
    clearNodes();

    state.mode = mode;
    state.track = track;
    state.durationSec = durationMinutes > 0 ? durationMinutes * 60 : 0;
    if (resetElapsed) state.elapsedSec = 0;

    masterGain = audioCtx.createGain();
    const targetVol = Math.max(0.0001, state.volume * 0.55);
    masterGain.gain.setValueAtTime(0.0001, audioCtx.currentTime);
    masterGain.gain.linearRampToValueAtTime(targetVol, audioCtx.currentTime + 1.5);
    masterGain.connect(audioCtx.destination);

    if (mode === 'sleep') buildSleepHzGraph(audioCtx, masterGain, track);
    else buildRoomGraph(audioCtx, masterGain, track);

    state.playing = true;
    let lastTs = Date.now();
    tickInterval = setInterval(() => {
      const nowTs = Date.now();
      const dt = (nowTs - lastTs) / 1000;
      lastTs = nowTs;
      state.elapsedSec += dt;
      if (state.durationSec > 0 && state.elapsedSec >= state.durationSec) {
        state.elapsedSec = state.durationSec;
        stop();
        return;
      }
      if (state.durationSec > 0 && masterGain && ctx) {
        const factor = computeFadeFactor();
        if (factor < 1) {
          masterGain.gain.setTargetAtTime(Math.max(0.0001, state.volume * 0.55 * factor), ctx.currentTime, 0.18);
        }
      }
      notify();
    }, 250);

    notify();
    return true;
  }

  function stop() {
    clearNodes();
    state.playing = false;
    notify();
  }

  function setVolume(vol) {
    state.volume = Math.max(0, Math.min(1, Number(vol)));
    if (masterGain && ctx) {
      const factor = computeFadeFactor();
      masterGain.gain.setTargetAtTime(Math.max(0.0001, state.volume * 0.55 * factor), ctx.currentTime, 0.08);
    }
    notify();
  }

  function seek(percent) {
    const p = Math.max(0, Math.min(100, Number(percent)));
    if (state.durationSec > 0) {
      state.elapsedSec = (p / 100) * state.durationSec;
      notify();
    }
  }

  function subscribe(fn) {
    state.listeners.add(fn);
    return () => state.listeners.delete(fn);
  }

  /**
   * Gentle, clearly audible Web Audio breath-phase guidance cues:
   * - inhale: warm rising chime + soft airy rise
   * - hold: calm single crystal bell sustain
   * - exhale: warm descending release tones + soft falling breeze
   * - complete: serene warm resolution chord
   */
  function playBreathCue(phase) {
    try {
      const audioCtx = ensureContext();
      if (!audioCtx) return false;
      const now = audioCtx.currentTime;
      const cueGain = audioCtx.createGain();
      cueGain.gain.value = Math.max(0.18, Math.min(0.6, state.volume * 0.65));
      cueGain.connect(audioCtx.destination);

      const playTone = (freq, startOffset, dur, peak = 0.24, type = 'sine') => {
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + startOffset);
        g.gain.setValueAtTime(0.0001, now + startOffset);
        g.gain.linearRampToValueAtTime(peak, now + startOffset + 0.06);
        g.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
        osc.connect(g);
        g.connect(cueGain);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + dur + 0.05);
      };

      const playAirWash = (startFreq, endFreq, dur, peak = 0.14) => {
        const src = audioCtx.createBufferSource();
        src.buffer = makePinkNoiseBuffer(audioCtx, Math.min(4, dur + 0.2));
        const filter = audioCtx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.Q.value = 1.6;
        filter.frequency.setValueAtTime(startFreq, now);
        filter.frequency.linearRampToValueAtTime(endFreq, now + dur);
        const g = audioCtx.createGain();
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(peak, now + dur * 0.32);
        g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        src.connect(filter);
        filter.connect(g);
        g.connect(cueGain);
        src.start(now);
        src.stop(now + dur + 0.05);
      };

      if (phase === 'inhale') {
        playTone(330, 0.0, 0.75, 0.20, 'sine');
        playTone(440, 0.24, 0.85, 0.22, 'sine');
        playTone(528, 0.50, 1.05, 0.20, 'triangle');
        playAirWash(480, 1080, 2.6, 0.12);
      } else if (phase === 'hold') {
        playTone(528, 0.0, 1.35, 0.25, 'sine');
        playTone(1056, 0.02, 0.75, 0.07, 'sine');
      } else if (phase === 'exhale') {
        playTone(440, 0.0, 0.95, 0.20, 'sine');
        playTone(330, 0.32, 1.15, 0.22, 'sine');
        playTone(264, 0.68, 1.65, 0.22, 'triangle');
        playAirWash(920, 320, 3.4, 0.12);
      } else if (phase === 'complete') {
        playTone(396, 0.0, 1.6, 0.18, 'sine');
        playTone(528, 0.14, 1.8, 0.20, 'sine');
        playTone(660, 0.28, 1.9, 0.14, 'sine');
      }
      return true;
    } catch {
      return false;
    }
  }

  return {
    getSnapshot,
    start,
    stop,
    setVolume,
    seek,
    subscribe,
    playBreathCue,
  };
}

export function formatClock(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}
