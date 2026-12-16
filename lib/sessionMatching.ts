import {
  getLocalDateString,
  isRealWorkoutSession,
  normalizeUtcTimestamp,
} from './fitnessCalculations';

export interface SessionCandidate {
  id: number;
  userId?: number;
  startTime?: string | null;
  createdAt?: string | null;
  duration?: string | null;
  category?: string | null;
  programId?: number | null;
  workoutId?: number | null;
  workout_id?: number | null;
  workoutName?: string | null;
  workout_name?: string | null;
  clientSessionKey?: string | null;
  client_session_key?: string | null;
}

export interface CompletionMatchInput {
  sameDaySessions: SessionCandidate[];
  targetDate: string;
  sessionAnchorIso: string;
  programId: number | null;
  workoutId?: number | null;
  workoutName?: string | null;
  clientSessionKey?: string | null;
}

export interface SessionPostMatchInput {
  candidateRows: SessionCandidate[];
  localDateStart: string;
  resolvedStartTime: string;
  validProgramId: number | null;
  workoutId?: number | null;
  workoutName?: string | null;
  clientSessionKey?: string | null;
}

export interface SessionPostMatchResult {
  action: 'update_placeholder' | 'reuse_completed' | 'create_new';
  matchedSession?: SessionCandidate;
}

const GENERIC_WORKOUT_NAMES = new Set([
  '',
  'antreman',
  'antrenman',
  'genel antrenman',
  'hızlı antrenman',
]);

export function normalizeWorkoutIdentityLabel(raw?: string | null): string {
  const normalized = String(raw || '').trim().toLowerCase();
  return GENERIC_WORKOUT_NAMES.has(normalized) ? '' : normalized;
}

export function extractSessionClientKey(s?: Partial<SessionCandidate> | null): string {
  return String(s?.clientSessionKey || s?.client_session_key || '').trim();
}

export function hasSessionDuration(s?: Partial<SessionCandidate> | null): boolean {
  return s?.duration !== null && s?.duration !== undefined && String(s.duration).trim() !== '';
}

function parseFullIsoMs(raw?: string | null): number {
  if (!raw) return NaN;
  const trimmed = String(raw).trim();
  if (!trimmed || /^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return NaN;
  const normalized = normalizeUtcTimestamp(trimmed) || trimmed;
  if (/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return NaN;
  return new Date(normalized).getTime();
}

function extractSessionAnchorMs(s: SessionCandidate, allowCreatedAtFallback: boolean): number {
  const startMs = parseFullIsoMs(s.startTime);
  if (!Number.isNaN(startMs)) return startMs;
  if (allowCreatedAtFallback) {
    return parseFullIsoMs(s.createdAt);
  }
  return NaN;
}

export function areWorkoutIdentitiesCompatible(
  candidate: Partial<SessionCandidate>,
  target: {
    programId?: number | null;
    validProgramId?: number | null;
    workoutId?: number | null;
    workoutName?: string | null;
    clientSessionKey?: string | null;
  }
): boolean {
  const cKey = extractSessionClientKey(candidate);
  const tKey = String(target.clientSessionKey || '').trim();
  if (cKey && tKey && cKey !== tKey) return false;

  const cProg = Number(candidate.programId) || 0;
  const tProg = Number(target.programId ?? target.validProgramId) || 0;
  if (cProg > 0 && tProg > 0 && cProg !== tProg) return false;

  const cWorkoutId = Number(candidate.workoutId ?? candidate.workout_id) || 0;
  const tWorkoutId = Number(target.workoutId) || 0;
  if (cWorkoutId > 0 && tWorkoutId > 0 && cWorkoutId !== tWorkoutId) return false;

  const cLabel = normalizeWorkoutIdentityLabel(candidate.workoutName ?? candidate.workout_name);
  const tLabel = normalizeWorkoutIdentityLabel(target.workoutName);
  if (cLabel && tLabel && cLabel !== tLabel) return false;

  return true;
}

export function matchCompletionTargetSession(input: CompletionMatchInput): SessionCandidate | null {
  const realSessions = (input.sameDaySessions || []).filter((s) => isRealWorkoutSession(s));
  const cleanKey = String(input.clientSessionKey || '').trim();

  if (cleanKey) {
    const exactByKey = realSessions.find((s) => extractSessionClientKey(s) === cleanKey);
    if (exactByKey) return exactByKey;
  }

  const anchorMs = parseFullIsoMs(input.sessionAnchorIso);
  const compatibleSessions = realSessions.filter((s) => areWorkoutIdentitiesCompatible(s, input));

  // 1. Prefer unfinished placeholders belonging to the same workout
  const unfinishedPlaceholders = compatibleSessions.filter((s) => !hasSessionDuration(s));
  if (unfinishedPlaceholders.length > 0) {
    if (!Number.isNaN(anchorMs)) {
      let bestPlaceholder: SessionCandidate | null = null;
      let bestDiff = Infinity;
      for (const p of unfinishedPlaceholders) {
        const pMs = extractSessionAnchorMs(p, true);
        if (Number.isNaN(pMs)) continue;
        const diff = Math.abs(pMs - anchorMs);
        if (diff <= 2 * 60 * 60 * 1000 && diff < bestDiff) {
          bestDiff = diff;
          bestPlaceholder = p;
        }
      }
      if (bestPlaceholder) return bestPlaceholder;
    }

    if (input.workoutId) {
      const byWorkoutId = unfinishedPlaceholders.find(
        (s) => Number(s.workoutId ?? s.workout_id) === Number(input.workoutId)
      );
      if (byWorkoutId) return byWorkoutId;
    }

    const normalizedTargetName = normalizeWorkoutIdentityLabel(input.workoutName);
    if (normalizedTargetName) {
      const byWorkoutName = unfinishedPlaceholders.find(
        (s) => normalizeWorkoutIdentityLabel(s.workoutName ?? s.workout_name) === normalizedTargetName
      );
      if (byWorkoutName) return byWorkoutName;
    }

    if (input.programId) {
      const byProgramId = unfinishedPlaceholders.find(
        (s) => Number(s.programId) === Number(input.programId)
      );
      if (byProgramId) return byProgramId;
    } else if (!normalizedTargetName && !input.workoutId) {
      const anonymousPlaceholder = unfinishedPlaceholders.find(
        (s) => s.programId === null && !s.workoutId && !s.workout_id
      );
      if (anonymousPlaceholder) return anonymousPlaceholder;
    }
  }

  // 2. Against already-completed sessions, only attach on exact retry timestamp (<= 10s), never across a wide 15-min window
  if (!Number.isNaN(anchorMs)) {
    let bestRetry: SessionCandidate | null = null;
    let bestDiff = Infinity;
    for (const s of compatibleSessions) {
      const sMs = parseFullIsoMs(s.startTime);
      if (Number.isNaN(sMs)) continue;
      const diff = Math.abs(sMs - anchorMs);
      if (diff <= 10 * 1000 && diff < bestDiff) {
        bestDiff = diff;
        bestRetry = s;
      }
    }
    if (bestRetry) return bestRetry;
  }

  return null;
}

export function matchWorkoutSessionCandidate(input: SessionPostMatchInput): SessionPostMatchResult {
  const realCandidates = (input.candidateRows || []).filter((s) => isRealWorkoutSession(s));
  const cleanKey = String(input.clientSessionKey || '').trim();

  if (cleanKey) {
    const exactByKey = realCandidates.find((s) => extractSessionClientKey(s) === cleanKey);
    if (exactByKey) {
      return hasSessionDuration(exactByKey)
        ? { action: 'reuse_completed', matchedSession: exactByKey }
        : { action: 'update_placeholder', matchedSession: exactByKey };
    }
  }

  const targetMs = parseFullIsoMs(input.resolvedStartTime);
  const compatibleSameDay = realCandidates.filter((s) => {
    const sd = getLocalDateString(
      normalizeUtcTimestamp(s.startTime || s.createdAt) || s.startTime || s.createdAt
    );
    if (sd !== input.localDateStart) return false;
    return areWorkoutIdentitiesCompatible(s, input);
  });

  // 1. Check unfinished placeholders created by exercise-completions prior to session completion
  const unfinishedPlaceholders = compatibleSameDay.filter((s) => !hasSessionDuration(s));
  if (unfinishedPlaceholders.length > 0) {
    if (!Number.isNaN(targetMs)) {
      let bestPlaceholder: SessionCandidate | undefined;
      let bestDiff = Infinity;
      for (const p of unfinishedPlaceholders) {
        const pMs = extractSessionAnchorMs(p, true);
        if (Number.isNaN(pMs)) continue;
        const diff = Math.abs(pMs - targetMs);
        if (diff <= 2 * 60 * 1000 && diff < bestDiff) {
          bestDiff = diff;
          bestPlaceholder = p;
        }
      }
      if (bestPlaceholder) {
        return { action: 'update_placeholder', matchedSession: bestPlaceholder };
      }
    }

    if (input.workoutId) {
      const byWorkoutId = unfinishedPlaceholders.find(
        (s) => Number(s.workoutId ?? s.workout_id) === Number(input.workoutId)
      );
      if (byWorkoutId) return { action: 'update_placeholder', matchedSession: byWorkoutId };
    }

    const normalizedTargetName = normalizeWorkoutIdentityLabel(input.workoutName);
    if (normalizedTargetName) {
      const byName = unfinishedPlaceholders.find(
        (s) => normalizeWorkoutIdentityLabel(s.workoutName ?? s.workout_name) === normalizedTargetName
      );
      if (byName) return { action: 'update_placeholder', matchedSession: byName };
    }

    if (input.validProgramId) {
      const byProg = unfinishedPlaceholders.find(
        (s) => Number(s.programId) === Number(input.validProgramId)
      );
      if (byProg) return { action: 'update_placeholder', matchedSession: byProg };
    } else if (!normalizedTargetName && !input.workoutId) {
      const anon = unfinishedPlaceholders.find(
        (s) => s.programId === null && !s.workoutId && !s.workout_id
      );
      if (anon) return { action: 'update_placeholder', matchedSession: anon };
    }
  }

  // 2. Deduplicate completed rows ONLY on tight retry timestamps (<= 10s) with identical workout identity
  if (!Number.isNaN(targetMs)) {
    let bestDuplicate: SessionCandidate | undefined;
    let bestDiff = Infinity;
    for (const s of compatibleSameDay) {
      if (!hasSessionDuration(s)) continue;
      const sMs = parseFullIsoMs(s.startTime);
      if (Number.isNaN(sMs)) continue;
      const diff = Math.abs(sMs - targetMs);
      if (diff <= 10 * 1000 && diff < bestDiff) {
        bestDiff = diff;
        bestDuplicate = s;
      }
    }
    if (bestDuplicate) {
      return { action: 'reuse_completed', matchedSession: bestDuplicate };
    }
  }

  return { action: 'create_new' };
}
