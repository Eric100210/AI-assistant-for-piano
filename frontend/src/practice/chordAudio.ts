export class ChordAudio {
  private context?: AudioContext;
  private voice?: GainNode;
  private request = 0;

  async play(pitches: number[]): Promise<boolean> {
    this.stop();
    const request = this.request;
    const context = this.context ??= new AudioContext();
    if (context.state !== "running") await context.resume();
    if (request !== this.request) return false;
    if (context.state !== "running") throw Error("Audio is unavailable.");

    const time = context.currentTime;
    const voice = context.createGain();
    this.voice = voice;
    voice.connect(context.destination);

    for (const pitch of pitches) {
      const fundamental = 440 * 2 ** ((pitch - 69) / 12);
      for (const [harmonic, volume] of [[1, 0.12], [2, 0.035], [3, 0.012]]) {
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        oscillator.frequency.value = fundamental * harmonic;
        envelope.gain.setValueAtTime(0.0001, time);
        envelope.gain.exponentialRampToValueAtTime(volume, time + 0.015);
        envelope.gain.exponentialRampToValueAtTime(0.0001, time + 0.95 / Math.sqrt(harmonic));
        oscillator.connect(envelope);
        envelope.connect(voice);
        oscillator.onended = () => {
          oscillator.disconnect();
          envelope.disconnect();
        };
        oscillator.start(time);
        oscillator.stop(time + 1);
      }
    }
    return true;
  }

  stop(): void {
    this.request += 1;
    this.voice?.disconnect();
    this.voice = undefined;
  }

  close(): void {
    this.stop();
    if (this.context) void this.context.close().catch(() => undefined);
    this.context = undefined;
  }
}
