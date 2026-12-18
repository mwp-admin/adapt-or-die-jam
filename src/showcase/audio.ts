// Small WebAudio helper for the SFX and Music tabs: one shared context (made on the first tap, which phones require),
// decoded buffers cached by url, one-shot sounds and one looping music voice.
let ctx: AudioContext | null = null;
const buffers = new Map<string, Promise<AudioBuffer>>();

export function audio(): AudioContext {
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export function load(url: string): Promise<AudioBuffer> {
  let p = buffers.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`${url}: ${r.status}`);
        return r.arrayBuffer();
      })
      .then((b) => audio().decodeAudioData(b));
    buffers.set(url, p);
  }
  return p;
}

/** Play a file once; resolves its duration (s). `pitch` 1 = as recorded. */
export async function playOnce(url: string, volume = 1, pitch = 1): Promise<number> {
  const buf = await load(url);
  const c = audio();
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = pitch;
  const g = c.createGain();
  g.gain.value = volume;
  src.connect(g).connect(c.destination);
  src.start();
  return buf.duration / pitch;
}

export interface Voice {
  stop(fade?: number): void;
}

/** A looping voice (music), looped between `loopStart` and `loopEnd` seconds so mp3 padding stays out; fades in and out. */
export async function playLoop(url: string, volume: number, loopStart = 0, loopEnd = 0, fadeIn = 0.4): Promise<Voice> {
  const buf = await load(url);
  const c = audio();
  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.loopStart = loopStart;
  src.loopEnd = loopEnd > loopStart ? Math.min(loopEnd, buf.duration) : buf.duration;
  const g = c.createGain();
  g.gain.setValueAtTime(0, c.currentTime);
  g.gain.linearRampToValueAtTime(volume, c.currentTime + fadeIn);
  src.connect(g).connect(c.destination);
  src.start();
  return {
    stop(fade = 0.3) {
      g.gain.cancelScheduledValues(c.currentTime);
      g.gain.setValueAtTime(g.gain.value, c.currentTime);
      g.gain.linearRampToValueAtTime(0, c.currentTime + fade);
      src.stop(c.currentTime + fade + 0.05);
    },
  };
}
