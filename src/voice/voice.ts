// Speaking and listening, without knowing how either is done. The browser's
// speech features are plugged in as a Speaker and an Ear (see browser.ts), so
// the turn-taking here can be tested with fakes and reused with other engines.

import type { Line } from '../engine/types.ts';

export interface Speaker {
  /** Says the text. Resolves when it has been said or cut short. */
  speak(text: string, lang: string): Promise<void>;
  /** Cuts short whatever is being said. */
  cancel(): void;
}

/**
 * Why nothing usable was heard.
 * nothing: silence. stopped: listening was called off. denied: no permission.
 * unavailable: this browser or device cannot listen. failed: anything else.
 */
export type HearingProblem = 'nothing' | 'stopped' | 'denied' | 'unavailable' | 'failed';

/** What the player may have said, best guess first, or why there is nothing. */
export type Heard = { heard: string[] } | { problem: HearingProblem };

export interface Ear {
  /** Listens for one utterance. Must open the microphone before it returns. */
  listen(lang: string, onPartial: (text: string) => void): Promise<Heard>;
  /** Calls off the listening and drops what was heard; the pending listen() then resolves. */
  stop(): void;
  /** Ends the listening and keeps what was heard; the pending listen() then resolves. */
  finish(): void;
}

export type VoiceState = 'idle' | 'speaking' | 'listening';

export interface VoiceOptions {
  speaker: Speaker | null;
  ear: Ear | null;
  /** A language tag such as "sv-SE". */
  lang: string;
  onState?: (state: VoiceState) => void;
  /** Called with the words recognised so far, while the player is still talking. */
  onPartial?: (text: string) => void;
}

/** One utterance per line. A closing full stop makes the speaker pause after headings. */
export function spoken(lines: Line[]): string[] {
  return lines
    .map((line) => line.text.trim())
    .filter(Boolean)
    .map((text) => (/[.!?:…]$/.test(text) ? text : `${text}.`));
}

/** Maps a speech recogniser's error code to what the player is told. */
export function problemFor(errorCode: string): HearingProblem {
  switch (errorCode) {
    case 'no-speech': return 'nothing';
    case 'aborted': return 'stopped';
    case 'not-allowed':
    case 'service-not-allowed': return 'denied';
    case 'audio-capture':
    case 'language-not-supported': return 'unavailable';
    default: return 'failed';
  }
}

interface VoiceLike {
  lang: string;
  localService?: boolean;
}

/**
 * The best installed voice for a language: the exact region if there is one,
 * otherwise the same language, and one on the device before one in the cloud.
 * Never a voice for another language, which would mangle the text.
 */
export function pickVoice<V extends VoiceLike>(voices: V[], lang: string): V | undefined {
  const tag = (value: string) => value.toLowerCase().replace('_', '-');
  const wanted = tag(lang);
  const language = wanted.split('-')[0];
  const score = (voice: V) =>
    (tag(voice.lang) === wanted ? 2 : 0) + (voice.localService ? 1 : 0);
  return voices
    .filter((voice) => tag(voice.lang).split('-')[0] === language)
    .sort((a, b) => score(b) - score(a))[0];
}

export class Voice {
  private readonly speaker: Speaker | null;
  private readonly ear: Ear | null;
  private readonly lang: string;
  private readonly onState: (state: VoiceState) => void;
  private readonly onPartial: (text: string) => void;
  private current: VoiceState = 'idle';
  /** Goes up whenever something new takes over, so older work knows to give way. */
  private turn = 0;

  constructor(options: VoiceOptions) {
    this.speaker = options.speaker;
    this.ear = options.ear;
    this.lang = options.lang;
    this.onState = options.onState ?? (() => {});
    this.onPartial = options.onPartial ?? (() => {});
  }

  get canSpeak(): boolean {
    return this.speaker !== null;
  }

  get canListen(): boolean {
    return this.ear !== null;
  }

  get state(): VoiceState {
    return this.current;
  }

  private setState(state: VoiceState): void {
    if (state === this.current) return;
    this.current = state;
    this.onState(state);
  }

  /**
   * Stops whatever is going on and claims the next turn. From idle nothing is
   * cancelled: some browsers drop an utterance that directly follows a cancel.
   */
  private takeOver(): number {
    if (this.current === 'listening') this.ear?.stop();
    if (this.current === 'speaking') this.speaker?.cancel();
    return ++this.turn;
  }

  /** Speaks the lines in order. A newer say(), a listen() or a hush() cuts it off. */
  async say(lines: Line[]): Promise<void> {
    const turn = this.takeOver();
    const speaker = this.speaker;
    if (!speaker) return this.setState('idle');

    this.setState('speaking');
    try {
      for (const text of spoken(lines)) {
        await speaker.speak(text, this.lang);
        if (turn !== this.turn) return;
      }
    } catch {
      // A speaker that fails is treated as one that has finished.
    }
    if (turn === this.turn) this.setState('idle');
  }

  /**
   * Listens for one utterance, silencing the speaker first so the player can
   * interrupt. The microphone is opened before this returns, which browsers
   * require when the call comes from a tap.
   */
  async listen(): Promise<Heard> {
    const turn = this.takeOver();
    if (!this.ear) {
      this.setState('idle');
      return { problem: 'unavailable' };
    }

    this.setState('listening');
    let result: Heard;
    try {
      result = await this.ear.listen(this.lang, this.onPartial);
    } catch {
      result = { problem: 'failed' };
    }
    if (turn !== this.turn) return { problem: 'stopped' };

    this.setState('idle');
    if ('problem' in result) return result;
    const heard = result.heard.map((text) => text.trim()).filter(Boolean);
    return heard.length ? { heard } : { problem: 'nothing' };
  }

  /** The player is done talking: listen() resolves with what was heard so far. */
  finish(): void {
    if (this.current === 'listening') this.ear?.finish();
  }

  /** Stops speaking and listening. */
  hush(): void {
    this.takeOver();
    this.setState('idle');
  }
}
