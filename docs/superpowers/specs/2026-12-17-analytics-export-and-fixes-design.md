# Analytics Detailed Weight Export, Activity Chart Fix & `3x10` Fixes Design

## Intent
Provide detailed, filterable weight/set/RIR export strictly inside the Admin **Analizler** (`/analytics`) page, fix the broken empty `Antrenman & Hacim Aktivitesi` chart with `7d / 1m / 1y / all` granularity, and eliminate hardcoded/stale `3 set 10 tekrar` lock-ins across both Admin Dashboard and Mobile App.

## Approaches Considered
- **Approach A (Chosen):** Dedicated server-side `/api/analytics/export` endpoint joining `exercise_completions`, `workout_sessions`, `exercises`, `program_days`, `programs`, and `users` + interactive preview & export modal solely inside `AnalyticsPage.tsx` (TXT Report, CSV, JSON). Avoids hitting the default `limit=2000` cap and resolves workout/program names and equipment classes accurately across all time.
- **Approach B (Rejected):** Export purely from client-side `AnalyticsPage` state. Drops program/workout day context and truncates when `all` exceeds page payload or lacks full metadata.

## Scope & Decisions
1. **Analytics-Only Detailed Export (`admin-dashboard`):**
   - Pure helper module `lib/analyticsExport.ts`:
     - Equipment classifier: `machine` (`Machine`, `Lever`, `Pec Deck`, `Pulldown`, `Leg Press`, `Leg Curl`, `Leg Extension`, `Hip Abduction`, `Hack Squat`, `Smith`, `Calf`), `dumbbell` (`Dumbbell`, `Dambıl`), `barbell` (`Barbell`, `EZ Bar`, `T-Bar`, `Trap Bar`, `Deadlift`, `Bench Press` without dumbbell/machine), `cable` (`Cable`, `Push-down`, `Pushdown`, `Crossover`, `Face Pull`), `bodyweight` (or weighted bodyweight without gym implement keywords), and `all` / `other`.
     - RIR & clean note parser (`extractRirLabelAndCleanNote`): parses trailing/latest `RIR: X` + `[RIR: X]` tags from `notes`, deduplicating repeated tags (`[RIR: 2] [RIR: 2] RIR: 2` -> `2`, or distinct progression `2 → 1`) while stripping internal `[Süre: ...]` and `[RIR: ...]` tokens from `cleanNote`.
     - Supports filtering by: `userId`, `equipment` (`all`, `machine`, `dumbbell`, `barbell`, `cable`, `bodyweight`), `muscleGroup`, `exerciseIds` / `search`, `range` (`7d`, `1m`, `1y`, `all`, `custom`), `startDate`, `endDate`.
     - Output builders: `formatDetailedReportTxt` (grouped per exercise with date, workout, weight kg, sets × reps or timed duration, RIR, volume, est. 1RM, machine notes + summary header), `formatDetailedCsv` (UTF-8 BOM + escaped cells with full columns), and `buildDetailedJsonExport`.
   - API route `app/api/analytics/export/route.ts` (admin auth guarded via `requireApiAuth({ requireAdmin: true })`) returning JSON preview payload or attachment downloads (`csv`, `txt`, `json`).
   - UI inside `components/AnalyticsPage.tsx` ONLY: modal triggered by **"Detaylı Kilo Exportu"** button with multi-filter bar, exercise multi-select checkboxes, live row/summary preview, and `TXT Rapor`, `CSV`, `JSON` download buttons.
2. **`Antrenman & Hacim Aktivitesi` Chart (`AnalyticsPage.tsx` + pure helper in `lib/fitnessCalculations.ts`):**
   - Fix Flexbox height bug: add `h-full` to each column wrapper (`items-stretch` / `h-full`) so bar tracks resolve real pixel heights inside `h-48`.
   - Add time ranges `7d` (7 days), `1m` (30 days), `1y` (12 Istanbul months), `all` (monthly buckets across all history) both in top `timeRange` selector (`7d`, `1m`, `1y`, `all`) and in-card switcher, fetching `limit=all` on `exercise-completions` and `workout-sessions` when `1y`/`all` is active.
3. **`3 set 10 tekrar` & RIR Fixes (`admin-dashboard` + `mobile-app-refactor`):**
   - **Mobile:**
     - `hooks/useActiveWorkout.ts`: background-refresh workouts via `fetchWorkouts` even when SQLite already has exercises so Admin set/rep edits propagate immediately; pre-fill `repsInput` with `prevPerformance.reps` when available (> 0) instead of always resetting to template `10`; add `adjustExerciseTargetSets(delta)` (`+1 Set` / `-1 Set` down to `Math.max(1, currentSet)`) + persist `customSetsMap` in `@activeWorkout` so athletes can perform any number of sets cleanly; record per-set log snapshots into `SetTrackerCard` so completed sets show actual `kg × tekrar` instead of generic `"Tamamlandı"`.
     - `lib/db/workouts.ts`: strip `[RIR: ...]` and `RIR: ...` tags from `machine_notes` when persisting/reading `exercise_progress` (`setRemoteExerciseCompletions`, `saveExerciseCompletion`, `getPreviousExercisePerformance`), preventing `[RIR: 2] [RIR: 2] RIR: 2` duplication; add `completedSets` support in `updateExerciseProgressEntry`; ensure `workout_sessions.total_sets` / `completedSets` stays accurate.
     - `app/(tabs)/activities.tsx`: add **Set Sayısı** (`editSets`) input to the exercise edit form alongside `Ağırlık` and `Set Başı Tekrar`, syncing `sets` + `reps` to `PUT /api/exercise-completions`.
   - **Admin:**
     - `AnalyticsPage.tsx` (`Son Tamamlanan Egzersizler`) & `ExercisesPage.tsx` (`Geçmiş` modal): add inline edit (`sets`, `reps`, `weight`, `rir`/`notes`) using `PUT /api/exercise-completions` so admins can adjust any `3×10` completion directly.
     - `CalendarPage.tsx` (`Tamamlandı İşaretle`): allow optional quick override of sets/reps/duration when marking a day completed (or clear feedback that default uses template values, with editable fields right in the modal or inline confirm).
     - `UserDashboard.tsx`: avoid fallback `: 3` when completions have `sets` by prioritizing `session.total_sets`.
