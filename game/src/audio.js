// ---- The music loop: a light C–G–Am–F arpeggio over a soft bass, one bar
// per chord at 100 BPM. Pure data, no AudioContext: the node tests read this
// directly, and startMusic() below schedules it. ----
const MUSIC_BPM = 100;
const MUSIC_CHORDS = [
  { root: 48, tones: [60, 64, 67, 72] }, // C  (C3 bass; C4 E4 G4 C5 arp)
  { root: 43, tones: [59, 62, 67, 71] }, // G  (G2; B3 D4 G4 B4)
  { root: 45, tones: [60, 64, 69, 72] }, // Am (A2; C4 E4 A4 C5)
  { root: 41, tones: [60, 65, 69, 72] }, // F  (F2; C4 F4 A4 C5)
];
const MUSIC_BEAT = 60 / MUSIC_BPM; // 0.6 s

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** The loop's note schedule: {bpm, loopSeconds, notes:[{at, freq, dur, gain, kind}]}. */
export function musicLoopNotes() {
  const notes = [];
  MUSIC_CHORDS.forEach((chord, bar) => {
    const barStart = bar * 4 * MUSIC_BEAT;
    // Bass: the root on beats 1 and 3, soft and long.
    for (const beat of [0, 2]) {
      notes.push({
        at: barStart + beat * MUSIC_BEAT,
        freq: midiToFreq(chord.root),
        dur: MUSIC_BEAT * 1.8,
        gain: 0.5,
        kind: 'bass',
      });
    }
    // Arpeggio: eighth notes cycling the chord tones, quiet and bright.
    for (let eighth = 0; eighth < 8; eighth += 1) {
      notes.push({
        at: barStart + eighth * MUSIC_BEAT * 0.5,
        freq: midiToFreq(chord.tones[eighth % chord.tones.length]),
        dur: MUSIC_BEAT * 0.55,
        gain: 0.22,
        kind: 'arp',
      });
    }
  });
  // Sorted by onset, so the scheduler can walk the gaps between notes; the
  // last gap wraps to the next loop.
  notes.sort((a, b) => a.at - b.at);
  return {
    bpm: MUSIC_BPM,
    loopSeconds: MUSIC_CHORDS.length * 4 * MUSIC_BEAT,
    notes,
  };
}

// All sound is synthesised with WebAudio — no audio files, no network.
// Kick thump, referee whistle, goal cheer, crowd bed and UI clicks, all built
// from oscillators and filtered noise. Nothing plays until the first user
// gesture creates the AudioContext (browsers require that).
export function createAudio() {
  let ctx = null;
  let master = null;
  let crowdGain = null;
  let crowdNodes = null;
  let musicGain = null;
  let musicTimer = null;
  let muted = false;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(ctx.destination);
    return ctx;
  }

  /** Call from any user gesture (key, click) so later sounds are allowed. */
  function unlock() {
    ensure();
  }

  function noiseBuffer(seconds) {
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function burstNoise(duration, filterFreq, gainValue, type = 'bandpass') {
    if (!ensure()) return;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer(duration + 0.05);
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainValue, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    src.connect(filter).connect(gain).connect(master);
    src.start();
    src.stop(ctx.currentTime + duration + 0.05);
  }

  function tone(freq, duration, gainValue, type = 'sine', slideTo = null) {
    if (!ensure()) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainValue, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain).connect(master);
    osc.start();
    osc.stop(ctx.currentTime + duration + 0.02);
  }

  return {
    unlock,
    get muted() {
      return muted;
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.9;
      return muted;
    },

    /** The dull thud of a boot on the ball; harder kicks thud louder. */
    kick(power = 0.5) {
      if (!ensure()) return;
      tone(140, 0.09, 0.25 + 0.35 * power, 'sine', 55);
      burstNoise(0.06, 900, 0.12 + 0.2 * power, 'lowpass');
    },

    /** Referee whistle: `blasts` short peeps, or one long blast for full time. */
    whistle(blasts = 2, long = false) {
      if (!ensure()) return;
      const peep = (start, length) => {
        const osc = ctx.createOscillator();
        osc.type = 'square';
        osc.frequency.setValueAtTime(2350, ctx.currentTime + start);
        osc.frequency.linearRampToValueAtTime(2150, ctx.currentTime + start + length);
        const tremolo = ctx.createOscillator();
        tremolo.frequency.value = 32;
        const tremoloGain = ctx.createGain();
        tremoloGain.gain.value = 0.04;
        tremolo.connect(tremoloGain).connect(osc.frequency);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + start);
        gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + start + 0.02);
        gain.gain.setValueAtTime(0.12, ctx.currentTime + start + length - 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + length);
        osc.connect(gain).connect(master);
        osc.start(ctx.currentTime + start);
        osc.stop(ctx.currentTime + start + length + 0.02);
        tremolo.start(ctx.currentTime + start);
        tremolo.stop(ctx.currentTime + start + length + 0.02);
      };
      if (long) {
        peep(0, 1.1);
        return;
      }
      for (let i = 0; i < blasts; i += 1) peep(i * 0.32, 0.24);
    },

    /** A goal: the crowd erupts, then settles back to a murmur. */
    cheer() {
      if (!ensure()) return;
      burstNoise(1.6, 1200, 0.5, 'bandpass');
      burstNoise(1.1, 3200, 0.28, 'highpass');
      tone(523, 0.5, 0.06, 'triangle');
      tone(659, 0.5, 0.06, 'triangle');
      tone(784, 0.7, 0.07, 'triangle');
    },

    /** Short UI click for menu keys and the countdown beep. */
    click() {
      tone(880, 0.07, 0.12, 'triangle');
    },
    beep(final = false) {
      tone(final ? 1320 : 990, final ? 0.35 : 0.14, 0.14, 'sine');
    },

    /** The low crowd bed under the whole match; call once after kickoff. */
    startCrowd() {
      if (!ensure() || crowdNodes) return;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(2);
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      crowdGain = ctx.createGain();
      crowdGain.gain.value = 0.045;
      src.connect(filter).connect(crowdGain).connect(master);
      src.start();
      crowdNodes = { src };
    },

    /** The crowd swells while a goal is celebrated, then drops back. */
    crowdSwell(up) {
      if (crowdGain && ctx) {
        crowdGain.gain.linearRampToValueAtTime(up ? 0.14 : 0.045, ctx.currentTime + 0.4);
      }
    },

    /**
     * The music loop: schedules musicLoopNotes() on a lookahead timer, one
     * quiet bar after another, from kickoff to full time. Runs through the
     * master gain, so M mutes it with everything else. Safe to call twice;
     * silent when there is no AudioContext yet.
     */
    startMusic() {
      if (musicTimer || !ensure()) return;
      const { loopSeconds, notes } = musicLoopNotes();
      musicGain = ctx.createGain();
      musicGain.gain.value = 0.06;
      musicGain.connect(master);
      let step = 0;
      let nextTime = ctx.currentTime + 0.1;
      const scheduleNote = (note, at) => {
        const osc = ctx.createOscillator();
        osc.type = note.kind === 'bass' ? 'sine' : 'triangle';
        osc.frequency.value = note.freq;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(note.gain, at + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, at + note.dur);
        osc.connect(gain).connect(musicGain);
        osc.start(at);
        osc.stop(at + note.dur + 0.05);
      };
      musicTimer = setInterval(() => {
        if (!ctx) return;
        while (nextTime < ctx.currentTime + 0.6) {
          const note = notes[step % notes.length];
          // Notes are stored in loop order: step counts from the loop start.
          scheduleNote(note, nextTime);
          nextTime += step === notes.length - 1
            ? loopSeconds - note.at
            : notes[step + 1].at - note.at;
          step = (step + 1) % notes.length;
        }
      }, 200);
    },

    /** Stop the music loop (the crowd bed keeps going). */
    stopMusic() {
      if (musicTimer) {
        clearInterval(musicTimer);
        musicTimer = null;
      }
      if (musicGain) {
        musicGain.disconnect();
        musicGain = null;
      }
    },
  };
}
