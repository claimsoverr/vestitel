export type VoiceId = 'woman' | 'man';

export interface StatusEvent {
  message: string;
  progress?: number;
}

export interface TtsLoadOptions {
  threads?: number;
  wasmPaths?: string;
  onStatus?: (event: StatusEvent) => void;
}

export interface ReaderSentence {
  index: number;
  paragraphIndex: number;
  voice: VoiceId;
  displayText: string;
  synthText: string;
}

export interface ParsedDocument {
  sentences: ReaderSentence[];
  paragraphCount: number;
}

export interface SynthesizeOptions {
  voice?: VoiceId;
  speed?: number;
  useStress?: boolean;
  signal?: AbortSignal;
  onPhase?: (phase: 'stress' | 'synth') => void;
}

export interface SynthesizeOneResult {
  pcm: Float32Array;
  sampleRate: number;
  voice: VoiceId;
}

export interface AudioChunk {
  pcm: Float32Array;
  sampleRate: number;
  index: number;
  total: number;
  voice: VoiceId;
}

export interface GeneratedAudio {
  pcm: Float32Array;
  sampleRate: number;
  duration: number;
}

export type WorkerRequest =
  | { type: 'init'; modelPath: string; threads: number; wasmPaths?: string }
  | { type: 'preload-stress' }
  | {
      type: 'synthesize-one';
      id: number;
      text: string;
      speed: number;
      useStress: boolean;
      voice: VoiceId;
    }
  | { type: 'cancel'; id: number };

export type WorkerEvent =
  | { type: 'status'; message: string; progress?: number }
  | { type: 'ready'; voices: VoiceId[] }
  | { type: 'stress-ready' }
  | { type: 'phase'; id: number; phase: 'stress' | 'synth' }
  | {
      type: 'chunk';
      id: number;
      pcm: Float32Array;
      sampleRate: number;
      voice: VoiceId;
    }
  | { type: 'done'; id: number; stopped: boolean }
  | {
      type: 'error';
      id?: number;
      scope: 'init' | 'stress' | 'synthesize';
      message: string;
    };
