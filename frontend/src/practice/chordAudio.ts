export const chordDurationSeconds = 1.6;

// Recordings are spaced every three semitones across the Practice range.
const pianoSamples = [
  { pitch: 60, name: "C4" },
  { pitch: 63, name: "Ds4" },
  { pitch: 66, name: "Fs4" },
  { pitch: 69, name: "A4" },
  { pitch: 72, name: "C5" },
  { pitch: 75, name: "Ds5" },
  { pitch: 78, name: "Fs5" },
];

export class ChordAudio {
  private context?: AudioContext;
  private voice?: GainNode;
  private samples = new Map<string, Promise<AudioBuffer>>();
  private request = 0;

  async play(pitches: number[]): Promise<boolean> {
    this.stop();
    const request = this.request;
    const context = this.context ??= new AudioContext();
    if (context.state !== "running") await context.resume();
    if (request !== this.request) return false;
    if (context.state !== "running") throw Error("Audio is unavailable.");

    const notes = await Promise.all(pitches.map(async (pitch) => {
      const index = Math.max(0, Math.min(pianoSamples.length - 1, Math.round((pitch - pianoSamples[0].pitch) / 3)));
      const sample = pianoSamples[index];
      const buffer = await this.loadSample(context, sample.name);
      return { buffer, rate: 2 ** ((pitch - sample.pitch) / 12) };
    }));
    if (request !== this.request) return false;

    const start = context.currentTime + 0.015;
    const end = start + chordDurationSeconds;
    const gain = 1.8 / notes.length;
    const voice = context.createGain();
    this.voice = voice;
    voice.gain.setValueAtTime(gain, start);
    voice.gain.setValueAtTime(gain, end - 0.22);
    voice.gain.linearRampToValueAtTime(0, end);
    voice.connect(context.destination);

    let playing = notes.length;
    for (const { buffer, rate } of notes) {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      source.connect(voice);
      source.onended = () => {
        source.disconnect();
        playing -= 1;
        if (playing === 0 && this.voice === voice) {
          voice.disconnect();
          this.voice = undefined;
        }
      };
      source.start(start);
      source.stop(end);
    }
    return true;
  }

  private loadSample(context: AudioContext, name: string): Promise<AudioBuffer> {
    const cached = this.samples.get(name);
    if (cached) return cached;

    const sample = this.decodeSample(context, name);
    this.samples.set(name, sample);
    void sample.catch(() => {
      if (this.samples.get(name) === sample) this.samples.delete(name);
    });
    return sample;
  }

  private async decodeSample(context: AudioContext, name: string): Promise<AudioBuffer> {
    const response = await fetch(`${import.meta.env.BASE_URL}audio/piano/${name}.mp3`);
    if (!response.ok) throw Error("Could not load the piano sample.");
    const recording = await context.decodeAudioData(await response.arrayBuffer());

    // Keep only the attack and first part of the decay, with room for pitch shifts.
    const frames = Math.min(recording.length, Math.ceil(2 * recording.sampleRate));
    const buffer = context.createBuffer(recording.numberOfChannels, frames, recording.sampleRate);
    for (let channel = 0; channel < recording.numberOfChannels; channel += 1) {
      buffer.getChannelData(channel).set(recording.getChannelData(channel).subarray(0, frames));
    }
    return buffer;
  }

  stop(): void {
    this.request += 1;
    this.voice?.disconnect();
    this.voice = undefined;
  }

  close(): void {
    this.stop();
    this.samples.clear();
    if (this.context) void this.context.close().catch(() => undefined);
    this.context = undefined;
  }
}
