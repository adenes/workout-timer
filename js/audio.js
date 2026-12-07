/**
 * Zero-dependency Web Audio API athletic tone synthesizer + subtle haptics.
 * Plays crisp, unmistakable cues at the end of every countdown and on 3-2-1 ticks.
 */

export class AudioCuePlayer {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.countdownBeeps = true;
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
  }

  setCountdownBeeps(enabled) {
    this.countdownBeeps = Boolean(enabled);
  }

  /**
   * Must be called inside a user gesture (click/touchstart) so iOS Safari
   * and Chrome Android unlock audio playback for the entire workout.
   */
  unlock() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    // Play a 1-sample silent buffer to firmly unlock iOS WebKit audio session
    try {
      const buffer = this.ctx.createBuffer(1, 1, 22050);
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch {
      // Ignore if context is not yet ready
    }

    return true;
  }

  /**
   * Schedule a clean shaped tone using Web Audio oscillators (no clicks/pops).
   */
  _tone(freq, startOffset, duration, { type = 'triangle', gain = 0.28, endFreq = null } = {}) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime + startOffset;

    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    }

    // Crisp attack, smooth athletic decay
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(gain, now + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(amp);
    amp.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  _vibrate(pattern) {
    if (!this.enabled) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
      }
    } catch {
      // Ignore unsupported environments
    }
  }

  /**
   * Play a named audio cue:
   * - 'tick'             : 3-2-1 countdown warning pip
   * - 'start_active'     : Energizing ascending double-chime (Go / Active round)
   * - 'start_rest'       : Warm descending double-tone (Rest begins)
   * - 'start_cycle_rest' : Calm resonant triple-tone (Cycle complete, longer break)
   * - 'complete'         : Victory arpeggio (Workout complete)
   */
  play(cue) {
    if (!this.enabled) return;
    if (cue === 'tick' && !this.countdownBeeps) return;

    this.unlock();
    if (!this.ctx) return;

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    switch (cue) {
      case 'tick':
        this._tone(880, 0, 0.085, { type: 'sine', gain: 0.2 });
        break;

      case 'start_active':
        // Bright ascending athletic whistle-chime
        this._tone(659.25, 0, 0.13, { type: 'triangle', gain: 0.3 });
        this._tone(987.77, 0.12, 0.28, { type: 'triangle', gain: 0.34 });
        this._tone(1318.5, 0.12, 0.24, { type: 'sine', gain: 0.14 });
        this._vibrate([80, 50, 120]);
        break;

      case 'start_rest':
        // Mellow descending recovery cue
        this._tone(739.99, 0, 0.14, { type: 'sine', gain: 0.28 });
        this._tone(523.25, 0.14, 0.3, { type: 'sine', gain: 0.28 });
        this._vibrate([140]);
        break;

      case 'start_cycle_rest':
        // Distinct 3-note descent for cycle recovery
        this._tone(783.99, 0, 0.13, { type: 'sine', gain: 0.26 });
        this._tone(659.25, 0.13, 0.13, { type: 'sine', gain: 0.26 });
        this._tone(523.25, 0.26, 0.36, { type: 'sine', gain: 0.28 });
        this._vibrate([100, 60, 100]);
        break;

      case 'complete':
        // Crisp celebratory triad arpeggio
        this._tone(523.25, 0, 0.16, { type: 'triangle', gain: 0.28 });
        this._tone(659.25, 0.13, 0.16, { type: 'triangle', gain: 0.28 });
        this._tone(783.99, 0.26, 0.18, { type: 'triangle', gain: 0.3 });
        this._tone(1046.5, 0.4, 0.55, { type: 'triangle', gain: 0.34 });
        this._tone(523.25, 0.4, 0.52, { type: 'sine', gain: 0.16 });
        this._vibrate([100, 60, 100, 60, 220]);
        break;

      default:
        break;
    }
  }
}
