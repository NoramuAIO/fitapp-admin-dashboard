-- ============================================================
-- FitApp Faz 5: Çoklu Gün İçi Antrenman Kimliği (client_session_key, workout_id, workout_name + startTime VARCHAR(40))
-- Idempotent migration for Supabase SQL Editor.
-- ============================================================

ALTER TABLE public.workout_sessions
  ADD COLUMN IF NOT EXISTS workout_id INTEGER,
  ADD COLUMN IF NOT EXISTS workout_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS client_session_key VARCHAR(128);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'workout_sessions'
      AND column_name = 'startTime'
      AND character_maximum_length IS NOT NULL
      AND character_maximum_length < 40
  ) THEN
    ALTER TABLE public.workout_sessions
      ALTER COLUMN "startTime" TYPE VARCHAR(40);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_workout_sessions_user_client_key
  ON public.workout_sessions ("userId", client_session_key)
  WHERE client_session_key IS NOT NULL;
