'use client'

import { useCallback, useEffect, useState } from 'react'
import { Download, Upload, Plus, CheckCircle2 } from 'lucide-react'
import AddProgramModal from './programs/AddProgramModal'
import ExerciseSelectorModal, { Exercise, Program } from './programs/ExerciseSelectorModal'
import ImportModal from './programs/ImportModal'
import ProgramItem from './programs/ProgramItem'
import { useConfirm } from '@/components/ConfirmModal'
import { apiFetch, invalidateApiCache } from '@/lib/clientCache'
import { getStoredSelectedUserId, subscribeUserSelected } from '@/lib/userSelection'

export default function ProgramList() {
  const { confirm } = useConfirm()
  const [programs, setPrograms] = useState<Program[]>([])
  const [loading, setLoading] = useState(true)
  const [users, setUsers] = useState<any[]>([])
  const [allExercises, setAllExercises] = useState<Exercise[]>([])
  const [collapsedPrograms, setCollapsedPrograms] = useState<Set<number>>(new Set())
  const [successMsg, setSuccessMsg] = useState<string | null>(null)

  // Modals state
  const [showAddProgram, setShowAddProgram] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  const [showExerciseSelector, setShowExerciseSelector] = useState(false)

  // Selection state
  const [selectedProgramId, setSelectedProgramId] = useState<number | null>(null)
  const [selectedWorkoutId, setSelectedWorkoutId] = useState<number | null>(null)

  // Drag state - Programs
  const [draggedProgram, setDraggedProgram] = useState<number | null>(null)
  const [dragOverProgram, setDragOverProgram] = useState<number | null>(null)

  const fetchUsers = useCallback(async () => {
    try {
      const response = await apiFetch('/api/users?lite=1')
      if (!response.ok) return
      const data = await response.json()
      setUsers(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Error fetching users:', error)
    }
  }, [])

  const fetchPrograms = useCallback(async (forceRefresh = false) => {
    try {
      const selectedUserId = getStoredSelectedUserId()
      const queryParams = selectedUserId ? `?userId=${selectedUserId}` : ''
      
      // Fetch programs and all workouts in parallel (eliminates N+1 workout requests)
      const [programsResponse, workoutsResponse] = await Promise.all([
        apiFetch(`/api/programs${queryParams}`, { forceRefresh }),
        apiFetch('/api/workouts', { forceRefresh }),
      ])
      const [programsData, allWorkoutsData] = await Promise.all([
        programsResponse.ok ? programsResponse.json() : [],
        workoutsResponse.ok ? workoutsResponse.json() : [],
      ])

      const pList = Array.isArray(programsData) ? programsData : []
      const wList = Array.isArray(allWorkoutsData) ? allWorkoutsData : []

      const workoutsByProgram = new Map<number, any[]>()
      for (const workout of wList) {
        const pid = Number(workout.programId)
        if (!workoutsByProgram.has(pid)) workoutsByProgram.set(pid, [])
        workoutsByProgram.get(pid)!.push(workout)
      }

      const programsWithWorkouts = pList.map((program: Program) => ({
        ...program,
        workouts: workoutsByProgram.get(Number(program.id)) || [],
      }))

      setPrograms(programsWithWorkouts)
    } catch (error) {
      console.error('Error fetching programs:', error)
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchAllExercises = useCallback(async (forceRefresh = false) => {
    try {
      const response = await apiFetch('/api/exercises', { forceRefresh })
      if (!response.ok) return
      const data = await response.json()
      setAllExercises(Array.isArray(data) ? data : [])
    } catch (error) {
      console.error('Error fetching exercises:', error)
    }
  }, [])

  useEffect(() => {
    fetchPrograms()
    fetchAllExercises()
    fetchUsers()
    const unsubscribeUser = subscribeUserSelected(() => {
      fetchPrograms(true)
    })
    const onRefresh = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      fetchPrograms(true)
    }
    window.addEventListener('focus', onRefresh)
    document.addEventListener('visibilitychange', onRefresh)
    return () => {
      unsubscribeUser()
      window.removeEventListener('focus', onRefresh)
      document.removeEventListener('visibilitychange', onRefresh)
    }
  }, [fetchPrograms, fetchAllExercises, fetchUsers])

  // --- Program Delete (Optimistic UI + Safe Cascade) ---
  const handleDeleteProgram = async (id: number) => {
    const ok = await confirm({
      title: 'Programı Sil',
      message: 'Bu programı ve içindeki tüm antrenman günlerini silmek istediğinizden emin misiniz? Bu işlem geri alınamaz.',
      confirmText: 'Evet, Programı Sil',
    });
    if (!ok) return;

    const numericId = Number(id)
    // Instant optimistic removal from UI
    setPrograms((prev) => prev.filter((p) => Number(p.id) !== numericId))

    try {
      let response = await apiFetch(`/api/programs/${numericId}`, { method: 'DELETE' })
      if (!response.ok) {
        response = await apiFetch('/api/programs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', id: numericId }),
        })
      }
      if (!response.ok) {
        throw new Error('Program silinemedi')
      }
      setSuccessMsg('Antrenman programı başarıyla silindi!')
      setTimeout(() => setSuccessMsg(null), 3000)
    } catch (error) {
      console.error('Error deleting program:', error)
      fetchPrograms()
    }
  }

  // --- Workout Delete (Optimistic UI + Safe Cascade) ---
  const handleDeleteWorkout = async (workoutId: number) => {
    const ok = await confirm({
      title: 'Antrenman Gününü Sil',
      message: 'Bu antrenman gününü ve içindeki tüm egzersizleri silmek istediğinizden emin misiniz?',
      confirmText: 'Evet, Günü Sil',
    });
    if (!ok) return;

    const numericId = Number(workoutId)
    // Instant optimistic removal from UI
    setPrograms((prev) =>
      prev.map((p) => ({
        ...p,
        workouts: (p.workouts || []).filter((w) => Number(w.id) !== numericId),
      }))
    )

    try {
      let response = await apiFetch(`/api/workouts?id=${numericId}`, { method: 'DELETE' })
      if (!response.ok) {
        response = await apiFetch('/api/workouts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', id: numericId }),
        })
      }
      if (!response.ok) {
        throw new Error('Antrenman günü silinemedi')
      }
      setSuccessMsg('Antrenman günü başarıyla silindi!')
      setTimeout(() => setSuccessMsg(null), 3000)
    } catch (error) {
      console.error('Error deleting workout:', error)
      fetchPrograms()
    }
  }

  // --- Exercise Delete (Optimistic UI) ---
  const handleDeleteExercise = async (workoutId: number, exerciseId: number) => {
    const ok = await confirm({
      title: 'Egzersiz Hareketini Sil',
      message: 'Bu hareketi antrenman programından kaldırmak istediğinizden emin misiniz?',
      confirmText: 'Evet, Hareketi Sil',
    });
    if (!ok) return;

    const wId = Number(workoutId)
    const exId = Number(exerciseId)
    // Instant optimistic removal from UI
    setPrograms((prev) =>
      prev.map((p) => ({
        ...p,
        workouts: (p.workouts || []).map((w) => {
          if (Number(w.id) !== wId) return w
          return {
            ...w,
            exercises: (w.exercises || []).filter((e) => Number(e.id) !== exId),
          }
        }),
      }))
    )

    try {
      let response = await apiFetch(`/api/exercises/${exId}`, { method: 'DELETE' })
      if (!response.ok) {
        response = await apiFetch(`/api/exercises/${exId}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete' }),
        })
      }
      if (!response.ok) {
        throw new Error('Hareket silinemedi')
      }
      setSuccessMsg('Egzersiz hareketi başarıyla silindi!')
      setTimeout(() => setSuccessMsg(null), 3000)
    } catch (error) {
      console.error('Error deleting exercise:', error)
      fetchPrograms()
    }
  }

  const handleExport = async (format: 'json' | 'csv', type: 'all' | 'programs' | 'exercises' | 'workouts') => {
    try {
      const response = await apiFetch(`/api/export?format=${format}&type=${type}`, {
        forceRefresh: true,
      })
      if (!response.ok) {
        const err = await response.json().catch(() => ({}))
        alert(err.error || `Dışa aktarma başarısız (${response.status})`)
        return
      }
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `fitness-data-${Date.now()}.${format}`
      document.body.appendChild(a)
      a.click()
      window.URL.revokeObjectURL(url)
      document.body.removeChild(a)
    } catch (error) {
      console.error('Export error:', error)
      alert('Dışa aktarma başarısız oldu')
    }
  }

  // --- Program Drag & Drop ---
  const handleProgramDragStart = (programId: number) => {
    setDraggedProgram(programId)
  }

  const handleProgramDragOver = (e: React.DragEvent, programId: number) => {
    e.preventDefault()
    setDragOverProgram(programId)
  }

  const handleProgramDragEnd = () => {
    setDraggedProgram(null)
    setDragOverProgram(null)
  }

  const handleProgramDrop = async (e: React.DragEvent, targetProgramId: number) => {
    e.preventDefault()

    if (!draggedProgram) return
    if (draggedProgram === targetProgramId) return

    const draggedIndex = programs.findIndex((p) => p.id === draggedProgram)
    const targetIndex = programs.findIndex((p) => p.id === targetProgramId)

    if (draggedIndex === -1 || targetIndex === -1) return

    const newPrograms = [...programs]
    const [removed] = newPrograms.splice(draggedIndex, 1)
    newPrograms.splice(targetIndex, 0, removed)

    setPrograms(newPrograms)

    try {
      const responses = await Promise.all(
        newPrograms.map((prog, idx) =>
          apiFetch(`/api/programs/${prog.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...prog,
              orderIndex: idx,
            }),
          })
        )
      )
      if (responses.some((r) => !r.ok)) {
        await fetchPrograms(true)
      }
    } catch (error) {
      console.error('Error updating program order:', error)
      await fetchPrograms(true)
    }

    setDraggedProgram(null)
    setDragOverProgram(null)
  }

  const refreshPrograms = async () => {
    invalidateApiCache()
    await Promise.all([fetchPrograms(true), fetchAllExercises(true)])
  }

  const toggleProgramCollapse = (programId: number) => {
    setCollapsedPrograms((prev) => {
      const newSet = new Set(prev)
      if (newSet.has(programId)) {
        newSet.delete(programId)
      } else {
        newSet.add(programId)
      }
      return newSet
    })
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-white text-lg">Yükleniyor...</div>
      </div>
    )
  }

  return (
    <div className="space-y-6 relative">
      {/* Toast */}
      {successMsg && (
        <div className="fixed top-6 right-6 z-50 flex items-center gap-2 bg-[#5DD97C] text-gray-950 font-bold px-5 py-3 rounded-2xl shadow-2xl transition-all animate-bounce">
          <CheckCircle2 size={18} />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white mb-1">Antrenman Programları</h2>
          <p className="text-gray-400">Tüm antrenman programlarını, günleri ve hareketleri yönetin</p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 md:justify-end shrink-0">
          {/* Export Dropdown */}
          <div className="relative group">
            <button className="h-10 flex items-center gap-2 bg-[#2A2A2A] hover:bg-[#3A3A3A] text-white px-4 rounded-xl font-medium transition-colors text-sm whitespace-nowrap">
              <Download size={16} /> Dışa Aktar
            </button>
            <div className="absolute right-0 mt-2 w-56 bg-[#1A1A1A] border border-[#2A2A2A] rounded-xl shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-10">
              <div className="p-2">
                <div className="text-xs text-gray-400 px-3 py-2 font-semibold">JSON</div>
                <button onClick={() => handleExport('json', 'all')} className="w-full text-left px-3 py-2 text-white hover:bg-[#2A2A2A] rounded-lg transition-colors">Tümü</button>
                <button onClick={() => handleExport('json', 'programs')} className="w-full text-left px-3 py-2 text-white hover:bg-[#2A2A2A] rounded-lg transition-colors">Sadece Programlar</button>
                <button onClick={() => handleExport('json', 'workouts')} className="w-full text-left px-3 py-2 text-white hover:bg-[#2A2A2A] rounded-lg transition-colors">Sadece Antrenmanlar</button>
                <button onClick={() => handleExport('json', 'exercises')} className="w-full text-left px-3 py-2 text-white hover:bg-[#2A2A2A] rounded-lg transition-colors">Sadece Hareketler</button>
                <div className="border-t border-[#2A2A2A] my-2"></div>
                <div className="text-xs text-gray-400 px-3 py-2 font-semibold">CSV</div>
                <button onClick={() => handleExport('csv', 'all')} className="w-full text-left px-3 py-2 text-white hover:bg-[#2A2A2A] rounded-lg transition-colors">Tümü</button>
                <button onClick={() => handleExport('csv', 'programs')} className="w-full text-left px-3 py-2 text-white hover:bg-[#2A2A2A] rounded-lg transition-colors">Sadece Programlar</button>
                <button onClick={() => handleExport('csv', 'workouts')} className="w-full text-left px-3 py-2 text-white hover:bg-[#2A2A2A] rounded-lg transition-colors">Sadece Antrenmanlar</button>
                <button onClick={() => handleExport('csv', 'exercises')} className="w-full text-left px-3 py-2 text-white hover:bg-[#2A2A2A] rounded-lg transition-colors">Sadece Hareketler</button>
              </div>
            </div>
          </div>

          <button
            onClick={() => setShowImportModal(true)}
            className="h-10 flex items-center gap-2 bg-[#2A2A2A] hover:bg-[#3A3A3A] text-white px-4 rounded-xl font-medium transition-colors text-sm whitespace-nowrap"
          >
            <Upload size={16} /> İçe Aktar
          </button>
          <button
            onClick={() => setShowAddProgram(true)}
            className="h-10 flex items-center gap-2 bg-[#6366F1] hover:bg-[#5558DD] text-white px-4 rounded-xl font-medium transition-colors text-sm whitespace-nowrap"
          >
            <Plus size={16} /> Yeni Program
          </button>
        </div>
      </div>

      {/* Program List */}
      <div className="space-y-4">
        {programs.length === 0 ? (
          <div className="text-center py-12 text-gray-400 bg-[#141414] rounded-2xl border border-[#2A2A2A]">
            Henüz antrenman programı bulunmuyor. Yeni bir program oluşturarak başlayın.
          </div>
        ) : (
          programs.map((program) => (
            <ProgramItem
              key={program.id}
              program={program}
              isCollapsed={collapsedPrograms.has(program.id)}
              onToggleCollapse={() => toggleProgramCollapse(program.id)}
              onDelete={() => handleDeleteProgram(program.id)}
              onUpdate={refreshPrograms}
              onDeleteWorkout={handleDeleteWorkout}
              onDeleteExercise={handleDeleteExercise}
              onOpenExerciseSelector={(workoutId) => {
                setSelectedProgramId(program.id)
                setSelectedWorkoutId(workoutId)
                setShowExerciseSelector(true)
              }}
              onDragStart={() => handleProgramDragStart(program.id)}
              onDragOver={(e) => handleProgramDragOver(e, program.id)}
              onDragEnd={handleProgramDragEnd}
              onDrop={(e) => handleProgramDrop(e, program.id)}
              isDragged={draggedProgram === program.id}
              isDragOverTarget={dragOverProgram === program.id}
            />
          ))
        )}
      </div>

      {/* Modals */}
      {showAddProgram && (
        <AddProgramModal
          isOpen={showAddProgram}
          onClose={() => setShowAddProgram(false)}
          onSuccess={refreshPrograms}
          users={users}
        />
      )}

      {showImportModal && (
        <ImportModal
          isOpen={showImportModal}
          onClose={() => setShowImportModal(false)}
          onSuccess={refreshPrograms}
        />
      )}

      {showExerciseSelector && selectedProgramId && selectedWorkoutId && (
        <ExerciseSelectorModal
          isOpen={showExerciseSelector}
          onClose={() => {
            setShowExerciseSelector(false)
            setSelectedProgramId(null)
            setSelectedWorkoutId(null)
          }}
          onSuccess={refreshPrograms}
          programId={selectedProgramId}
          workoutId={selectedWorkoutId}
          programs={programs}
          allExercises={allExercises}
        />
      )}
    </div>
  )
}
