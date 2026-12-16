import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchCompletionTargetSession,
  matchWorkoutSessionCandidate,
} from '../lib/sessionMatching';

test('matchCompletionTargetSession never falls back to unfinishedPlaceholders[0] across different programs or workouts', () => {
  const sameDaySessions = [
    {
      id: 101,
      programId: 4,
      workoutId: 23,
      workoutName: 'Göğüs',
      startTime: '2026-12-07',
      createdAt: '2026-12-07T08:00:00.000Z',
      duration: null,
      category: 'workout',
    },
  ];

  // Different programId
  const diffProgram = matchCompletionTargetSession({
    sameDaySessions,
    targetDate: '2026-12-07',
    sessionAnchorIso: '2026-12-07T08:10:00.000Z',
    programId: 9,
    workoutId: 31,
    workoutName: 'Bacak',
  });
  assert.equal(diffProgram, null);

  // Same programId, different workoutId & workoutName
  const diffWorkout = matchCompletionTargetSession({
    sameDaySessions,
    targetDate: '2026-12-07',
    sessionAnchorIso: '2026-12-07T08:10:00.000Z',
    programId: 4,
    workoutId: 24,
    workoutName: 'Sırt',
  });
  assert.equal(diffWorkout, null);
});

test('matchCompletionTargetSession matches exact clientSessionKey even across identical same-day workouts', () => {
  const sameDaySessions = [
    {
      id: 201,
      programId: 4,
      workoutId: 23,
      workoutName: 'Göğüs',
      clientSessionKey: 'ws_morning',
      startTime: '2026-12-07',
      createdAt: '2026-12-07T08:00:00.000Z',
      duration: '35 dk',
      category: 'workout',
    },
    {
      id: 202,
      programId: 4,
      workoutId: 23,
      workoutName: 'Göğüs',
      clientSessionKey: 'ws_evening',
      startTime: '2026-12-07',
      createdAt: '2026-12-07T18:00:00.000Z',
      duration: null,
      category: 'workout',
    },
  ];

  const matchedMorning = matchCompletionTargetSession({
    sameDaySessions,
    targetDate: '2026-12-07',
    sessionAnchorIso: '2026-12-07T08:00:00.000Z',
    programId: 4,
    workoutId: 23,
    workoutName: 'Göğüs',
    clientSessionKey: 'ws_morning',
  });
  assert.equal(matchedMorning?.id, 201);

  const matchedEvening = matchCompletionTargetSession({
    sameDaySessions,
    targetDate: '2026-12-07',
    sessionAnchorIso: '2026-12-07T18:00:00.000Z',
    programId: 4,
    workoutId: 23,
    workoutName: 'Göğüs',
    clientSessionKey: 'ws_evening',
  });
  assert.equal(matchedEvening?.id, 202);
});

test('matchCompletionTargetSession does not absorb a new workout 5 minutes later into a completed session', () => {
  const sameDaySessions = [
    {
      id: 301,
      programId: 4,
      workoutId: 23,
      workoutName: 'Göğüs',
      clientSessionKey: 'ws_first',
      startTime: '2026-12-07T10:00:00.000Z',
      createdAt: '2026-12-07T10:00:00.000Z',
      duration: '15 dk',
      category: 'workout',
    },
  ];

  const secondSessionComp = matchCompletionTargetSession({
    sameDaySessions,
    targetDate: '2026-12-07',
    sessionAnchorIso: '2026-12-07T10:05:00.000Z',
    programId: 4,
    workoutId: 23,
    workoutName: 'Göğüs',
    clientSessionKey: 'ws_second',
  });
  assert.equal(secondSessionComp, null);

  // Exact timestamp retry without clientSessionKey within 5s matches
  const retryComp = matchCompletionTargetSession({
    sameDaySessions,
    targetDate: '2026-12-07',
    sessionAnchorIso: '2026-12-07T10:00:04.000Z',
    programId: 4,
    workoutId: 23,
    workoutName: 'Göğüs',
  });
  assert.equal(retryComp?.id, 301);
});

test('matchWorkoutSessionCandidate separates distinct same-day workouts and matches clientSessionKey placeholders', () => {
  const candidates = [
    {
      id: 401,
      programId: 4,
      workoutId: 23,
      workoutName: 'Göğüs',
      clientSessionKey: 'ws_morning',
      startTime: '2026-12-07T08:00:00.000Z',
      createdAt: '2026-12-07T08:00:00.000Z',
      duration: '30 dk',
      category: 'workout',
    },
    {
      id: 402,
      programId: 4,
      workoutId: 24,
      workoutName: 'Sırt',
      clientSessionKey: 'ws_evening',
      startTime: '2026-12-07',
      createdAt: '2026-12-07T08:01:00.000Z',
      duration: null,
      category: 'workout',
    },
  ];

  // Finishing workout 24 finds its unfinished placeholder 402 via clientSessionKey
  const finishEvening = matchWorkoutSessionCandidate({
    candidateRows: candidates,
    localDateStart: '2026-12-07',
    resolvedStartTime: '2026-12-07T08:01:00.000Z',
    validProgramId: 4,
    workoutId: 24,
    workoutName: 'Sırt',
    clientSessionKey: 'ws_evening',
  });
  assert.equal(finishEvening.action, 'update_placeholder');
  assert.equal(finishEvening.matchedSession?.id, 402);

  // Starting/finishing a 3rd same-day workout 45s after 401 creates a new row instead of falsely deduping
  const quickRestart = matchWorkoutSessionCandidate({
    candidateRows: candidates,
    localDateStart: '2026-12-07',
    resolvedStartTime: '2026-12-07T08:00:45.000Z',
    validProgramId: 4,
    workoutId: 23,
    workoutName: 'Göğüs',
    clientSessionKey: 'ws_quick_restart',
  });
  assert.equal(quickRestart.action, 'create_new');

  // Exact retry with same clientSessionKey reuses completed 401
  const exactRetry = matchWorkoutSessionCandidate({
    candidateRows: candidates,
    localDateStart: '2026-12-07',
    resolvedStartTime: '2026-12-07T08:00:00.000Z',
    validProgramId: 4,
    workoutId: 23,
    workoutName: 'Göğüs',
    clientSessionKey: 'ws_morning',
  });
  assert.equal(exactRetry.action, 'reuse_completed');
  assert.equal(exactRetry.matchedSession?.id, 401);
});

test('matchWorkoutSessionCandidate does not grab another workout placeholder on legacy clients without clientSessionKey', () => {
  const candidates = [
    {
      id: 501,
      programId: 4,
      workoutId: 23,
      workoutName: 'Göğüs',
      startTime: '2026-12-07',
      createdAt: '2026-12-07T09:00:00.000Z',
      duration: null,
      category: 'workout',
    },
  ];

  const wrongWorkout = matchWorkoutSessionCandidate({
    candidateRows: candidates,
    localDateStart: '2026-12-07',
    resolvedStartTime: '2026-12-07T09:00:30.000Z',
    validProgramId: 4,
    workoutId: 24,
    workoutName: 'Sırt',
  });
  assert.equal(wrongWorkout.action, 'create_new');
});
