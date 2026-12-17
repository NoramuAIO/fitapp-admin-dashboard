'use client';

import { useState, useEffect } from 'react';
import {
  Bell,
  Volume2,
  VolumeX,
  Plus,
  Trash2,
  Clock,
  Calendar,
  Send,
  CheckCircle2,
  Sparkles,
  Play,
  Square,
  X,
  Edit2,
  AlertCircle
} from 'lucide-react';
import { useConfirm } from '@/components/ConfirmModal';
import { apiFetch } from '@/lib/clientCache';

interface NotificationRule {
  id: number;
  title: string;
  subtitle?: string | null;
  message: string;
  category: 'antrenman' | 'motivasyon' | 'dis_fircalama' | 'yuruyus' | 'sinav' | 'yemek' | 'ozel_kayit';
  scheduled_time: string;
  days_of_week: string;
  voice_enabled: boolean;
  voice_script?: string | null;
  is_active: boolean;
}

const CATEGORIES = [
  { id: 'antrenman', label: 'Antrenman', icon: '🏋️‍♂️', color: '#4ECDC4' },
  { id: 'motivasyon', label: 'Motivasyon', icon: '🔥', color: '#F59E0B' },
  { id: 'dis_fircalama', label: 'Diş Fırçalama', icon: '🪥', color: '#60A5FA' },
  { id: 'yuruyus', label: 'Yürüyüş', icon: '🚶‍♂️', color: '#34D399' },
  { id: 'sinav', label: 'Sınav / Çalışma', icon: '📚', color: '#A78BFA' },
  { id: 'yemek', label: 'Beslenme / Su', icon: '🥗', color: '#F472B6' },
  { id: 'ozel_kayit', label: 'Özel Kayıt', icon: '📝', color: '#9CA3AF' },
];

const DAYS = [
  { id: '1', label: 'Pzt' },
  { id: '2', label: 'Sal' },
  { id: '3', label: 'Çar' },
  { id: '4', label: 'Per' },
  { id: '5', label: 'Cum' },
  { id: '6', label: 'Cmt' },
  { id: '0', label: 'Paz' },
];

export default function NotificationAdminPage() {
  const { confirm } = useConfirm();
  const [rules, setRules] = useState<NotificationRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingRule, setEditingRule] = useState<NotificationRule | null>(null);

  // Form State
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [message, setMessage] = useState('');
  const [category, setCategory] = useState<NotificationRule['category']>('antrenman');
  const [scheduledTime, setScheduledTime] = useState('18:00');
  const [selectedDays, setSelectedDays] = useState<string[]>(['1', '2', '3', '4', '5']);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [voiceScript, setVoiceScript] = useState('');
  const [isPlayingVoice, setIsPlayingVoice] = useState(false);
  const [playingText, setPlayingText] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [testSuccess, setTestSuccess] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    loadRules();
    return () => {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const loadRules = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/notifications/rules', { forceRefresh: true });
      if (!res.ok) throw new Error('Kurallar yüklenemedi');
      const data = await res.json();
      setRules(Array.isArray(data) ? data : []);
    } catch {
      setRules([]);
      setErrorMsg('Bildirim kuralları sunucudan alınamadı.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenModal = (rule?: NotificationRule) => {
    setErrorMsg(null);
    if (rule) {
      setEditingRule(rule);
      setTitle(rule.title);
      setSubtitle(rule.subtitle || '');
      setMessage(rule.message);
      setCategory(rule.category);
      setScheduledTime(rule.scheduled_time);
      setSelectedDays(
        rule.days_of_week && rule.days_of_week.trim()
          ? rule.days_of_week.split(',').filter(Boolean)
          : ['1', '2', '3', '4', '5']
      );
      setVoiceEnabled(rule.voice_enabled);
      setVoiceScript(rule.voice_script || '');
    } else {
      setEditingRule(null);
      setTitle('');
      setSubtitle('');
      setMessage('');
      setCategory('antrenman');
      setScheduledTime('18:00');
      setSelectedDays(['1', '2', '3', '4', '5']);
      setVoiceEnabled(true);
      setVoiceScript('');
    }
    setShowModal(true);
  };

  const toggleDay = (dayId: string) => {
    setSelectedDays((prev) =>
      prev.includes(dayId) ? prev.filter((d) => d !== dayId) : [...prev, dayId]
    );
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim() || !scheduledTime) return;
    if (selectedDays.length === 0) {
      alert('En az bir bildirim günü seçmelisiniz.');
      return;
    }

    const payload = {
      title: title.trim(),
      subtitle: subtitle ? subtitle.trim() : null,
      message: message.trim(),
      category,
      scheduled_time: scheduledTime,
      days_of_week: selectedDays.join(','),
      voice_enabled: voiceEnabled,
      voice_script: voiceEnabled ? (voiceScript.trim() || message.trim()) : null,
      is_active: editingRule ? editingRule.is_active : true,
    };

    setIsSaving(true);
    setErrorMsg(null);
    try {
      const res = editingRule
        ? await apiFetch('/api/notifications/rules', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: editingRule.id, ...payload }),
          })
        : await apiFetch('/api/notifications/rules', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Kural kaydedilemedi!');
      }

      setShowModal(false);
      setSuccessMsg(editingRule ? 'Kural başarıyla güncellendi!' : 'Yeni bildirim kuralı oluşturuldu!');
      setTimeout(() => setSuccessMsg(null), 3000);
      loadRules();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Kural kaydedilemedi!');
      alert(err?.message || 'Kural kaydedilemedi!');
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleActive = async (rule: NotificationRule) => {
    try {
      const res = await apiFetch('/api/notifications/rules', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: rule.id, is_active: !rule.is_active }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || 'Durum güncellenemedi');
      }
      setRules((prev) =>
        prev.map((r) => (r.id === rule.id ? { ...r, is_active: !r.is_active } : r))
      );
    } catch (err: any) {
      alert(err?.message || 'Kural durumu değiştirilemedi.');
    }
  };

  const handleDeleteRule = async (id: number) => {
    const ok = await confirm({
      title: 'Bildirim Kuralını Sil',
      message: 'Bu otomatik bildirim kuralını silmek istediğinizden emin misiniz?',
      confirmText: 'Evet, Sil',
    });
    if (!ok) return;

    const numericId = Number(id);
    setRules((prev) => prev.filter((r) => Number(r.id) !== numericId));
    if (editingRule && Number(editingRule.id) === numericId) {
      setShowModal(false);
      setEditingRule(null);
    }

    try {
      let res = await apiFetch('/api/notifications/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', id: numericId }),
      });

      if (!res.ok) {
        res = await apiFetch(`/api/notifications/rules?id=${numericId}`, {
          method: 'DELETE',
        });
      }

      if (!res.ok) {
        throw new Error('Bildirim kuralı silinemedi');
      }

      setSuccessMsg('Bildirim kuralı başarıyla silindi!');
      setTimeout(() => setSuccessMsg(null), 3000);
    } catch (err: any) {
      console.error('Delete error:', err);
      alert(err?.message || 'Kural silinemedi.');
      loadRules();
    }
  };

  // Browser Speech Synthesis for Previewing Turkish Voice Coach
  const handlePlayVoice = (textToSpeak: string) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) {
      alert('Tarayıcınız ses sentezini desteklemiyor.');
      return;
    }

    const spoken = (textToSpeak || message || '').trim();
    if (isPlayingVoice && playingText === spoken) {
      window.speechSynthesis.cancel();
      setIsPlayingVoice(false);
      setPlayingText(null);
      return;
    }

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(spoken);
    utterance.lang = 'tr-TR';
    utterance.rate = 0.95;
    utterance.pitch = 1.0;

    utterance.onend = () => {
      setIsPlayingVoice(false);
      setPlayingText(null);
    };
    utterance.onerror = () => {
      setIsPlayingVoice(false);
      setPlayingText(null);
    };

    setPlayingText(spoken);
    setIsPlayingVoice(true);
    window.speechSynthesis.speak(utterance);
  };

  // Test Notification Dispatch
  const handleSendTestNotification = async (ruleToTest?: NotificationRule) => {
    const payload = ruleToTest || {
      title: title || '⚡ Test Bildirimi',
      subtitle: subtitle || 'FitApp Bildirim Sistemi',
      message: message || 'Antrenman vakti geldi! Sınırlarını zorla.',
      category,
      voice_enabled: voiceEnabled,
      voice_script: voiceScript || message,
    };

    try {
      const res = await apiFetch('/api/notifications/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Test bildirimi gönderilemedi.');
      }
      setTestSuccess(
        `«${payload.title}» önizlemesi ve tarayıcı sesli koç testi hazırlandı (mobil cihazlara uzaktan push altyapısı bağlı değil).`
      );

      if (payload.voice_enabled && (payload.voice_script || payload.message)) {
        handlePlayVoice(payload.voice_script || payload.message);
      }

      setTimeout(() => setTestSuccess(null), 4000);
    } catch (err: any) {
      alert(err?.message || 'Test bildirimi gönderilemedi.');
    }
  };

  return (
    <div className="p-8 max-w-6xl mx-auto">
      {/* Top Header */}
      <div className="mb-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight flex items-center gap-3 flex-wrap">
            <Bell size={26} className="text-[#4ECDC4] shrink-0" />
            <span>Bildirim & Sesli Koç Merkezi</span>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#4ECDC4]/15 text-[#4ECDC4] border border-[#4ECDC4]/30 whitespace-nowrap">
              Canlı Otomasyon
            </span>
          </h1>
          <p className="text-gray-400 mt-1 text-sm">
            Zengin push bildirimleri, zamanlanmış hatırlatıcılar ve Türkçe sesli koç mesajlarını yönetin
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 md:justify-end shrink-0">
          <button
            onClick={() => handleSendTestNotification()}
            className="h-10 flex items-center gap-2 bg-[#1C1C22] hover:bg-[#25252E] text-gray-200 border border-[#2E2E38] font-semibold px-4 rounded-xl text-sm transition-all whitespace-nowrap"
          >
            <Send size={15} className="text-[#4ECDC4]" />
            <span>Hızlı Test Gönder</span>
          </button>
          <button
            onClick={() => handleOpenModal()}
            className="h-10 flex items-center gap-2 bg-[#4ECDC4] hover:bg-[#45B8B0] text-gray-950 font-bold px-4 rounded-xl text-sm transition-all shadow-lg shadow-[#4ECDC4]/20 whitespace-nowrap"
          >
            <Plus size={16} className="stroke-[2.5]" />
            <span>Yeni Bildirim Kuralı</span>
          </button>
        </div>
      </div>

      {/* Top Floating Success Toast */}
      {successMsg && (
        <div className="fixed top-6 right-6 z-50 flex items-center gap-2 bg-[#4ECDC4] text-gray-950 font-bold px-5 py-3 rounded-2xl shadow-2xl transition-all animate-bounce">
          <CheckCircle2 size={18} />
          <span>{successMsg}</span>
        </div>
      )}

      {testSuccess && (
        <div className="mb-6 p-4 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 flex items-center gap-3">
          <CheckCircle2 size={18} />
          <span className="text-sm font-medium">{testSuccess}</span>
        </div>
      )}

      {/* Rules Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <Bell size={18} className="text-[#4ECDC4]" />
            <span>Kayıtlı Bildirim Kuralları ({rules.length})</span>
          </h2>
          <span className="text-xs text-gray-500">Mobil uygulamaya anlık senkronizedir</span>
        </div>

        {loading ? (
          <div className="py-20 text-center text-gray-500">Yükleniyor...</div>
        ) : rules.length === 0 ? (
          <div className="bg-[#141414] border border-[#242424] rounded-2xl p-12 text-center text-gray-500">
            <Bell size={36} className="mx-auto mb-3 text-gray-600" />
            <p>Henüz tanımlanmış bir bildirim kuralı yok.</p>
          </div>
        ) : (
          rules.map((rule) => {
            const cat = CATEGORIES.find((c) => c.id === rule.category) || CATEGORIES[0];
            const daysList = rule.days_of_week ? rule.days_of_week.split(',') : [];

            return (
              <div
                key={rule.id}
                className={`bg-[#141414] border transition-all rounded-2xl p-5 shadow-sm ${
                  rule.is_active
                    ? 'border-[#262626] hover:border-[#383838]'
                    : 'border-[#1E1E1E] opacity-60'
                }`}
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div
                      className="w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shrink-0 border shadow-inner"
                      style={{ backgroundColor: cat.color + '18', borderColor: cat.color + '40' }}
                    >
                      {cat.icon}
                    </div>

                    <div className="flex-1">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className="font-bold text-white text-base">{rule.title}</h3>
                        <span
                          className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full"
                          style={{ backgroundColor: cat.color + '20', color: cat.color }}
                        >
                          {cat.label}
                        </span>
                        {rule.voice_enabled && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                            <Volume2 size={12} /> Sesli Koç
                          </span>
                        )}
                      </div>

                      {rule.subtitle && (
                        <p className="text-xs text-gray-400 font-medium mt-0.5">{rule.subtitle}</p>
                      )}

                      <p className="text-sm text-gray-300 mt-2 leading-relaxed max-w-3xl">{rule.message}</p>

                      {/* Voice Script Preview */}
                      {rule.voice_enabled && rule.voice_script && (
                        <div className="mt-3 p-3 rounded-xl bg-[#1A1A1A] border border-[#2A2A2A] text-xs text-gray-300 flex items-start gap-2.5 max-w-2xl">
                          <Volume2 size={14} className="text-[#4ECDC4] shrink-0 mt-0.5" />
                          <div className="flex-1">
                            <span className="text-[10px] uppercase font-bold text-gray-400 block mb-0.5">
                              Türkçe Sesli Koç Metni:
                            </span>
                            <p className="italic text-gray-200">&quot;{rule.voice_script}&quot;</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handlePlayVoice(rule.voice_script!)}
                            className="px-2.5 py-1 bg-[#262626] hover:bg-[#333] rounded-lg text-[11px] text-[#4ECDC4] font-medium flex items-center gap-1 transition-colors shrink-0"
                            title="Tarayıcıda Dinle"
                          >
                            <Play size={10} /> Dinle
                          </button>
                        </div>
                      )}

                      {/* Days & Time badges */}
                      <div className="mt-4 flex items-center gap-3 text-xs text-gray-400 flex-wrap">
                        <span className="flex items-center gap-1.5 font-bold text-white bg-[#1E1E1E] px-2.5 py-1 rounded-lg border border-[#2E2E2E]">
                          <Clock size={13} className="text-[#4ECDC4]" />
                          {rule.scheduled_time}
                        </span>

                        <div className="flex items-center gap-1">
                          {DAYS.map((d) => {
                            const isSelected = daysList.includes(d.id);
                            return (
                              <span
                                key={d.id}
                                className={`w-6 h-6 rounded-md flex items-center justify-center text-[10px] font-bold ${
                                  isSelected
                                    ? 'bg-[#4ECDC4]/20 text-[#4ECDC4] border border-[#4ECDC4]/40'
                                    : 'bg-[#1E1E1E] text-gray-600'
                                }`}
                              >
                                {d.label}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 shrink-0 pt-2 md:pt-0">
                    <button
                      type="button"
                      onClick={() => handleSendTestNotification(rule)}
                      className="px-3 py-1.5 bg-[#1E1E1E] hover:bg-[#2A2A2A] text-gray-300 hover:text-white rounded-xl text-xs font-semibold transition-all border border-[#2E2E2E] flex items-center gap-1.5"
                      title="Test Bildirimi Gönder"
                    >
                      <Send size={12} className="text-[#4ECDC4]" />
                      <span>Test Gönder</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleActive(rule)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                        rule.is_active
                          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          : 'bg-gray-800 text-gray-500 border-gray-700'
                      }`}
                    >
                      {rule.is_active ? 'Aktif' : 'Pasif'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleOpenModal(rule)}
                      className="p-2 text-gray-400 hover:text-white rounded-lg hover:bg-white/5 transition-colors"
                      title="Düzenle"
                    >
                      <Edit2 size={16} />
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        handleDeleteRule(rule.id);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 rounded-xl transition-colors"
                      title="Sil"
                    >
                      <Trash2 size={14} />
                      <span>Sil</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* ============ MODAL: YENİ BİLDİRİM KURALI EKLE/DÜZENLE ============ */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-[#181818] border border-[#2A2A2A] rounded-2xl w-full max-w-xl p-6 shadow-2xl relative max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-[#2A2A2A] mb-5">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#4ECDC4]/20 flex items-center justify-center text-[#4ECDC4]">
                  <Bell size={18} />
                </div>
                <div>
                  <h3 className="font-bold text-lg text-white">
                    {editingRule ? 'Bildirim Kuralını Düzenle' : 'Yeni Bildirim Kuralı Oluştur'}
                  </h3>
                  <p className="text-xs text-gray-400">Zamanlama, kategori ve sesli koç ayarlarını girin</p>
                </div>
              </div>
              <button onClick={() => setShowModal(false)} className="text-gray-400 hover:text-white">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="space-y-4">
              {/* Category Picker */}
              <div>
                <label className="block text-xs font-semibold text-gray-400 mb-1.5">Kategori Seçimi</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {CATEGORIES.map((c) => {
                    const isSelected = category === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCategory(c.id as any)}
                        className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold transition-all ${
                          isSelected
                            ? 'bg-[#4ECDC4]/20 border-[#4ECDC4] text-white shadow-sm'
                            : 'bg-[#222] border-[#333] text-gray-400 hover:border-[#444]'
                        }`}
                      >
                        <span className="text-base">{c.icon}</span>
                        <span>{c.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Title & Subtitle */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-400 mb-1.5">Bildirim Başlığı *</label>
                  <input
                    type="text"
                    required
                    placeholder="Örn: 🏋️‍♂️ Antrenman Vakti!"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full bg-[#222] border border-[#333] rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-[#4ECDC4]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-400 mb-1.5">Alt Başlık (Opsiyonel)</label>
                  <input
                    type="text"
                    placeholder="Örn: Günün Hedefi"
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    className="w-full bg-[#222] border border-[#333] rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-[#4ECDC4]"
                  />
                </div>
              </div>

              {/* Message */}
              <div>
                <label className="block text-xs font-semibold text-gray-400 mb-1.5">Bildirim Mesajı *</label>
                <textarea
                  rows={2}
                  required
                  placeholder="Kullanıcıya gösterilecek mesaj metni..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full bg-[#222] border border-[#333] rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-[#4ECDC4]"
                />
              </div>

              {/* Time & Days */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-400 mb-1.5">Saat (HH:mm) *</label>
                  <input
                    type="time"
                    required
                    value={scheduledTime}
                    onChange={(e) => setScheduledTime(e.target.value)}
                    className="w-full bg-[#222] border border-[#333] rounded-xl px-4 py-2 text-white text-sm focus:outline-none focus:border-[#4ECDC4]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-400 mb-1.5">Tekrarlanacak Günler</label>
                  <div className="flex items-center gap-1.5">
                    {DAYS.map((d) => {
                      const isSelected = selectedDays.includes(d.id);
                      return (
                        <button
                          key={d.id}
                          type="button"
                          onClick={() => toggleDay(d.id)}
                          className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all border ${
                            isSelected
                              ? 'bg-[#4ECDC4] text-gray-950 border-[#4ECDC4]'
                              : 'bg-[#222] text-gray-400 border-[#333] hover:border-[#444]'
                          }`}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Sesli Koç (Voice Coach) Section */}
              <div className="pt-2 border-t border-[#2A2A2A]">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Volume2 size={16} className="text-[#4ECDC4]" />
                    <span className="text-sm font-bold text-white">Sesli Koç (Türkçe Konuşma)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setVoiceEnabled(!voiceEnabled)}
                    className={`px-3 py-1 rounded-full text-xs font-bold transition-all border ${
                      voiceEnabled
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-[#222] text-gray-500 border-[#333]'
                    }`}
                  >
                    {voiceEnabled ? 'Açık' : 'Kapalı'}
                  </button>
                </div>

                {voiceEnabled && (
                  <div>
                    <label className="block text-xs text-gray-400 mb-1">
                      Sesli Okunacak Motivasyon / Koçluk Metni (Boş bırakılırsa bildirim mesajı okunur):
                    </label>
                    <textarea
                      rows={2}
                      placeholder="Örn: Günün en verimli anı geldi! Bugün antrenmanında sınırlarını zorla..."
                      value={voiceScript}
                      onChange={(e) => setVoiceScript(e.target.value)}
                      className="w-full bg-[#222] border border-[#333] rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-[#4ECDC4]"
                    />
                    <div className="mt-1.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handlePlayVoice(voiceScript || message)}
                        className="px-3 py-1 bg-[#262626] hover:bg-[#333] rounded-lg text-xs text-[#4ECDC4] font-medium flex items-center gap-1.5 transition-colors"
                      >
                        <Play size={11} /> Önizleme Dinle (tr-TR)
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* In-Modal Notification Card Preview */}
              <div className="p-3.5 rounded-xl bg-black/60 border border-[#4ECDC4]/30 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-gray-400">
                  <span className="flex items-center gap-1.5 font-semibold text-white">
                    <Bell size={12} className="text-[#4ECDC4]" />
                    <span>Bildirim Kartı Önizlemesi</span>
                  </span>
                  <span className="text-[10px] text-[#4ECDC4] bg-[#4ECDC4]/10 px-2 py-0.5 rounded-full border border-[#4ECDC4]/20 font-bold">
                    Canlı
                  </span>
                </div>
                <div className="bg-[#1C1C22] border border-[#2D2D38] rounded-xl p-3 shadow-md">
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <div className="w-4 h-4 rounded-md bg-[#4ECDC4] flex items-center justify-center text-[8px] font-black text-black">
                        FA
                      </div>
                      <span className="text-xs font-bold text-white">FitApp • Şimdi</span>
                    </div>
                    <span className="text-[10px] text-gray-400 font-medium">{scheduledTime || '18:00'}</span>
                  </div>
                  <div className="font-bold text-white text-xs">{title || 'Başlık yazın...'}</div>
                  {subtitle && <div className="text-[11px] text-gray-400 font-medium">{subtitle}</div>}
                  <div className="text-[11px] text-gray-300 mt-1">{message || 'Mesaj metni yazın...'}</div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-3">
                {editingRule ? (
                  <button
                    type="button"
                    onClick={() => handleDeleteRule(editingRule.id)}
                    className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-xl border border-red-500/20 transition-colors"
                  >
                    <Trash2 size={14} />
                    <span>Kuralı Sil</span>
                  </button>
                ) : <div />}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (typeof window !== 'undefined' && window.speechSynthesis) {
                        window.speechSynthesis.cancel();
                        setIsPlayingVoice(false);
                        setPlayingText(null);
                      }
                      setShowModal(false);
                    }}
                    className="px-4 py-2.5 text-sm text-gray-400 hover:text-white transition-colors"
                  >
                    İptal
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving || !title.trim() || !message.trim() || !scheduledTime || selectedDays.length === 0}
                    className="bg-[#4ECDC4] hover:bg-[#45B8B0] disabled:opacity-40 text-gray-950 font-bold px-6 py-2.5 rounded-xl text-sm transition-all shadow-lg shadow-[#4ECDC4]/20"
                  >
                    {isSaving ? 'Kaydediliyor...' : editingRule ? 'Güncelle' : 'Kaydet'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
