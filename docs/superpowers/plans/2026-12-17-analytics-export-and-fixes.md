# Analytics Detailed Export, Volume Chart Fix & Dynamic Sets/Reps Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task natively with strict RED/GREEN TDD. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver an Analytics-only detailed weight/set/RIR export with equipment & exercise filters, fix the blank `Antrenman & Hacim Aktivitesi` chart with `7d / 1m / 1y / all` granularity, and eliminate template `3 set 10 tekrar` lock-ins across both Admin Dashboard and Mobile App.

**Architecture:** Extract pure domain logic for equipment classification, RIR/machine-note parsing, CSV/TXT/JSON formatting (`admin-dashboard/lib/analyticsExport.ts`), and activity chart bucketing (`admin-dashboard/lib/fitnessCalculations.ts`) so every edge case is unit-tested before wiring `/api/analytics/export` and `AnalyticsPage.tsx`. On Mobile & Admin, remove hardcoded `10`-rep resets (`useActiveWorkout.ts`), add `+1 / -1` set adjustments in active workout & `activities.tsx`, strip recurring `[RIR: ...]` tags cleanly from notes, and add inline completion editing in Admin Panel.

**Tech Stack:** Next.js 15 App Router, TypeScript, Supabase, Lucide icons, Tailwind CSS, Node `tsx --test` (`admin-dashboard`); Expo React Native, SQLite, Jest (`mobile-app-refactor`).

**Spec:** [2026-12-17-analytics-export-and-fixes-design.md](../specs/2026-12-17-analytics-export-and-fixes-design.md)

## Global Constraints
- Export UI lives **exclusively** inside Admin `AnalyticsPage` (`/analytics`); do not duplicate export modals onto `/exercises` or other pages.
- Every completion export row must include: date/time (Europe/Istanbul), user, program/workout name, exercise, equipment category, muscle group, sets, reps (or duration if timed), weight kg, RIR, total volume kg, estimated 1RM, and clean notes.
- CSV export must use RFC-4180 escaping & formula neutralization (`formatCsvCell`) + UTF-8 BOM (`\uFEFF`) so Turkish characters open cleanly in Excel.
- No hardcoded `10` reps or locked `3` sets overriding user-entered values or Admin template edits anywhere in Mobile or Admin screens.
- Preserve all unrelated comments/docstrings and re-run full test/typecheck/lint/build verification after final edits.

## Review Focus
- Repeated `[RIR: 2] [RIR: 2] RIR: 2` notes in live `exercise_completions` must collapse to clean `RIR: 2` without leaking `[RIR: ...]` into machine notes.
- Weighted timed exercises (`sets_duration` with optional kg, e.g. weighted Dead Hang / Plank) and `bodyweight` (`weight: null`) must export with duration/Vücut Ağırlığı instead of `0 tekrar`.
- Switching `Antrenman & Hacim Aktivitesi` to `1y` or `all` must request `limit=all` / `2000` so older months don't vanish, and empty/zero days must render baseline height without `0px` Flexbox collapse.
- Mobile `useActiveWorkout` must not overwrite already-typed `repsInput` when `loadPreviousPerformance` resolves async, and must allow increasing/decreasing target sets above or below `3` (never below `currentSet`).
- Admin inline edit on `exercise_completions` (`AnalyticsPage` / `ExercisesPage`) must validate non-negative numbers/decimals (supporting Turkish `,`) and recalculate volume/PRs immediately after saving.

---

### Task 1: Pure Analytics Export Helpers + Chart Granularity (`admin-dashboard`)

**Files:**
- Create: `admin-dashboard/lib/analyticsExport.ts`
- Modify: `admin-dashboard/lib/fitnessCalculations.ts`
- Test: `admin-dashboard/__tests__/analyticsExport.test.ts`

**Interfaces:**
- Produces `classifyEquipmentType(exerciseName: string, notes?: string | null): EquipmentCategory` (`'machine' | 'dumbbell' | 'barbell' | 'cable' | 'bodyweight' | 'other'`)
- Produces `extractRirAndCleanNote(notes?: string | null, explicitRir?: string | null): { rir: string | null; cleanNote: string | null }`
- Produces `filterExportLogs(logs: DetailedExportLog[], filters: ExportFilterOptions): DetailedExportLog[]`
- Produces `formatDetailedExportTxt(logs: DetailedExportLog[], filters?: ExportFilterOptions): string`
- Produces `formatDetailedExportCsv(logs: DetailedExportLog[]): string`
- Produces `buildDetailedExportJson(logs: DetailedExportLog[], filters?: ExportFilterOptions)`
- Produces `buildActivitySeries(sessions: any[], completions: any[], range: '7d' | '1m' | '1y' | 'all', todayStr?: string): ActivityBucket[]` in `lib/fitnessCalculations.ts`

- [ ] **Step 1:** Write failing unit tests in `admin-dashboard/__tests__/analyticsExport.test.ts` covering equipment classification (`Dumbbell Pullover` -> `dumbbell`, `Incline Chest Press Machine` & `Lever Reverse T-Bar Row` & `Pec Deck Fly` -> `machine`, `Seated Cable Row` & `Triceps Push-down` -> `cable`, `Barbell Curl` -> `barbell`, `Crunches` -> `bodyweight`), `[RIR: 2] [RIR: 1] RIR: 1` + note cleaning, CSV formula escaping + UTF-8 BOM, TXT grouped report (`Dumbbell Pullover` with kg, sets, reps, RIR, volume), timed exercise export, and `buildActivitySeries` across `7d`, `1m`, `1y`, `all`.
- [ ] **Step 2:** Run `npx tsx --test __tests__/analyticsExport.test.ts` and confirm RED failure.
- [ ] **Step 3:** Implement `admin-dashboard/lib/analyticsExport.ts` and `buildActivitySeries` in `admin-dashboard/lib/fitnessCalculations.ts`.
- [ ] **Step 4:** Run `npx tsx --test __tests__/analyticsExport.test.ts` and confirm all pass (GREEN).

### Task 2: `/api/analytics/export` Route & `/analytics` Detailed Export + Fixed Chart UI (`admin-dashboard`)

**Files:**
- Create: `admin-dashboard/app/api/analytics/export/route.ts`
- Modify: `admin-dashboard/components/AnalyticsPage.tsx`
- Modify: `admin-dashboard/components/ExercisesPage.tsx`
- Modify: `admin-dashboard/components/CalendarPage.tsx`
- Modify: `admin-dashboard/components/UserDashboard.tsx`

- [ ] **Step 1:** Create `app/api/analytics/export/route.ts` (`GET`, admin-only via `requireApiAuth({ requireAdmin: true })`) fetching `exercise_completions` + `exercises` + `workout_sessions` + `program_days` + `programs` + `users`, normalizing via `lib/analyticsExport.ts` + `deduplicateCompletions`, supporting `format=json|csv|txt` and `download=1` attachment headers + JSON preview metadata (`availableExercises`, `availableMuscleGroups`, `summaryByExercise`, `logs`).
- [ ] **Step 2:** Update `components/AnalyticsPage.tsx`:
  - Expand `timeRange` to `'7d' | '1m' | '1y' | 'all'` (fetching `limit=all` on sessions/completions when `'1y'` or `'all'` is selected so full year & all-time data loads cleanly).
  - Fix `Antrenman & Hacim Aktivitesi` chart columns (`items-stretch` / `h-full` on each column container + `min-h-0 flex-1` bar track + `0px`-collapsed guard) using `buildActivitySeries` (`7d` = 7 daily bars, `1m` = 30 daily bars, `1y` = 12 monthly bars, `all` = monthly history), with in-card quick range pills (`7 Gün / 1 Ay / 1 Yıl / Tümü`) and interactive tooltips showing workouts + kg volume!
  - Add **"Detaylı Kilo Exportu"** button in Analytics header opening an interactive Export Modal: athlete selector, equipment filter (`Tümü / Sadece Makineler / Sadece Dumbbell / Barbell / Kablo / Vücut Ağırlığı`), muscle group filter, range (`7d / 1m / 1y / all / custom` start-end dates), exercise search + multi-select chips, live summary + row preview (`Tarih, Hareket, Ekipman, KG, Set × Tekrar / Süre, RIR, Hacim, Not`), and `TXT Rapor İndir`, `CSV (Excel) İndir`, `JSON İndir`.
  - Add inline edit on `Son Tamamlanan Egzersizler` rows (`sets`, `reps`, `weight`, `notes`) calling `PUT /api/exercise-completions`.
- [ ] **Step 3:** Add inline edit (`sets`, `reps`, `weight`, `notes`) to `ExercisesPage.tsx` `Geçmiş` table + optional `sets`/`reps` override when marking a day completed in `CalendarPage.tsx` (`workout-sessions` POST) + clean `total_sets` handling in `UserDashboard.tsx`.
- [ ] **Step 4:** Run `npx tsx --test`, `npx tsc --noEmit`, and `npm run build` in `admin-dashboard`.

### Task 3: Mobile `3 set 10 tekrar` & RIR Fixes (`mobile-app-refactor`)

**Files:**
- Modify: `mobile-app-refactor/hooks/useActiveWorkout.ts`
- Modify: `mobile-app-refactor/components/workout/ActiveExerciseCard.tsx`
- Modify: `mobile-app-refactor/components/workout/SetExecutionCard.tsx`
- Modify: `mobile-app-refactor/lib/db/workouts.ts`
- Modify: `mobile-app-refactor/app/(tabs)/activities.tsx`
- Create/Modify Tests: `mobile-app-refactor/__tests__/services/rirAndWorkoutSets.test.ts`

- [ ] **Step 1:** Write failing Jest tests covering:
  - stripping duplicate `[RIR: ...]` / `RIR: ...` tags from `machine_notes` when persisting/reading completions,
  - `resolveInitialRepsInput(prevPerformance, exerciseTemplate)` preferring `prevPerformance.reps` (`> 0`) instead of resetting to template `10`, and `adjustTargetSets` clamping cleanly (`>= Math.max(1, currentSet)`),
  - `updateExerciseProgressEntry` updating `completedSets`, `completedReps`, and `weight_kg` cleanly when `completedSets` changes from `3` to `4` or `2`.
- [ ] **Step 2:** Run `npx jest __tests__/services/rirAndWorkoutSets.test.ts` to verify RED failure.
- [ ] **Step 3:** Update `hooks/useActiveWorkout.ts`:
  - Sync latest workouts quietly via `fetchWorkouts` even if local SQLite already has rows so Admin `sets`/`reps` edits take effect immediately when starting a workout from Home/Calendar.
  - Initialize `repsInput` from `prevPerformance.reps` (when `prev.reps > 0`) rather than always snapping back to template `10` (preserving `touched` user edits if already typed).
  - Add `adjustExerciseTargetSets(delta: number)` + persist `customSetsMap` in `activeWorkout` + keep `sessionCompletedSetDetails` for `SetTrackerCard` display.
- [ ] **Step 4:** Update `components/workout/ActiveExerciseCard.tsx` & `SetExecutionCard.tsx`:
  - Show `- Set` / `+ Set` quick controls in `SetTrackerCard` header (clamped so completed sets can't be removed without Undo), and display each completed set's logged `kg × tekrar · RIR` inside `SetTrackerCard`.
  - Allow editing `Set Sayısı` (`editSets`) alongside `Ağırlık` and `Set Başı Tekrar` in `app/(tabs)/activities.tsx` -> `updateExerciseProgressEntry` + `PUT /api/exercise-completions`.
  - Strip `[RIR: ...]` tags cleanly in `lib/db/workouts.ts` (`saveExerciseCompletion`, `getPreviousExercisePerformance`, `setRemoteExerciseCompletions`).
- [ ] **Step 5:** Run full verification across BOTH repos (`admin-dashboard`: all tests + `tsc --noEmit` + `npm run build`; `mobile-app-refactor`: `typecheck` + full `npm test` + `npm run lint`), and commit + push `admin-dashboard` cleanly if ready.
