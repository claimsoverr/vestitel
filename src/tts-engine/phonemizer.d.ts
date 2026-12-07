declare module './phonemizer/g2p/lexicon.js' {
  export class Lexicon {
    constructor(fixed: Record<string, number>, vocabText: string);
    candidates(word: string): number[];
    isWord(word: string): boolean;
    isHomograph(): boolean;
    lookup(word: string): number | null;
  }
}

declare module './phonemizer/g2p/text.js' {
  import type { Lexicon } from './phonemizer/g2p/lexicon.js';

  export interface G2P {
    textToIpa(text: string): string;
    normalizeText(
      text: string,
      opts?: {
        stress?: boolean;
        mark?: string;
        stressFn?: ((word: string) => number | null) | null;
      }
    ): string;
    normalize(text: string): string;
  }

  export function createG2P(opts: {
    lex: Lexicon;
    acr: {
      bg: Map<string, string>;
      latin: Map<string, string>;
    };
    en?: Map<string, string>;
  }): G2P;

  export function parseEnLex(text: string): Map<string, string>;
}

declare module './phonemizer/g2p/normalize.js' {
  export function aloneText(text: string): string | null;
}

declare module './phonemizer/stress.js' {
  import type { Lexicon } from './phonemizer/g2p/lexicon.js';
  import type { G2P } from './phonemizer/g2p/text.js';

  export interface StressFeatures {
    ids: number[];
    tok_word: number[];
    chars: number[][];
    vpos: number[][];
    vmask: number[][];
    cap: number[];
    Nw: number;
    L: number;
    V: number;
  }

  export interface StressEngine {
    prepare(
      text: string,
      opts?: { noLex?: boolean }
    ): {
      feats: Array<StressFeatures | null>;
      state: unknown;
    };
    finish(
      state: unknown,
      preds: Array<Array<[number, number]> | null>
    ): {
      text: string;
      info: Array<{
        word: string;
        src: string;
        idx: number;
        conf: number;
        lex: number[];
      }>;
    };
    tokenize(text: string): [number[], number[]];
  }

  export function createStress(opts: {
    vocabText: string;
    lex: Lexicon;
    g2p: G2P;
    names?: unknown;
  }): StressEngine;
}
