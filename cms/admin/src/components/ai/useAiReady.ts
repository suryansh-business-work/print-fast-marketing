import { useEffect, useSyncExternalStore } from 'react';
import { api } from '../../api/client';
import { useFeature } from '../../features/FeaturesContext';

// Whether AI writing can be used right now: the OpenAI feature is on (Settings →
// Advanced), a key is saved and the last connection test passed. One shared
// status for every button; Settings → OpenAI refreshes it after save / test.

export interface AiStatus {
  ready: boolean;
  configured: boolean;
  model: string;
  loaded: boolean;
}

export const AI_NOT_READY_HINT = 'Add and test an OpenAI key in Settings → OpenAI';

let status: AiStatus = { ready: false, configured: false, model: '', loaded: false };
let inflight: Promise<void> | null = null;
let fetchedAt = 0;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Re-read /ai/status (after saving or testing the key). */
export function refreshAiStatus(): Promise<void> {
  if (inflight) return inflight;
  inflight = api
    .get<{ ready: boolean; configured: boolean; model: string }>('/ai/status')
    .then((r) => {
      status = { ready: !!r.ready, configured: !!r.configured, model: r.model ?? '', loaded: true };
    })
    .catch(() => {
      // 403 = feature off, or the server is older: not ready.
      status = { ready: false, configured: false, model: '', loaded: true };
    })
    .finally(() => {
      fetchedAt = Date.now();
      inflight = null;
      emit();
    });
  return inflight;
}

/** Push a known status (Settings → OpenAI already has it), without a request. */
export function setAiStatus(next: Omit<AiStatus, 'loaded'>) {
  status = { ...next, loaded: true };
  fetchedAt = Date.now();
  emit();
}

const STALE_MS = 60_000;

/** Full status; `ready` is false while the `openai` feature is off. */
export function useAiStatus(): AiStatus {
  const featureOn = useFeature('openai');
  const current = useSyncExternalStore(subscribe, () => status);
  useEffect(() => {
    if (featureOn && Date.now() - fetchedAt > STALE_MS) void refreshAiStatus();
  }, [featureOn]);
  return featureOn ? current : { ...current, ready: false };
}

/** True only when the AI buttons may be enabled. */
export const useAiReady = () => useAiStatus().ready;
