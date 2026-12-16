import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDurationToMinutes, evaluateKgGoalSyncUpdate } from '../lib/fitnessCalculations';
import { parseDurationToSeconds } from '../lib/exerciseTracking';
import { computeCountdownParts } from '../lib/widgetCountdown';
import { formatCsvCell, parseCsvMatrix, unescapeCsvFormulaCell } from '../lib/csv';

test('parseDurationToMinutes and parseDurationToSeconds agree on 45s vs 1s 30dk formats', () => {
  assert.equal(parseDurationToMinutes('45s'), 1);
  assert.equal(parseDurationToMinutes('1s 30dk'), 90);
  assert.equal(parseDurationToMinutes('1h 45s'), 61);

  assert.equal(parseDurationToSeconds('45s'), 45);
  assert.equal(parseDurationToSeconds('1s 30dk'), 5400);
  assert.equal(parseDurationToSeconds('1h 30m'), 5400);
});

test('computeCountdownParts parses ISO datetimes cleanly without adding multi-day offset', () => {
  const nowMs = Date.parse('2026-12-24T12:00:00Z');
  assert.deepEqual(computeCountdownParts('2026-12-25T18:00:00Z', nowMs), {
    hours: 30,
    minutes: 0,
    seconds: 0,
  });
});

test('unescapeCsvFormulaCell round-trips formula-prefixed text without altering normal apostrophes', () => {
  const csvLine = `${formatCsvCell('- Notumuz')},${formatCsvCell("O'Brien")}`;
  const [fields] = parseCsvMatrix(csvLine);
  assert.equal(unescapeCsvFormulaCell(fields[0]), '- Notumuz');
  assert.equal(unescapeCsvFormulaCell(fields[1]), "O'Brien");
});

test('evaluateKgGoalSyncUpdate handles first weigh-in baseline, target completion, and deletion revert cleanly', () => {
  const firstWeighIn = evaluateKgGoalSyncUpdate(
    { id: 1, targetValue: 75, currentValue: 0, description: 'Yaz hedefi', status: 'active' },
    85
  );
  assert.equal(firstWeighIn.status, 'active');
  assert.equal(firstWeighIn.currentValue, 85);
  assert.match(firstWeighIn.description || '', /\[START:85\]/);

  const reachedTarget = evaluateKgGoalSyncUpdate(
    { id: 1, targetValue: 75, currentValue: 85, description: firstWeighIn.description, status: 'active' },
    74.8
  );
  assert.equal(reachedTarget.status, 'completed');

  const revertedAfterDelete = evaluateKgGoalSyncUpdate(
    { id: 1, targetValue: 75, currentValue: 74.8, description: firstWeighIn.description, status: 'completed' },
    79,
    { allowRevertCompleted: true }
  );
  assert.equal(revertedAfterDelete.status, 'active');
  assert.equal(revertedAfterDelete.currentValue, 79);
});
