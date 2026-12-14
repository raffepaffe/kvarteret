// The browser's own speech features, wrapped as a Speaker and an Ear.
// Nothing here is sent anywhere by this code; whether the browser itself uses
// a network service to recognise speech is up to the browser.

import type { Ear, Heard, HearingProblem, Speaker } from './voice.ts';
import { pickVoice, problemFor } from './voice.ts';

// Only the parts of the browser objects that are used, so fakes can stand in.

interface SynthVoice {
  lang: string;
  localService?: boolean;
}

interface Utterance {
  lang: string;
  voice: unknown;
  volume: number;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}

interface Synth {
  getVoices(): SynthVoice[];
  speak(utterance: any): void;
  cancel(): void;
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  start(): void;
  abort(): void;
  stop?(): void;
}

/** A speaker that can also be unlocked from a tap, which phones require. */
export interface BrowserSpeaker extends Speaker {
  prime(): void;
}

/** Browsers sometimes never report that an utterance ended. Nobody reads this slowly. */
const longestWait = (text: string) => 5000 + text.length * 150;

export function synthSpeaker(
  synth: Synth | undefined,
  UtteranceClass: (new (text: string) => Utterance) | undefined,
): BrowserSpeaker | null {
  if (!synth || !UtteranceClass) return null;

  let finish: (() => void) | null = null;
  // Holding on to the utterance keeps the browser from dropping its events.
  let speaking: Utterance | null = null;

  return {
    speak(text, lang) {
      return new Promise<void>((resolve) => {
        const utterance = new UtteranceClass(text);
        utterance.lang = lang;
        const voice = pickVoice(synth.getVoices(), lang);
        if (voice) utterance.voice = voice;

        const timer = setTimeout(() => end(), longestWait(text));
        const end = () => {
          clearTimeout(timer);
          if (speaking === utterance) [speaking, finish] = [null, null];
          resolve();
        };
        utterance.onend = end;
        utterance.onerror = end;
        speaking = utterance;
        finish = end;
        synth.speak(utterance);
      });
    },

    cancel() {
      synth.cancel();
      finish?.();
    },

    prime() {
      const silent = new UtteranceClass(' ');
      silent.volume = 0;
      synth.speak(silent);
    },
  };
}

/** The guesses for the utterance so far, best first. */
function guessesIn(results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>): {
  guesses: string[];
  final: boolean;
} {
  const all = Array.from(results);
  if (all.length === 0) return { guesses: [], final: false };
  const final = all.every((result) => result.isFinal);
  // One result holds every alternative; several results are pieces of one sentence.
  const guesses = all.length === 1
    ? Array.from(all[0]).map((alternative) => alternative.transcript)
    : [all.map((result) => result[0]?.transcript ?? '').join(' ')];
  return { guesses: guesses.map((guess) => guess.trim()).filter(Boolean), final };
}

/** How long to wait for the first word, for more words, and after asking for the end. */
const WAIT_FOR_SPEECH = 12_000;
const WAIT_FOR_MORE = 3000;
const WAIT_FOR_END = 2500;

export function recognitionEar(RecognitionClass: (new () => Recognition) | undefined): Ear | null {
  if (!RecognitionClass) return null;

  /** The listening in progress, if any. */
  let current: { callOff(): void; finish(): void } | null = null;

  return {
    listen(lang, onPartial) {
      current?.callOff();
      return new Promise<Heard>((resolve) => {
        let latest: string[] = [];
        let problem: HearingProblem | null = null;
        let settled = false;
        let finishing = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let recognition: Recognition | undefined;

        const settle = (result: Heard) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (current === me) current = null;
          if (recognition) {
            // Let go of the recogniser, so nothing it says later reaches a newer turn.
            recognition.onresult = recognition.onerror = recognition.onend = null;
            try {
              recognition.abort();
            } catch {
              // Already stopped.
            }
          }
          resolve(result);
        };
        /** Not every browser reports the end of listening, so no wait is open-ended. */
        const waitAtMost = (ms: number) => {
          clearTimeout(timer);
          timer = setTimeout(() => settle({ heard: latest }), ms);
        };
        const me = {
          callOff: () => settle({ problem: 'stopped' }),
          finish: () => {
            finishing = true;
            try {
              recognition?.stop?.();
            } catch {
              // Already stopped.
            }
            waitAtMost(WAIT_FOR_END);
          },
        };

        try {
          recognition = new RecognitionClass();
          recognition.lang = lang;
          recognition.continuous = false;
          recognition.interimResults = true;
          recognition.maxAlternatives = 5;
          recognition.onresult = (event) => {
            const { guesses, final } = guessesIn(event.results ?? []);
            if (guesses.length === 0) return;
            latest = guesses;
            if (final) return settle({ heard: guesses });
            onPartial(guesses[0]);
            if (!finishing) waitAtMost(WAIT_FOR_MORE);
          };
          recognition.onerror = (event) => {
            problem = problemFor(String(event?.error ?? ''));
          };
          recognition.onend = () => settle(problem ? { problem } : { heard: latest });

          current = me;
          waitAtMost(WAIT_FOR_SPEECH);
          recognition.start();
        } catch {
          settle({ problem: 'failed' });
        }
      });
    },

    stop() {
      current?.callOff();
    },

    finish() {
      current?.finish();
    },
  };
}

/** The speaker and ear this browser offers; either may be missing. */
export function browserSpeech(win: any): { speaker: BrowserSpeaker | null; ear: Ear | null } {
  return {
    speaker: synthSpeaker(win.speechSynthesis, win.SpeechSynthesisUtterance),
    ear: recognitionEar(win.SpeechRecognition ?? win.webkitSpeechRecognition),
  };
}
