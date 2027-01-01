import { useCallback, useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowLeft, Check, Copy, Play, Sparkles } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  fetchExamAnswerKeys,
  fetchExamQuestions,
  getExamById,
} from '../services/examService';
import type { AnswerKeyDoc, AttemptDoc, ExamDoc, QuestionDoc } from '../types';
import { buildJoinLink, buildRoomSlugLink, formatExamStatus, seededShuffle } from '../utils/exam';
import { AiPaperChat } from './studio/AiPaperChat';
import { AnalyticsTab } from './studio/AnalyticsTab';
import { LiveMonitorTab } from './studio/LiveMonitorTab';
import { QuestionsTab } from './studio/QuestionsTab';
import { SettingsTab } from './studio/SettingsTab';

interface ExamStudioProps {
  examId: string;
  initialTab?: 'questions' | 'chat' | 'settings' | 'monitor' | 'analytics';
  ownerUid: string;
  onBack: () => void;
  onPreviewExam: (exam: ExamDoc, questions: QuestionDoc[], attempt: AttemptDoc) => void;
}

export function ExamStudio({
  examId,
  initialTab = 'questions',
  ownerUid,
  onBack,
  onPreviewExam,
}: ExamStudioProps) {
  const [tab, setTab] = useState<'questions' | 'chat' | 'settings' | 'monitor' | 'analytics'>(initialTab);
  const [exam, setExam] = useState<ExamDoc | null>(null);
  const [questions, setQuestions] = useState<QuestionDoc[]>([]);
  const [answerKeys, setAnswerKeys] = useState<Record<string, AnswerKeyDoc>>({});
  const [attempts, setAttempts] = useState<AttemptDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const loadData = useCallback(async () => {
    setLoadError(null);
    const [examData, qs, keys] = await Promise.all([
      getExamById(examId),
      fetchExamQuestions(examId, ownerUid),
      fetchExamAnswerKeys(examId, ownerUid),
    ]);
    setExam(examData);
    setQuestions(qs);
    setAnswerKeys(keys);
  }, [examId, ownerUid]);

  useEffect(() => {
    setLoading(true);
    loadData()
      .catch(() => {
        setLoadError('Unable to load this exam room. Make sure you are signed in as its creator.');
      })
      .finally(() => setLoading(false));
  }, [loadData]);

  // Real-time live proctoring subscription (bounded to 50 student attempts)
  useEffect(() => {
    if (!ownerUid || !examId) return;
    const path = `exams/${examId}/attempts`;
    const liveQuery = query(
      collection(db, path),
      where('ownerId', '==', ownerUid),
      limit(50),
    );
    const unsub = onSnapshot(
      liveQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<AttemptDoc, 'id'>) }))
          .sort((a, b) => (b.lastActiveAt?.toMillis() ?? 0) - (a.lastActiveAt?.toMillis() ?? 0));
        setAttempts(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, path);
      },
    );
    return unsub;
  }, [examId, ownerUid]);

  const handleCopyLink = async () => {
    if (!exam) return;
    try {
      const target = exam.roomSlug
        ? buildRoomSlugLink(exam.roomSlug)
        : buildJoinLink(exam.joinCode);
      await navigator.clipboard.writeText(target);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore
    }
  };

  const handlePreview = () => {
    if (!exam || questions.length === 0) return;
    const ids = questions.map((q) => q.id);
    const orderedIds = exam.shuffleQuestions
      ? seededShuffle(ids, `${exam.id}:preview:${Date.now()}`)
      : ids;
    const previewAttempt: AttemptDoc = {
      id: 'preview',
      examId: exam.id,
      ownerId: exam.ownerId,
      studentUid: 'preview_student',
      studentName: 'Preview Student',
      studentCode: 'PREVIEW',
      status: 'in_progress',
      questionOrder: orderedIds,
      answers: {},
      flaggedQuestionIds: [],
      answeredCount: 0,
      totalQuestions: questions.length,
      violationCount: 0,
      violationLog: [],
      expiresAtMs: Date.now() + exam.durationMinutes * 60 * 1000,
    };
    onPreviewExam(exam, questions, previewAttempt);
  };

  if (loading) {
    return (
      <main className="max-w-6xl mx-auto px-6 py-20 text-center text-sm text-neutral-500">
        Loading exam room...
      </main>
    );
  }

  if (loadError) {
    return (
      <main className="max-w-3xl mx-auto px-6 py-20">
        <div className="border border-neutral-950 rounded-xl p-8">
          <p className="text-sm text-neutral-950 mb-6">{loadError}</p>
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 text-sm font-medium bg-neutral-950 text-white rounded-lg"
          >
            Back to Exam Rooms
          </button>
        </div>
      </main>
    );
  }

  if (!exam) {
    return (
      <main className="max-w-3xl mx-auto px-6 py-20">
        <div className="border border-neutral-200 rounded-xl p-8">
          <p className="text-sm text-neutral-700 mb-6">This exam room could not be found.</p>
          <button
            type="button"
            onClick={onBack}
            className="px-4 py-2 text-sm font-medium bg-neutral-950 text-white rounded-lg"
          >
            Back to Exam Rooms
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="max-w-6xl mx-auto px-6 py-10 lg:py-12">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm text-neutral-600 hover:text-neutral-950 transition-colors mb-6 rounded-lg px-2 py-1"
      >
        <ArrowLeft className="w-4 h-4" />
        All Exam Rooms
      </button>

      {/* Studio Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-neutral-200">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-neutral-500 mb-2 tabular-nums">
            <span className="font-mono font-semibold text-neutral-950">{exam.joinCode}</span>
            <span aria-hidden="true">·</span>
            <span>{formatExamStatus(exam.status)}</span>
            <span aria-hidden="true">·</span>
            <span>{exam.durationMinutes} min</span>
            <span aria-hidden="true">·</span>
            <span>
              {questions.length} {questions.length === 1 ? 'question' : 'questions'}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950 truncate">
            {exam.title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="px-4 py-2 text-xs font-medium border border-neutral-300 text-neutral-950 hover:border-neutral-950 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedLink ? 'Link Copied' : exam.roomSlug ? 'Copy Simple Link' : 'Copy Join Link'}
          </button>
          <button
            type="button"
            disabled={questions.length === 0}
            onClick={handlePreview}
            className="px-4 py-2 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-300 disabled:text-neutral-500 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            Preview Paper
          </button>
        </div>
      </div>

      {/* Segmented Studio Navigation */}
      <div className="flex items-center gap-6 border-b border-neutral-200 mb-8 overflow-x-auto">
        {(
          [
            { id: 'questions', label: `Questions (${questions.length})` },
            { id: 'chat', label: 'AI Paper Chat', icon: true },
            { id: 'monitor', label: `Live Monitor (${attempts.length})` },
            { id: 'settings', label: 'Settings & Link' },
            { id: 'analytics', label: 'Analytics' },
          ] as ReadonlyArray<{
            id: 'questions' | 'chat' | 'settings' | 'monitor' | 'analytics';
            label: string;
            icon?: boolean;
          }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            title={item.icon ? item.label : undefined}
            aria-label={item.icon ? item.label : undefined}
            className={`py-3.5 text-sm whitespace-nowrap shrink-0 border-b-2 transition-colors tabular-nums inline-flex items-center justify-center ${
              item.icon ? 'px-2' : ''
            } ${
              tab === item.id
                ? 'border-neutral-950 text-neutral-950 font-medium'
                : 'border-transparent text-neutral-500 hover:text-neutral-950'
            }`}
          >
            {item.icon ? <Sparkles className="w-4 h-4" /> : item.label}
          </button>
        ))}
      </div>

      {tab === 'questions' && (
        <QuestionsTab
          exam={exam}
          questions={questions}
          answerKeys={answerKeys}
          onRefresh={loadData}
          onOpenChat={() => setTab('chat')}
        />
      )}
      {tab === 'chat' && (
        <AiPaperChat
          mode="studio"
          exam={exam}
          existingQuestions={questions}
          onSavedToExam={async () => {
            await loadData();
            setTab('questions');
          }}
        />
      )}
      {tab === 'monitor' && (
        <LiveMonitorTab
          exam={exam}
          attempts={attempts}
          questions={questions}
          answerKeys={answerKeys}
          onExamUpdated={loadData}
        />
      )}
      {tab === 'settings' && (
        <SettingsTab exam={exam} onRefresh={loadData} onDeleted={onBack} />
      )}
      {tab === 'analytics' && (
        <AnalyticsTab attempts={attempts} questions={questions} answerKeys={answerKeys} />
      )}
    </main>
  );
}
