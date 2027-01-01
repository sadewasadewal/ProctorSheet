import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { ArrowRight, Check, Copy, KeyRound, Lock, Plus, RefreshCw, ShieldAlert, Sparkles, X } from 'lucide-react';
import { db } from '../firebase';
import {
  createExam,
  ensureInstructorOverrideCode,
  ensureInstructorStartCode,
  listInstructorExams,
  regenerateInstructorOverrideCode,
  regenerateInstructorStartCode,
  setInstructorPassword,
  verifyInstructorPassword,
} from '../services/examService';
import { LIMITS, type ExamDoc, type OverrideCodeDoc } from '../types';
import { buildJoinLink, buildRoomSlugLink, formatExamStatus } from '../utils/exam';
import { AiPaperChat } from './studio/AiPaperChat';

interface InstructorDashboardProps {
  user: User | null;
  onRequireSignIn: () => Promise<User | null>;
  onLockConsole: () => void;
  onOpenExam: (examId: string, tab?: 'questions' | 'chat' | 'settings' | 'monitor' | 'analytics') => void;
}

export function InstructorDashboard({
  user,
  onRequireSignIn,
  onLockConsole,
  onOpenExam,
}: InstructorDashboardProps) {
  const [exams, setExams] = useState<ExamDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [showAiChat, setShowAiChat] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [maxStudents, setMaxStudents] = useState(25);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const [startCode, setStartCode] = useState('');
  const [copiedStartCode, setCopiedStartCode] = useState(false);
  const [regeneratingStartCode, setRegeneratingStartCode] = useState(false);

  const [overrideCode, setOverrideCode] = useState('');
  const [overrideStatus, setOverrideStatus] = useState<OverrideCodeDoc | null>(null);
  const [copiedOverrideCode, setCopiedOverrideCode] = useState(false);
  const [regeneratingOverrideCode, setRegeneratingOverrideCode] = useState(false);

  useEffect(() => {
    if (!user) {
      setExams([]);
      setStartCode('');
      setOverrideCode('');
      setOverrideStatus(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      listInstructorExams(user.uid),
      ensureInstructorStartCode(user.uid).catch(() => ''),
      ensureInstructorOverrideCode(user.uid).catch(() => ''),
    ])
      .then(([list, code, ovCode]) => {
        if (!cancelled) {
          setExams(list);
          if (code) setStartCode(code);
          if (ovCode) setOverrideCode(ovCode);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!overrideCode) {
      setOverrideStatus(null);
      return;
    }
    const unsub = onSnapshot(
      doc(db, 'overrideCodes', overrideCode),
      (snap) => {
        setOverrideStatus(snap.exists() ? (snap.data() as OverrideCodeDoc) : null);
      },
      () => {
        setOverrideStatus(null);
      },
    );
    return unsub;
  }, [overrideCode]);

  const handleCopyStartCode = async () => {
    if (!startCode) return;
    try {
      await navigator.clipboard.writeText(startCode);
      setCopiedStartCode(true);
      window.setTimeout(() => setCopiedStartCode(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleRegenerateStartCode = async () => {
    if (!user) return;
    setRegeneratingStartCode(true);
    try {
      const next = await regenerateInstructorStartCode(user.uid, startCode || undefined);
      setStartCode(next);
    } finally {
      setRegeneratingStartCode(false);
    }
  };

  const handleCopyOverrideCode = async () => {
    if (!overrideCode) return;
    try {
      await navigator.clipboard.writeText(overrideCode);
      setCopiedOverrideCode(true);
      window.setTimeout(() => setCopiedOverrideCode(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleRegenerateOverrideCode = async () => {
    if (!user) return;
    setRegeneratingOverrideCode(true);
    try {
      const next = await regenerateInstructorOverrideCode(user.uid, overrideCode || undefined);
      setOverrideCode(next);
    } finally {
      setRegeneratingOverrideCode(false);
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setCreateError('Please enter an exam title.');
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      const created = await createExam(user.uid, {
        title: cleanTitle,
        description,
        durationMinutes,
        maxStudents,
      });
      setExams((prev) => [created, ...prev]);
      setShowCreate(false);
      setTitle('');
      setDescription('');
      setDurationMinutes(30);
      setMaxStudents(25);
      onOpenExam(created.id, 'questions');
    } catch (err) {
      setCreateError(err instanceof Error ? 'Unable to create exam right now.' : 'Creation failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyLink = async (exam: ExamDoc) => {
    try {
      const target = exam.roomSlug ? buildRoomSlugLink(exam.roomSlug) : buildJoinLink(exam.joinCode);
      await navigator.clipboard.writeText(target);
      setCopiedId(exam.id);
      window.setTimeout(() => setCopiedId((id) => (id === exam.id ? null : id)), 1800);
    } catch {
      // ignore clipboard restriction
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setPasswordError('');
    setPasswordSaved(false);

    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      const ok = await verifyInstructorPassword(user.uid, currentPassword);
      if (!ok) {
        setPasswordError('Current password is incorrect.');
        return;
      }
      await setInstructorPassword(user.uid, newPassword, true);
      setPasswordSaved(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      window.setTimeout(() => {
        setShowChangePassword(false);
        setPasswordSaved(false);
      }, 1200);
    } catch {
      setPasswordError('Could not update password right now.');
    } finally {
      setSavingPassword(false);
    }
  };

  if (!user) {
    return (
      <main className="max-w-3xl mx-auto px-6 py-20">
        <div className="border border-neutral-200 rounded-xl p-10 bg-white">
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-950 mb-3">
            Instructor Console
          </h1>
          <p className="text-sm text-neutral-600 leading-relaxed mb-8 max-w-lg">
            Sign in with your Google account and enter your console password to create exam rooms,
            manage MCQ papers and private answer keys, and monitor students live.
          </p>
          <button
            type="button"
            onClick={() => void onRequireSignIn()}
            className="px-6 py-3 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg transition-colors whitespace-nowrap"
          >
            Sign in with Google
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-6xl mx-auto px-6 py-12 lg:py-16">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-neutral-200 mb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950 mb-1.5">
            Exam Rooms
          </h1>
          <p className="text-sm text-neutral-600">
            Signed in as {user.email} · {exams.length} {exams.length === 1 ? 'room' : 'rooms'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowChangePassword(true)}
            className="px-3.5 py-2.5 text-xs font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5" />
            Change Password
          </button>
          <button
            type="button"
            onClick={onLockConsole}
            className="px-3.5 py-2.5 text-xs font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" />
            Lock Console
          </button>
          <button
            type="button"
            onClick={() => setShowAiChat(true)}
            title="AI Paper Chat"
            aria-label="AI Paper Chat"
            className="w-10 h-10 border border-neutral-950 text-neutral-950 bg-white hover:bg-neutral-100 rounded-lg inline-flex items-center justify-center transition-colors shrink-0"
          >
            <Sparkles className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="px-5 py-2.5 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            New Exam Room
          </button>
        </div>
      </div>

      {/* Shared Instructor Exam Start Code & Red Focus Violation Override Code */}
      {(startCode || overrideCode) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-8">
          {startCode && (
            <section className="border border-neutral-200 rounded-xl bg-neutral-50 p-5 flex flex-col justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-neutral-700 mb-1">
                  Shared Exam Start Code (same for every exam)
                </p>
                <p className="text-xs text-neutral-500">
                  Announce this 4-character code once all students have entered their details and are
                  waiting to begin.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="px-4 py-2 font-mono text-lg font-semibold tracking-[0.22em] bg-white border border-neutral-300 rounded-lg text-neutral-950 tabular-nums">
                  {startCode}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyStartCode()}
                  className="px-3.5 py-2.5 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  {copiedStartCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedStartCode ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleRegenerateStartCode()}
                  disabled={regeneratingStartCode}
                  className="px-3.5 py-2.5 text-xs font-medium border border-neutral-300 bg-white text-neutral-900 hover:border-neutral-950 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  title="Generate a new shared start code"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${regeneratingStartCode ? 'animate-spin' : ''}`} />
                  Regenerate
                </button>
              </div>
            </section>
          )}

          {overrideCode && (
            <section className="border border-red-300 rounded-xl bg-red-50 p-5 flex flex-col justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-red-700 inline-flex items-center gap-1.5 mb-1">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  Focus Violation Override Code (one-time use)
                </p>
                <p className="text-xs text-red-700/90">
                  {overrideStatus?.used
                    ? `Expired${overrideStatus.usedByStudentName ? ` — used by ${overrideStatus.usedByStudentName}` : ''}. Regenerate a new code before unlocking another candidate.`
                    : 'Keep private. Unlocks a locked student during the 2-minute grace window. Expires immediately once used—regenerate for the next unlock.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span
                  className={`px-4 py-2 font-mono text-lg font-semibold tracking-[0.22em] bg-white border border-red-300 rounded-lg tabular-nums ${
                    overrideStatus?.used ? 'text-red-400 line-through' : 'text-red-700'
                  }`}
                >
                  {overrideCode}
                </span>
                <button
                  type="button"
                  disabled={Boolean(overrideStatus?.used)}
                  onClick={() => void handleCopyOverrideCode()}
                  className="px-3.5 py-2.5 text-xs font-medium bg-red-600 text-white hover:bg-red-700 disabled:bg-red-300 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  {copiedOverrideCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedOverrideCode ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleRegenerateOverrideCode()}
                  disabled={regeneratingOverrideCode}
                  className="px-3.5 py-2.5 text-xs font-medium border border-red-300 bg-white text-red-700 hover:border-red-700 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  title="Generate a fresh single-use override code"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${regeneratingOverrideCode ? 'animate-spin' : ''}`} />
                  Regenerate
                </button>
              </div>
            </section>
          )}
        </div>
      )}

      {loading ? (
        <div className="py-16 text-center text-sm text-neutral-500">Loading your exam rooms...</div>
      ) : exams.length === 0 ? (
        <div className="border border-neutral-200 rounded-xl bg-neutral-50 p-12 text-center">
          <h2 className="text-lg font-semibold text-neutral-950 mb-2">No exam rooms yet</h2>
          <p className="text-sm text-neutral-600 max-w-md mx-auto mb-6">
            Create your first MCQ exam room to generate a shareable join link, room code, and
            real-time proctoring dashboard.
          </p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="px-5 py-2.5 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg transition-colors whitespace-nowrap"
          >
            Create First Exam
          </button>
        </div>
      ) : (
        <div className="divide-y divide-neutral-200 border-y border-neutral-200">
          {exams.map((exam) => (
            <div
              key={exam.id}
              className="py-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-neutral-500 mb-1.5 tabular-nums">
                  <span className="font-mono font-medium text-neutral-950">{exam.joinCode}</span>
                  {exam.roomSlug && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-neutral-700">?room={exam.roomSlug}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{formatExamStatus(exam.status)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {exam.questionCount} {exam.questionCount === 1 ? 'question' : 'questions'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{exam.durationMinutes} min</span>
                  {exam.shuffleQuestions && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Shuffled</span>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onOpenExam(exam.id, 'questions')}
                  className="text-lg font-semibold tracking-tight text-neutral-950 hover:underline underline-offset-4 text-left block truncate max-w-full rounded-md"
                >
                  {exam.title}
                </button>
                {exam.description && (
                  <p className="text-sm text-neutral-600 mt-1 line-clamp-1">{exam.description}</p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyLink(exam)}
                  className="px-3.5 py-2 text-xs font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  {copiedId === exam.id ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      {exam.roomSlug ? 'Copy Simple Link' : 'Copy Link'}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onOpenExam(exam.id, 'monitor')}
                  className="px-3.5 py-2 text-xs font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 rounded-lg transition-colors whitespace-nowrap"
                >
                  Live Monitor
                </button>
                <button
                  type="button"
                  onClick={() => onOpenExam(exam.id, 'questions')}
                  className="px-4 py-2 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  Manage
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* AI Exam Paper Builder Chat Modal */}
      {showAiChat && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/60 overflow-y-auto p-4 sm:p-6 flex items-start justify-center"
          role="dialog"
          aria-modal="true"
          aria-label="AI Exam Paper Chat"
        >
          <div className="bg-white border border-neutral-950 rounded-2xl w-full max-w-6xl p-4 sm:p-6 my-4 shadow-xl">
            <AiPaperChat
              mode="create"
              ownerUid={user.uid}
              onClose={() => setShowAiChat(false)}
              onExamCreated={(examId) => {
                setShowAiChat(false);
                onOpenExam(examId, 'questions');
              }}
            />
          </div>
        </div>
      )}

      {/* Create Exam Modal */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleCreate}
            className="bg-white border border-neutral-950 rounded-xl max-w-lg w-full p-8"
          >
            <div className="flex items-start justify-between gap-4 mb-6">
              <div>
                <h2 className="text-lg font-semibold text-neutral-950">Create Exam Room</h2>
                <p className="text-xs text-neutral-500 mt-1">
                  A unique 6-character join code and standalone student link will be generated automatically.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="text-neutral-500 hover:text-neutral-950 rounded-lg p-1"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 mb-6">
              <div>
                <label htmlFor="new-exam-title" className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Exam Title
                </label>
                <input
                  id="new-exam-title"
                  type="text"
                  required
                  maxLength={LIMITS.TITLE_MAX}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Computer Science Midterm"
                  className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
                />
              </div>

              <div>
                <label htmlFor="new-exam-desc" className="block text-xs font-medium text-neutral-700 mb-1.5">
                  Instructions <span className="text-neutral-400">(optional)</span>
                </label>
                <textarea
                  id="new-exam-desc"
                  rows={3}
                  maxLength={LIMITS.DESC_MAX}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Read every question carefully. No external tabs allowed."
                  className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950 resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="new-exam-duration" className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Duration (minutes)
                  </label>
                  <input
                    id="new-exam-duration"
                    type="number"
                    min={LIMITS.DURATION_MIN}
                    max={LIMITS.DURATION_MAX}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-neutral-300 rounded-lg bg-white text-neutral-950 tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="new-exam-capacity" className="block text-xs font-medium text-neutral-700 mb-1.5">
                    Expected Students
                  </label>
                  <input
                    id="new-exam-capacity"
                    type="number"
                    min={LIMITS.MAX_STUDENTS_MIN}
                    max={LIMITS.MAX_STUDENTS_MAX}
                    value={maxStudents}
                    onChange={(e) => setMaxStudents(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 text-sm font-mono border border-neutral-300 rounded-lg bg-white text-neutral-950 tabular-nums"
                  />
                </div>
              </div>
            </div>

            {createError && <p className="text-xs text-neutral-950 font-medium mb-4">{createError}</p>}

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 text-sm font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 rounded-lg transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating}
                className="px-5 py-2 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-400 rounded-lg transition-colors"
              >
                {creating ? 'Creating...' : 'Create Room'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Change Password Modal */}
      {showChangePassword && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleChangePassword}
            className="bg-white border border-neutral-950 rounded-xl max-w-md w-full p-8 space-y-4"
          >
            <div className="flex items-start justify-between gap-4 mb-2">
              <h2 className="text-lg font-semibold text-neutral-950">Change Instructor Password</h2>
              <button
                type="button"
                onClick={() => {
                  setShowChangePassword(false);
                  setPasswordError('');
                }}
                className="text-neutral-500 hover:text-neutral-950 rounded-lg p-1"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label htmlFor="pw-current" className="block text-xs font-medium text-neutral-700 mb-1.5">
                Current Password
              </label>
              <input
                id="pw-current"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
              />
            </div>

            <div>
              <label htmlFor="pw-new" className="block text-xs font-medium text-neutral-700 mb-1.5">
                New Password (min 6 characters)
              </label>
              <input
                id="pw-new"
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
              />
            </div>

            <div>
              <label htmlFor="pw-confirm" className="block text-xs font-medium text-neutral-700 mb-1.5">
                Confirm New Password
              </label>
              <input
                id="pw-confirm"
                type="password"
                required
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
              />
            </div>

            {passwordError && (
              <p className="text-xs font-medium text-neutral-950 bg-neutral-100 border border-neutral-950 rounded-lg px-3 py-2">
                {passwordError}
              </p>
            )}
            {passwordSaved && (
              <p className="text-xs font-medium text-neutral-950">Password updated.</p>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowChangePassword(false);
                  setPasswordError('');
                }}
                className="px-4 py-2 text-sm font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPassword}
                className="px-5 py-2 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-400 rounded-lg"
              >
                {savingPassword ? 'Updating...' : 'Save Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
