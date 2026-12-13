export interface GameAudio {
  start(): Promise<boolean>;
  stop(): void;
  click(): void;
  jackpot(): void;
  dispose(): void;
}

const eighthNote = 30 / 76;
const lookAhead = 0.15;
const score = [
  { bass: 45, chord: [57, 60, 64, 71], melody: [76, 72, 71] },
  { bass: 41, chord: [57, 60, 64, 65], melody: [72, 69, 67] },
  { bass: 48, chord: [55, 59, 64, 67], melody: [71, 74, 76] },
  { bass: 43, chord: [55, 59, 62, 69], melody: [74, 71, 69] },
  { bass: 45, chord: [57, 60, 64, 71], melody: [79, 76, 72] },
  { bass: 41, chord: [57, 60, 64, 67], melody: [76, 72, 69] },
  { bass: 50, chord: [57, 60, 64, 65], melody: [72, 74, 69] },
  { bass: 40, chord: [56, 59, 62, 67], melody: [71, 68, 64] },
];

function midi(note: number) {
  return 440 * 2 ** ((note - 69) / 12);
}

type AudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

export function createGameAudio(): GameAudio {
  let context: AudioContext | undefined;
  let master: GainNode | undefined;
  let music: BiquadFilterNode | undefined;
  let effects: GainNode | undefined;
  let timer: number | undefined;
  let nextTime = 0;
  let step = 0;
  let lastClick = -Infinity;
  let enabled = false;
  let pageInactive = false;
  let disposed = false;
  const voices = new Set<OscillatorNode>();

  function tone(
    output: AudioNode,
    pitch: number,
    when: number,
    length: number,
    volume: number,
    type: OscillatorType = 'sine',
    attack = 0.02,
    initialPitch = pitch,
  ) {
    if (!context) return;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(initialPitch, when);
    if (initialPitch !== pitch)
      oscillator.frequency.exponentialRampToValueAtTime(pitch, when + attack);
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.exponentialRampToValueAtTime(volume, when + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + length);
    oscillator.connect(envelope).connect(output);
    voices.add(oscillator);
    oscillator.onended = () => {
      voices.delete(oscillator);
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start(when);
    oscillator.stop(when + length + 0.01);
  }

  function musicStep(index: number, when: number) {
    const beat = index % 8;
    const measure = score[Math.floor(index / 8)];
    if (!music || !measure) return;
    if (beat === 0) {
      for (const [voice, note] of measure.chord.entries())
        tone(
          music,
          midi(note),
          when + voice * 0.018,
          2.88,
          0.055,
          'sine',
          0.22,
        );
    }
    if (beat === 0 || beat === 4) {
      tone(music, midi(measure.bass - 12), when, 1.24, 0.13, 'triangle', 0.045);
      tone(music, 45, when, 0.16, 0.065, 'sine', 0.036, 82);
    }
    if (beat === 2 || beat === 6) tone(music, 620, when, 0.055, 0.017);
    const phraseNote = beat === 1 ? 0 : beat === 3 ? 1 : beat === 7 ? 2 : -1;
    const note = measure.melody[phraseNote];
    if (note !== undefined) {
      const pitch = midi(note);
      tone(music, pitch, when, 0.7, 0.087, 'sine', 0.014);
      tone(music, pitch, when + 0.21, 0.49, 0.022);
    }
  }

  function schedule() {
    if (context?.state !== 'running') return;
    const now = context.currentTime;
    if (nextTime < now) nextTime = now + 0.03;
    while (nextTime < now + lookAhead) {
      const swingOffset = step % 2 === 1 ? 0.025 : 0;
      musicStep(step, nextTime + swingOffset);
      step = (step + 1) % (score.length * 8);
      nextTime += eighthNote;
    }
  }

  function silence() {
    if (timer !== undefined) window.clearInterval(timer);
    timer = undefined;
    if (!context || !master) return;
    const now = context.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(0, now, 0.009);
    for (const voice of voices) voice.stop(now + 0.045);
  }

  function canPlay() {
    return enabled && !disposed && !pageInactive && !document.hidden;
  }

  async function resume() {
    if (!context || !master || !canPlay()) return false;
    if (context.state !== 'running') {
      try {
        await context.resume();
      } catch {
        return false;
      }
    }
    if (!canPlay() || context.state !== 'running') return false;
    if (timer === undefined) {
      const now = context.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(0.26, now, 0.045);
      nextTime = now + 0.045;
      schedule();
      timer = window.setInterval(schedule, 40);
    }
    return true;
  }

  function visibilityChanged() {
    if (document.hidden) silence();
    else void resume();
  }

  function pageHidden() {
    pageInactive = true;
    silence();
  }

  function pageShown() {
    pageInactive = false;
    void resume();
  }

  return {
    async start() {
      if (disposed || typeof window === 'undefined') return false;
      if (!context) {
        const Audio =
          window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
        if (!Audio) return false;
        try {
          context = new Audio();
        } catch {
          return false;
        }
        master = context.createGain();
        master.gain.value = 0;
        master.connect(context.destination);
        music = context.createBiquadFilter();
        music.type = 'lowpass';
        music.frequency.value = 1600;
        music.connect(master);
        effects = context.createGain();
        effects.connect(master);
        document.addEventListener('visibilitychange', visibilityChanged);
        window.addEventListener('pagehide', pageHidden);
        window.addEventListener('pageshow', pageShown);
      }
      enabled = true;
      return resume();
    },
    stop() {
      enabled = false;
      silence();
    },
    click() {
      if (!effects || context?.state !== 'running' || !canPlay()) return;
      const now = context.currentTime;
      if (now - lastClick < 0.065) return;
      lastClick = now;
      tone(effects, 580, now + 0.008, 0.075, 0.13, 'sine', 0.009, 820);
    },
    jackpot() {
      if (!effects || context?.state !== 'running' || !canPlay()) return;
      const start = context.currentTime + 0.018;
      for (const [index, note] of [72, 76, 79, 84, 88].entries())
        tone(effects, midi(note), start + index * 0.085, 0.8, 0.15);
      tone(effects, midi(60), start + 0.26, 1.1, 0.12, 'sine', 0.075);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      enabled = false;
      silence();
      if (!context) return;
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('pagehide', pageHidden);
      window.removeEventListener('pageshow', pageShown);
      voices.clear();
      void context.close().catch(() => undefined);
    },
  };
}
