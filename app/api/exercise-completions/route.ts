import { supabase } from '@/lib/supabase';
import { NextResponse } from 'next/server';
import {
  encodeDurationNoteTag,
  enrichCompletionWithDuration,
  isMissingColumnError,
  stripDurationNoteTag,
} from '@/lib/exerciseApiHelpers';
import {
  getLocalDateString,
  normalizeUtcTimestamp,
} from '@/lib/fitnessCalculations';
import {
  areWorkoutIdentitiesCompatible,
  matchCompletionTargetSession,
} from '@/lib/sessionMatching';
import {
  escapeIlikePattern,
  parseLocaleDecimal,
  parsePositiveInt,
  requireApiAuth,
  resolveScopedUserId,
} from '@/lib/apiAuth';
import { extractRirAndCleanNote } from '@/lib/analyticsExport';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, no-cache, must-revalidate' };

export async function GET(request: Request) {
  const guard = await requireApiAuth(request);
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const rawUserId = searchParams.get('userId');
    const parsedUserId = rawUserId ? parsePositiveInt(rawUserId) : null;
    if (rawUserId && !parsedUserId) {
      return NextResponse.json({ error: 'Geçersiz userId' }, { status: 400 });
    }
    const scoped = resolveScopedUserId(guard.auth, parsedUserId);
    if (!scoped.ok) return scoped.response;

    const rawSessionId = searchParams.get('sessionId');
    const sessionId = rawSessionId ? parsePositiveInt(rawSessionId) : null;
    if (rawSessionId && !sessionId) {
      return NextResponse.json({ error: 'Geçersiz sessionId' }, { status: 400 });
    }

    const rawExerciseId = searchParams.get('exerciseId');
    const exerciseId = rawExerciseId ? parsePositiveInt(rawExerciseId) : null;
    if (rawExerciseId && !exerciseId) {
      return NextResponse.json({ error: 'Geçersiz exerciseId' }, { status: 400 });
    }

    const limitParam = searchParams.get('limit');
    const rawLimit = Number(limitParam);

    const buildSelect = (includeSessionIdentity: boolean) => {
      const sessionJoin = includeSessionIdentity
        ? `,
        workout_sessions (
          id,
          client_session_key,
          workout_id,
          workout_name
        )`
        : '';
      let query = supabase
        .from('exercise_completions')
        .select(`
          *,
          exercises (
            id,
            name,
            sets,
            reps,
            duration,
            tracking_type,
            duration_seconds,
            muscleGroup,
            dayId,
            programId
          ),
          users (
            id,
            name
          )${sessionJoin}
        `)
        .order('completedAt', { ascending: false });

      if (scoped.userId) {
        query = query.eq('userId', scoped.userId);
      }

      if (sessionId) {
        query = query.eq('sessionId', sessionId);
      }

      if (exerciseId) {
        query = query.eq('exerciseId', exerciseId);
      }

      if (limitParam === 'all') {
        query = query.limit(5000);
      } else if (Number.isFinite(rawLimit) && rawLimit > 0) {
        query = query.limit(Math.min(Math.floor(rawLimit), 5000));
      } else if (!sessionId && !exerciseId) {
        query = query.limit(2000);
      }
      return query;
    };

    let { data, error } = await buildSelect(true);
    if (error && isMissingColumnError(error)) {
      const fallbackRes = await buildSelect(false);
      data = fallbackRes.data;
      error = fallbackRes.error;
    }

    if (error) throw error;

    const formatted = (data || []).map((row: any) => {
      const ex = Array.isArray(row.exercises) ? row.exercises[0] : row.exercises;
      const ws = Array.isArray(row.workout_sessions) ? row.workout_sessions[0] : row.workout_sessions;
      return enrichCompletionWithDuration({
        ...row,
        exerciseName: row.exerciseName || ex?.name || null,
        programId: row.programId ?? ex?.programId ?? null,
        dayId: row.dayId ?? ex?.dayId ?? null,
        workoutId: row.workoutId ?? row.workout_id ?? ws?.workout_id ?? ex?.dayId ?? null,
        workoutName: row.workoutName ?? row.workout_name ?? ws?.workout_name ?? null,
        clientSessionKey: row.clientSessionKey ?? row.client_session_key ?? ws?.client_session_key ?? null,
        completedAt: normalizeUtcTimestamp(row.completedAt) || row.completedAt,
      });
    });

    return NextResponse.json(formatted, { headers: NO_STORE_HEADERS });
  } catch (error) {
    console.error('Error fetching exercise completions:', error);
    return NextResponse.json(
      { error: 'Failed to fetch exercise completions' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const guard = await requireApiAuth(request);
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();
    const { exerciseId, sessionId, sets, reps, weight, weight_kg, notes, machine_notes, rir } = body;
    const rawWorkoutId = parsePositiveInt(body.workoutId ?? body.workout_id);
    const rawWorkoutName =
      typeof (body.workoutName ?? body.workout_name) === 'string'
        ? String(body.workoutName ?? body.workout_name).trim().slice(0, 255) || null
        : null;
    const rawClientSessionKey =
      typeof (body.clientSessionKey ?? body.client_session_key) === 'string'
        ? String(body.clientSessionKey ?? body.client_session_key).trim().slice(0, 128) || null
        : null;

    const rawWeight = weight_kg !== undefined && weight_kg !== null ? weight_kg : weight;
    const parsedWeight =
      rawWeight !== undefined && rawWeight !== null && rawWeight !== ''
        ? parseLocaleDecimal(rawWeight)
        : null;
    if (parsedWeight !== null && parsedWeight < 0) {
      return NextResponse.json({ error: 'Ağırlık negatif olamaz' }, { status: 400 });
    }
    const finalWeight = parsedWeight;

    const rawCombinedNotes =
      typeof machine_notes === 'string' && machine_notes.trim()
        ? machine_notes.trim()
        : typeof notes === 'string' && notes.trim()
          ? notes.trim()
          : '';
    const { rir: parsedNoteRir, cleanNote: strippedNote } = extractRirAndCleanNote(
      rawCombinedNotes,
      rir !== undefined && rir !== null ? String(rir).trim() : null
    );
    const effectiveRir =
      parsedNoteRir || (rir !== undefined && rir !== null ? String(rir).trim() : '');
    const finalNotes = strippedNote
      ? effectiveRir
        ? `[RIR: ${effectiveRir}] ${strippedNote}`
        : strippedNote
      : effectiveRir
        ? `RIR: ${effectiveRir}`
        : null;

    const scoped = resolveScopedUserId(guard.auth, parsePositiveInt(body.userId));
    if (!scoped.ok) return scoped.response;
    const parsedUserId = scoped.userId;
    if (!parsedUserId) {
      return NextResponse.json(
        { error: 'Geçerli bir userId gerekli' },
        { status: 400 }
      );
    }

    const { data: uExists, error: userLookupError } = await supabase
      .from('users')
      .select('id')
      .eq('id', parsedUserId)
      .maybeSingle();

    if (userLookupError) throw userLookupError;
    if (!uExists) {
      return NextResponse.json(
        { error: 'Geçerli bir userId gerekli (kullanıcı bulunamadı)' },
        { status: 400 }
      );
    }
    const validUserId = uExists.id;

    // 2. Validate exerciseId (or resolve by exerciseName), never attach to random exercise #564
    let validExerciseId: number | null = null;
    let resolvedProgramId: number | null = body.programId ? parseInt(String(body.programId), 10) || null : null;
    const parsedExerciseId = exerciseId ? parseInt(String(exerciseId), 10) : NaN;
    if (Number.isFinite(parsedExerciseId) && parsedExerciseId > 0) {
      const { data: exExists } = await supabase
        .from('exercises')
        .select('id, programId')
        .eq('id', parsedExerciseId)
        .maybeSingle();
      if (exExists) {
        validExerciseId = exExists.id;
        if (!resolvedProgramId && exExists.programId) {
          resolvedProgramId = Number(exExists.programId);
        }
      }
    }

    if (!validExerciseId && typeof body.exerciseName === 'string' && body.exerciseName.trim()) {
      const { data: namedEx } = await supabase
        .from('exercises')
        .select('id, programId')
        .ilike('name', escapeIlikePattern(body.exerciseName.trim()))
        .limit(1)
        .maybeSingle();
      if (namedEx) {
        validExerciseId = namedEx.id;
        if (!resolvedProgramId && namedEx.programId) {
          resolvedProgramId = Number(namedEx.programId);
        }
      }
    }

    if (!validExerciseId) {
      return NextResponse.json(
        { error: 'Egzersiz bulunamadı' },
        { status: 404 }
      );
    }

    // 3. Preserve original completion & session timestamps (never silently move yesterday's completions to today)
    const normalizedCompletedInput = normalizeUtcTimestamp(body.completedAt);
    const normalizedSessionStartInput = normalizeUtcTimestamp(body.sessionStartTime);
    const completedIso =
      normalizedCompletedInput && !Number.isNaN(new Date(normalizedCompletedInput).getTime())
        ? new Date(normalizedCompletedInput).toISOString()
        : normalizedSessionStartInput && !Number.isNaN(new Date(normalizedSessionStartInput).getTime())
          ? new Date(normalizedSessionStartInput).toISOString()
          : new Date().toISOString();
    const sessionAnchorIso =
      normalizedSessionStartInput && !Number.isNaN(new Date(normalizedSessionStartInput).getTime())
        ? new Date(normalizedSessionStartInput).toISOString()
        : completedIso;
    const targetDate = getLocalDateString(sessionAnchorIso);

    let validSessionId: number | null = null;
    if (sessionId && !body.localSessionOnly) {
      const parsedSid = parseInt(String(sessionId), 10);
      if (Number.isFinite(parsedSid) && parsedSid > 0) {
        let { data: sExists, error: sLookupErr } = await supabase
          .from('workout_sessions')
          .select('id, userId, startTime, createdAt, programId, workout_id, workout_name, client_session_key')
          .eq('id', parsedSid)
          .eq('userId', validUserId)
          .maybeSingle();
        if (sLookupErr && isMissingColumnError(sLookupErr)) {
          const fallbackLookup = await supabase
            .from('workout_sessions')
            .select('id, userId, startTime, createdAt, programId')
            .eq('id', parsedSid)
            .eq('userId', validUserId)
            .maybeSingle();
          sExists = fallbackLookup.data as any;
        }
        if (sExists) {
          // Guard against offline local SQLite IDs accidentally matching an unrelated remote session on a different day/workout
          const existingDay = getLocalDateString(
            normalizeUtcTimestamp(sExists.startTime || sExists.createdAt) || sExists.startTime || sExists.createdAt
          );
          const dateOk = !body.sessionStartTime || existingDay === targetDate;
          const identityOk = areWorkoutIdentitiesCompatible(sExists, {
            programId: resolvedProgramId,
            workoutId: rawWorkoutId,
            workoutName: rawWorkoutName,
            clientSessionKey: rawClientSessionKey,
          });
          if (dateOk && identityOk) {
            validSessionId = sExists.id;
          }
        }
      }
    }

    if (!validSessionId) {
      let { data: userSessions, error: sessListErr } = await supabase
        .from('workout_sessions')
        .select('id, userId, startTime, duration, createdAt, category, programId, workout_id, workout_name, client_session_key')
        .eq('userId', validUserId)
        .order('createdAt', { ascending: false })
        .limit(40);
      if (sessListErr && isMissingColumnError(sessListErr)) {
        const fallbackList = await supabase
          .from('workout_sessions')
          .select('id, userId, startTime, duration, createdAt, category, programId')
          .eq('userId', validUserId)
          .order('createdAt', { ascending: false })
          .limit(40);
        userSessions = fallbackList.data as any;
      }

      if (rawClientSessionKey) {
        const { data: keyMatch, error: keyMatchErr } = await supabase
          .from('workout_sessions')
          .select('id')
          .eq('userId', validUserId)
          .eq('client_session_key', rawClientSessionKey)
          .maybeSingle();
        if (!keyMatchErr && keyMatch?.id) {
          validSessionId = keyMatch.id;
        }
      }

      if (!validSessionId) {
        const sameDaySessions = (userSessions || []).filter((s: any) => {
          const sd = getLocalDateString(
            normalizeUtcTimestamp(s.startTime || s.createdAt) || s.startTime || s.createdAt
          );
          return sd === targetDate;
        });

        const matchedSession = matchCompletionTargetSession({
          sameDaySessions,
          targetDate,
          sessionAnchorIso,
          programId: resolvedProgramId,
          workoutId: rawWorkoutId,
          workoutName: rawWorkoutName,
          clientSessionKey: rawClientSessionKey,
        });

        if (matchedSession) {
          validSessionId = matchedSession.id;
        } else {
          const buildSessionPayload = (startTimeValue: string, includeMeta: boolean): Record<string, any> => {
            const payload: Record<string, any> = {
              userId: validUserId,
              programId: resolvedProgramId,
              startTime: startTimeValue,
              category: 'workout',
              createdAt: sessionAnchorIso,
            };
            if (includeMeta) {
              if (rawWorkoutId) payload.workout_id = rawWorkoutId;
              if (rawWorkoutName) payload.workout_name = rawWorkoutName;
              if (rawClientSessionKey) payload.client_session_key = rawClientSessionKey;
            }
            return payload;
          };

          let includeMeta = true;
          let startVal = sessionAnchorIso;
          let { data: createdSession, error: createSessionErr } = await supabase
            .from('workout_sessions')
            .insert([buildSessionPayload(startVal, includeMeta)])
            .select('id')
            .single();

          for (let attempt = 0; attempt < 2 && createSessionErr; attempt++) {
            if (createSessionErr.code === '22001' && startVal !== targetDate) {
              startVal = targetDate;
            } else if (includeMeta && isMissingColumnError(createSessionErr)) {
              includeMeta = false;
            } else {
              break;
            }
            const retryRes = await supabase
              .from('workout_sessions')
              .insert([buildSessionPayload(startVal, includeMeta)])
              .select('id')
              .single();
            createdSession = retryRes.data;
            createSessionErr = retryRes.error;
          }

          if (createSessionErr?.code === '23505' && rawClientSessionKey) {
            const { data: raced } = await supabase
              .from('workout_sessions')
              .select('id')
              .eq('userId', validUserId)
              .eq('client_session_key', rawClientSessionKey)
              .maybeSingle();
            if (raced?.id) {
              createdSession = raced as any;
              createSessionErr = null;
            }
          }

          if (createSessionErr) throw createSessionErr;
          validSessionId = createdSession?.id ?? null;
        }
      }
    }

    const safeSets =
      sets !== undefined && sets !== null && sets !== ''
        ? Math.max(0, parseInt(String(sets), 10) || 0)
        : 1;
    const safeReps =
      reps !== undefined && reps !== null && reps !== ''
        ? Math.max(0, parseInt(String(reps), 10) || 0)
        : 0;

    const rawPostDuration =
      body.durationSeconds !== undefined
        ? body.durationSeconds
        : body.duration_seconds !== undefined
          ? body.duration_seconds
          : undefined;
    const durationSecondsVal =
      rawPostDuration !== undefined && rawPostDuration !== null && rawPostDuration !== ''
        ? Math.max(0, Math.round(Number(rawPostDuration) || 0))
        : null;
    const safeDurationSec =
      durationSecondsVal && durationSecondsVal > 0 ? durationSecondsVal : null;
    const cleanFinalNotes = stripDurationNoteTag(finalNotes || '') || null;

    // Prevent duplicate completion rows for the same (userId, sessionId, exerciseId) on retries or Undo+re-complete
    if (validSessionId && validExerciseId) {
      const { data: existingRows, error: existingErr } = await supabase
        .from('exercise_completions')
        .select('id')
        .eq('userId', validUserId)
        .eq('sessionId', validSessionId)
        .eq('exerciseId', validExerciseId)
        .order('id', { ascending: true });

      if (existingErr) throw existingErr;

      if (existingRows && existingRows.length > 0) {
        const primaryId = existingRows[0].id;
        const extraIds = existingRows.slice(1).map((r: any) => r.id);

        const updatePayload: Record<string, any> = {
          sets: safeSets,
          reps: safeReps,
          weight: finalWeight,
          duration_seconds: safeDurationSec,
          notes: cleanFinalNotes,
          completedAt: completedIso,
        };
        let { data: updated, error: updateErr } = await supabase
          .from('exercise_completions')
          .update(updatePayload)
          .eq('id', primaryId)
          .eq('userId', validUserId)
          .select()
          .single();

        if (updateErr && isMissingColumnError(updateErr)) {
          const { duration_seconds: _ds, ...legacyUpdatePayload } = updatePayload;
          if (safeDurationSec) {
            legacyUpdatePayload.notes = encodeDurationNoteTag(safeDurationSec, cleanFinalNotes);
          }
          const fallbackUpd = await supabase
            .from('exercise_completions')
            .update(legacyUpdatePayload)
            .eq('id', primaryId)
            .eq('userId', validUserId)
            .select()
            .single();
          updated = fallbackUpd.data;
          updateErr = fallbackUpd.error;
        }

        if (updateErr) throw updateErr;

        if (extraIds.length > 0) {
          await supabase
            .from('exercise_completions')
            .delete()
            .in('id', extraIds)
            .eq('userId', validUserId);
        }

        return NextResponse.json(
          enrichCompletionWithDuration({
            ...updated,
            completedAt: normalizeUtcTimestamp(updated?.completedAt) || updated?.completedAt,
          }),
          { status: 200, headers: NO_STORE_HEADERS }
        );
      }
    }

    const insertPayload: Record<string, any> = {
      userId: validUserId,
      exerciseId: validExerciseId,
      sessionId: validSessionId,
      sets: safeSets,
      reps: safeReps,
      weight: finalWeight,
      duration_seconds: safeDurationSec,
      notes: cleanFinalNotes,
      completedAt: completedIso,
    };

    let { data, error } = await supabase
      .from('exercise_completions')
      .insert([insertPayload])
      .select()
      .single();

    if (error && isMissingColumnError(error)) {
      const { duration_seconds: _ds, ...legacyInsertPayload } = insertPayload;
      if (safeDurationSec) {
        legacyInsertPayload.notes = encodeDurationNoteTag(safeDurationSec, cleanFinalNotes);
      }
      const fallbackIns = await supabase
        .from('exercise_completions')
        .insert([legacyInsertPayload])
        .select()
        .single();
      data = fallbackIns.data;
      error = fallbackIns.error;
    }

    if (error) {
      console.error('Supabase error inserting exercise_completions:', error);
      throw error;
    }

    return NextResponse.json(
      enrichCompletionWithDuration({
        ...data,
        completedAt: normalizeUtcTimestamp(data?.completedAt) || data?.completedAt,
      }),
      { status: 201, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error('Error saving exercise completion:', error);
    return NextResponse.json(
      { error: 'Failed to save exercise completion' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function PUT(request: Request) {
  const guard = await requireApiAuth(request);
  if (!guard.ok) return guard.response;

  try {
    const body = await request.json();
    const completionId = parsePositiveInt(body.id);
    let parsedSessionId = parsePositiveInt(body.sessionId);
    let parsedExerciseId = parsePositiveInt(body.exerciseId);
    const rawClientSessionKey =
      typeof (body.clientSessionKey ?? body.client_session_key) === 'string'
        ? String(body.clientSessionKey ?? body.client_session_key).trim().slice(0, 128) || null
        : null;
    const rawExerciseName = typeof body.exerciseName === 'string' ? body.exerciseName.trim() : '';
    const scoped = resolveScopedUserId(guard.auth, parsePositiveInt(body.userId));
    if (!scoped.ok) return scoped.response;

    if (!parsedExerciseId && rawExerciseName) {
      const { data: namedEx } = await supabase
        .from('exercises')
        .select('id')
        .ilike('name', escapeIlikePattern(rawExerciseName))
        .limit(1)
        .maybeSingle();
      if (namedEx?.id) {
        parsedExerciseId = Number(namedEx.id);
      }
    }

    const resolveSessionIdByClientKey = async (): Promise<number | null> => {
      if (!rawClientSessionKey) return null;
      let sQuery = supabase
        .from('workout_sessions')
        .select('id')
        .eq('client_session_key', rawClientSessionKey);
      if (!guard.auth.isAdmin && guard.auth.userId) {
        sQuery = sQuery.eq('userId', guard.auth.userId);
      } else if (scoped.userId) {
        sQuery = sQuery.eq('userId', scoped.userId);
      }
      const { data: matchedRow, error: matchErr } = await sQuery.maybeSingle();
      if (matchErr || !matchedRow?.id) return null;
      return Number(matchedRow.id);
    };

    const parsedSets = body.sets !== undefined ? Math.max(0, Math.round(parseLocaleDecimal(body.sets) ?? 0)) : undefined;
    const parsedReps = body.reps !== undefined ? Math.max(0, Math.round(parseLocaleDecimal(body.reps) ?? 0)) : undefined;
    const rawWeight = body.weight_kg !== undefined ? body.weight_kg : body.weight;
    const rawParsedWeight =
      rawWeight !== undefined
        ? rawWeight === null || rawWeight === ''
          ? null
          : parseLocaleDecimal(rawWeight)
        : undefined;

    if (rawParsedWeight !== undefined && rawParsedWeight !== null && rawParsedWeight < 0) {
      return NextResponse.json({ error: 'Ağırlık negatif olamaz' }, { status: 400 });
    }
    const parsedWeight =
      rawParsedWeight === undefined
        ? undefined
        : rawParsedWeight !== null && rawParsedWeight > 0
          ? rawParsedWeight
          : null;

    const updateFields: Record<string, any> = {};
    if (parsedSets !== undefined) updateFields.sets = parsedSets;
    if (parsedReps !== undefined) updateFields.reps = parsedReps;
    if (parsedWeight !== undefined) updateFields.weight = parsedWeight;
    const rawPutDuration =
      body.durationSeconds !== undefined
        ? body.durationSeconds
        : body.duration_seconds !== undefined
          ? body.duration_seconds
          : undefined;
    const parsedPutDuration =
      rawPutDuration !== undefined && rawPutDuration !== null && rawPutDuration !== ''
        ? Math.max(0, Math.round(Number(rawPutDuration) || 0))
        : undefined;
    if (parsedPutDuration !== undefined) {
      updateFields.duration_seconds = parsedPutDuration > 0 ? parsedPutDuration : null;
    }
    if (body.notes !== undefined) {
      const cleaned = stripDurationNoteTag(body.notes ? String(body.notes) : '');
      updateFields.notes = cleaned || null;
    }

    if (Object.keys(updateFields).length === 0) {
      return NextResponse.json({ error: 'Güncellenecek alan gerekli' }, { status: 400 });
    }

    if (rawClientSessionKey) {
      const resolvedByKey = await resolveSessionIdByClientKey();
      if (resolvedByKey) {
        parsedSessionId = resolvedByKey;
      }
    }

    const runCompletionUpdate = async (fields: Record<string, any>, targetSessionId = parsedSessionId) => {
      let query = supabase.from('exercise_completions').update(fields);
      if (completionId) {
        query = query.eq('id', completionId);
      } else if (targetSessionId && parsedExerciseId) {
        query = query.eq('sessionId', targetSessionId).eq('exerciseId', parsedExerciseId);
      } else {
        return { data: null, error: null, invalidKeys: true as const };
      }

      if (!guard.auth.isAdmin && guard.auth.userId) {
        query = query.eq('userId', guard.auth.userId);
      } else if (scoped.userId) {
        query = query.eq('userId', scoped.userId);
      }

      const res = await query.select();
      return { data: res.data, error: res.error, invalidKeys: false as const };
    };

    let initialUpdate = await runCompletionUpdate(updateFields);
    if (!completionId && parsedExerciseId && rawClientSessionKey && (!initialUpdate.data || initialUpdate.data.length === 0) && !initialUpdate.error) {
      const keyResolvedSid = await resolveSessionIdByClientKey();
      if (keyResolvedSid && keyResolvedSid !== parsedSessionId) {
        parsedSessionId = keyResolvedSid;
        initialUpdate = await runCompletionUpdate(updateFields, keyResolvedSid);
      }
    }
    if (initialUpdate.invalidKeys) {
      return NextResponse.json(
        { error: 'id veya sessionId+exerciseId gereklidir' },
        { status: 400 }
      );
    }

    let { data, error } = initialUpdate;
    if (error && isMissingColumnError(error) && 'duration_seconds' in updateFields) {
      const { duration_seconds, ...legacyFields } = updateFields;
      if (duration_seconds) {
        let baseNotes =
          legacyFields.notes !== undefined
            ? String(legacyFields.notes || '')
            : body.notes !== undefined
              ? String(body.notes || '')
              : '';
        if (legacyFields.notes === undefined && body.notes === undefined) {
          let noteQuery = supabase.from('exercise_completions').select('notes');
          if (completionId) {
            noteQuery = noteQuery.eq('id', completionId);
          } else if (parsedSessionId && parsedExerciseId) {
            noteQuery = noteQuery.eq('sessionId', parsedSessionId).eq('exerciseId', parsedExerciseId);
          }
          const { data: existingNoteRows } = await noteQuery.limit(1);
          baseNotes = String(existingNoteRows?.[0]?.notes || '');
        }
        legacyFields.notes = encodeDurationNoteTag(duration_seconds, baseNotes);
      }
      const fallbackUpdate = await runCompletionUpdate(legacyFields);
      data = fallbackUpdate.data;
      error = fallbackUpdate.error;
    }

    if (error) throw error;
    if (!data || data.length === 0) {
      return NextResponse.json({ error: 'Kayıt bulunamadı' }, { status: 404 });
    }

    return NextResponse.json(
      data.map((row: any) =>
        enrichCompletionWithDuration({
          ...row,
          completedAt: normalizeUtcTimestamp(row.completedAt) || row.completedAt,
        })
      ),
      { headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error('Error updating exercise completion:', error);
    return NextResponse.json(
      { error: 'Failed to update exercise completion' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}

export async function DELETE(request: Request) {
  const guard = await requireApiAuth(request);
  if (!guard.ok) return guard.response;

  try {
    const { searchParams } = new URL(request.url);
    const rawId = searchParams.get('id');
    const completionId = rawId ? parsePositiveInt(rawId) : null;
    if (rawId && !completionId) {
      return NextResponse.json({ error: 'Geçersiz id' }, { status: 400 });
    }

    const rawSessionId = searchParams.get('sessionId');
    const parsedSessionId = rawSessionId ? parsePositiveInt(rawSessionId) : null;
    if (rawSessionId && !parsedSessionId) {
      return NextResponse.json({ error: 'Geçersiz sessionId' }, { status: 400 });
    }

    const rawExerciseId = searchParams.get('exerciseId');
    let parsedExerciseId = rawExerciseId ? parsePositiveInt(rawExerciseId) : null;
    if (rawExerciseId && !parsedExerciseId) {
      return NextResponse.json({ error: 'Geçersiz exerciseId' }, { status: 400 });
    }

    const rawUserId = searchParams.get('userId');
    const parsedUserId = rawUserId ? parsePositiveInt(rawUserId) : null;
    if (rawUserId && !parsedUserId) {
      return NextResponse.json({ error: 'Geçersiz userId' }, { status: 400 });
    }

    const scoped = resolveScopedUserId(guard.auth, parsedUserId);
    if (!scoped.ok) return scoped.response;

    const exerciseNameParam = searchParams.get('exerciseName')?.trim();
    if (!parsedExerciseId && exerciseNameParam) {
      const { data: namedEx } = await supabase
        .from('exercises')
        .select('id')
        .ilike('name', escapeIlikePattern(exerciseNameParam))
        .limit(1)
        .maybeSingle();
      if (namedEx?.id) {
        parsedExerciseId = Number(namedEx.id);
      }
    }

    if (!completionId && !(parsedSessionId && parsedExerciseId)) {
      if (parsedSessionId && exerciseNameParam && !parsedExerciseId) {
        return NextResponse.json(
          { deleted: true, count: 0 },
          { status: 200, headers: NO_STORE_HEADERS }
        );
      }
      return NextResponse.json(
        { error: 'id veya sessionId+exerciseId gereklidir' },
        { status: 400 }
      );
    }

    let deleteQuery = supabase.from('exercise_completions').delete();
    if (completionId) {
      deleteQuery = deleteQuery.eq('id', completionId);
    } else if (parsedSessionId && parsedExerciseId) {
      deleteQuery = deleteQuery.eq('sessionId', parsedSessionId).eq('exerciseId', parsedExerciseId);
    }

    if (!guard.auth.isAdmin && guard.auth.userId) {
      deleteQuery = deleteQuery.eq('userId', guard.auth.userId);
    } else if (scoped.userId) {
      deleteQuery = deleteQuery.eq('userId', scoped.userId);
    }

    const { data, error } = await deleteQuery.select('id');
    if (error) throw error;

    return NextResponse.json(
      { deleted: true, count: data?.length ?? 0 },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  } catch (error) {
    console.error('Error deleting exercise completion:', error);
    return NextResponse.json(
      { error: 'Failed to delete exercise completion' },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }
}
