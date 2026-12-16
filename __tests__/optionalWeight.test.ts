import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDurationPRs } from '../lib/fitnessCalculations';

test('calculateDurationPRs preserves maxWeight on weighted sets_duration completions', () => {
  const prs = calculateDurationPRs([
    {
      id: 1,
      exerciseId: 1449,
      sets: 3,
      reps: 0,
      weight: 20,
      durationSeconds: 180,
      completedAt: '2026-12-08T10:00:00Z',
      exercises: { id: 1449, name: 'Dead Hang', tracking_type: 'sets_duration' },
    },
  ]);

  assert.equal(prs.length, 1);
  assert.equal((prs[0] as any).maxWeight, 20);
});
