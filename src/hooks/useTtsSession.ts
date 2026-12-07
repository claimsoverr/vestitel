import { useEffect, useSyncExternalStore } from 'react';
import { TtsSession, type TtsSessionSnapshot } from '@/tts-session';

const ttsSession = new TtsSession();

export function useTtsSession(): {
  snapshot: TtsSessionSnapshot;
  session: TtsSession;
} {
  const snapshot = useSyncExternalStore(
    ttsSession.subscribe,
    ttsSession.getSnapshot,
  );

  useEffect(() => {
    ttsSession.init(import.meta.env.BASE_URL);
  }, []);

  return {
    snapshot,
    session: ttsSession,
  };
}
