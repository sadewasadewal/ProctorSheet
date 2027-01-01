import { useEffect, useState } from 'react';
import {
  Check,
  Download,
  Eye,
  RotateCcw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  gradeAllAttempts,
  resetStudentAttempt,
  updateExamSettings,
} from '../../services/examService';
import type { AnswerKeyDoc, AttemptDoc, ExamDoc, QuestionDoc } from '../../types';
import {
  computeAttemptScore,
  exportAttemptsToCsv,
  formatAttemptStatus,
  formatLocalDateTime,
  formatRemainingTime,
  optionLetter,
} from '../../utils/exam';

interface LiveMonitorTabProps {
  exam: ExamDoc;
  attempts: AttemptDoc[];
  questions: QuestionDoc[];
  answerKeys: Record<string, AnswerKeyDoc>;
  onExamUpdated: () => Promise<void>;
}

export function LiveMonitorTab({
  exam,
  attempts,
  questions,
  answerKeys,
  onExamUpdated,
}: LiveMonitorTabProps) {
  const [filter, setFilter] = useState<'all' | 'active' | 'submitted' | 'flagged'>('all');
  const [search, setSearch] = useState('');
  const [grading, setGrading] = useState(false);
  const [gradeNotice, setGradeNotice] = useState('');
  const [inspecting, setInspecting] = useState<AttemptDoc | null>(null);
  const [resetTarget, setResetTarget] = useState<AttemptDoc | null>(null);
  const [resetting, setResetting] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const activeCount = attempts.filter((a) => a.status === 'in_progress').length;
  const submittedCount = attempts.filter((a) => a.status !== 'in_progress').length;
  const flaggedCount = attempts.filter((a) => a.violationCount > 0).length;

  const filtered = attempts.filter((a) => {
    if (filter === 'active' && a.status !== 'in_progress') return false;
    if (filter === 'submitted' && a.status === 'in_progress') return false;
    if (filter === 'flagged' && a.violationCount === 0) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        a.studentName.toLowerCase().includes(q) ||
        a.studentCode.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleGradeAndPublish = async () => {
    setGrading(true);
    setGradeNotice('');
    try {
      const graded = await gradeAllAttempts(exam.id, attempts, questions, answerKeys);
      if (!exam.resultsPublished) {
        await updateExamSettings(exam, { resultsPublished: true });
        await onExamUpdated();
      }
      setGradeNotice(`Graded and published ${graded} ${graded === 1 ? 'paper' : 'papers'}.`);
      window.setTimeout(() => setGradeNotice(''), 3000);
    } finally {
      setGrading(false);
    }
  };

  const handleReset = async () => {
    if (!resetTarget) return;
    setResetting(true);
    try {
      await resetStudentAttempt(exam.id, resetTarget.studentUid);
      setResetTarget(null);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Live KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 py-5 border-y border-neutral-200 tabular-nums">
        <div>
          <p className="text-xs text-neutral-500 mb-1">Joined</p>
          <p className="text-2xl font-semibold text-neutral-950">
            {attempts.length}
            <span className="text-sm font-normal text-neutral-400"> / {exam.maxStudents}</span>
          </p>
        </div>
        <div>
          <p className="text-xs text-neutral-500 mb-1">In Progress</p>
          <p className="text-2xl font-semibold text-neutral-950">{activeCount}</p>
        </div>
        <div>
          <p className="text-xs text-neutral-500 mb-1">Submitted</p>
          <p className="text-2xl font-semibold text-neutral-950">{submittedCount}</p>
        </div>
        <div>
          <p className="text-xs text-neutral-500 mb-1">Flagged (Tab Switches)</p>
          <p className="text-2xl font-semibold text-neutral-950">{flaggedCount}</p>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-neutral-100 rounded-lg">
            {(
              [
                { id: 'all', label: `All (${attempts.length})` },
                { id: 'active', label: `Active (${activeCount})` },
                { id: 'submitted', label: `Submitted (${submittedCount})` },
                { id: 'flagged', label: `Flagged (${flaggedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                  filter === tab.id
                    ? 'bg-white text-neutral-950'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by student name..."
            className="px-3 py-1.5 text-xs border border-neutral-300 rounded-lg bg-white text-neutral-950 w-52"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={attempts.length === 0}
            onClick={() => exportAttemptsToCsv(exam, attempts, questions, answerKeys)}
            className="px-3.5 py-2 text-xs font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 disabled:opacity-40 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={grading || attempts.length === 0}
            onClick={() => void handleGradeAndPublish()}
            className="px-4 py-2 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-400 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" />
            {grading ? 'Grading...' : 'Grade & Release Scores'}
          </button>
        </div>
      </div>

      {gradeNotice && <p className="text-xs font-medium text-neutral-900">{gradeNotice}</p>}

      {filtered.length === 0 ? (
        <div className="border border-neutral-200 rounded-xl bg-neutral-50 p-12 text-center">
          <h3 className="text-base font-semibold text-neutral-950 mb-1.5">
            {attempts.length === 0 ? 'Waiting for students to join' : 'No matching students'}
          </h3>
          <p className="text-sm text-neutral-600">
            {attempts.length === 0
              ? `Share code ${exam.joinCode} or the room link. Student progress updates here in real time.`
              : 'Adjust your filter or search query.'}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto border border-neutral-200 rounded-xl">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-neutral-200 bg-neutral-50 text-xs font-medium text-neutral-600">
                <th className="py-3 px-4 whitespace-nowrap">Student</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 whitespace-nowrap">Progress</th>
                <th className="py-3 px-4 whitespace-nowrap">Score</th>
                <th className="py-3 px-4 whitespace-nowrap">Violations</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200">
              {filtered.map((a) => {
                const liveScore = computeAttemptScore(a, questions, answerKeys);
                const pct =
                  a.totalQuestions > 0 ? Math.round((a.answeredCount / a.totalQuestions) * 100) : 0;
                const scorePct =
                  liveScore.maxScore > 0
                    ? Math.round((liveScore.score / liveScore.maxScore) * 100)
                    : 0;
                const timeLeftMs =
                  a.status === 'in_progress' ? Math.max(0, a.expiresAtMs - nowMs) : null;
                const isLockActive =
                  a.status === 'in_progress' &&
                  typeof a.violationLockExpiresAtMs === 'number' &&
                  a.violationLockExpiresAtMs > nowMs;
                const lockLeftMs = isLockActive
                  ? Math.max(0, (a.violationLockExpiresAtMs ?? 0) - nowMs)
                  : 0;
                const isUrgent =
                  isLockActive || (timeLeftMs !== null && timeLeftMs <= 5 * 60 * 1000);

                return (
                  <tr
                    key={a.id}
                    className={`transition-colors ${
                      isLockActive ? 'bg-red-50/70 hover:bg-red-50' : 'hover:bg-neutral-50'
                    }`}
                  >
                    <td className="py-3.5 px-4">
                      <p className="font-medium text-neutral-950">{a.studentName}</p>
                      {a.studentCode && (
                        <p className="text-xs font-mono text-neutral-500">{a.studentCode}</p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                      {isLockActive ? (
                        <span className="font-semibold text-red-700 font-mono tabular-nums">
                          Locked · {formatRemainingTime(lockLeftMs)}
                        </span>
                      ) : isUrgent && timeLeftMs !== null ? (
                        <span className="font-semibold text-red-700 font-mono tabular-nums">
                          In progress · {formatRemainingTime(timeLeftMs)}
                        </span>
                      ) : (
                        <span className="text-neutral-700">{formatAttemptStatus(a.status)}</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 min-w-[140px]">
                      <div
                        className={`flex items-center justify-between text-xs font-mono mb-1 tabular-nums ${
                          isUrgent ? 'text-red-700 font-semibold' : 'text-neutral-700'
                        }`}
                      >
                        <span>
                          {a.answeredCount}/{a.totalQuestions}
                        </span>
                        <span>{pct}%</span>
                      </div>
                      <div
                        className={`w-full h-1.5 ${isUrgent ? 'bg-red-200' : 'bg-neutral-200'}`}
                      >
                        <div
                          className={`h-full transition-all duration-200 ${
                            isUrgent ? 'bg-red-600 animate-progress-blink' : 'bg-neutral-950'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs text-neutral-950 tabular-nums whitespace-nowrap">
                      {liveScore.score}/{liveScore.maxScore} ({scorePct}%)
                    </td>
                    <td className="py-3.5 px-4 tabular-nums whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-mono ${
                          a.violationCount > 0 ? 'font-semibold text-neutral-950' : 'text-neutral-500'
                        }`}
                      >
                        {a.violationCount > 0 && <ShieldAlert className="w-3.5 h-3.5" />}
                        {a.violationCount}/{exam.maxViolations}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setInspecting(a)}
                          className="px-2.5 py-1.5 text-xs font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 rounded-lg inline-flex items-center gap-1"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() => setResetTarget(a)}
                          className="p-1.5 text-neutral-500 hover:text-neutral-950 border border-neutral-200 hover:border-neutral-950 rounded-lg"
                          title="Reset attempt so student can retake"
                          aria-label={`Reset attempt for ${a.studentName}`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Inspect Student Submission Modal */}
      {inspecting && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-neutral-950 rounded-xl max-w-2xl w-full max-h-[85vh] flex flex-col">
            <div className="px-6 py-5 border-b border-neutral-200 flex items-start justify-between gap-4">
              <div>
                <h3 className="text-lg font-semibold text-neutral-950">
                  {inspecting.studentName}
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
                  {inspecting.studentCode ? `${inspecting.studentCode} · ` : ''}
                  {formatAttemptStatus(inspecting.status)} · {inspecting.violationCount}/
                  {exam.maxViolations} violations
                </p>
                <p className="text-[11px] font-mono text-neutral-500 mt-1 tabular-nums">
                  Started: {formatLocalDateTime(inspecting.startedAt) || '—'}
                  {inspecting.submittedAt
                    ? ` · Ended: ${formatLocalDateTime(inspecting.submittedAt)}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspecting(null)}
                className="text-neutral-500 hover:text-neutral-950 rounded-lg p-1"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto p-6 space-y-6">
              {inspecting.violationLog.length > 0 && (
                <div className="border border-neutral-950 rounded-lg bg-neutral-50 p-4">
                  <p className="text-xs font-semibold text-neutral-950 mb-2">
                    Tab-Switch &amp; Focus Violation Log
                  </p>
                  <ul className="space-y-1 text-xs font-mono text-neutral-700 tabular-nums">
                    {inspecting.violationLog.map((entry, idx) => (
                      <li key={`${entry}-${idx}`}>{entry}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="divide-y divide-neutral-200 border-y border-neutral-200">
                {questions.map((q, idx) => {
                  const picked = inspecting.answers[q.id];
                  const key = answerKeys[q.id];
                  const isCorrect = picked !== undefined && key !== undefined && picked === key.correctIndex;
                  return (
                    <div key={q.id} className="py-4 space-y-1.5 text-sm">
                      <div className="flex items-start justify-between gap-4">
                        <p className="font-medium text-neutral-950">
                          <span className="font-mono text-neutral-500 mr-2 tabular-nums">
                            Q{idx + 1}
                          </span>
                          {q.prompt}
                        </p>
                        <span className="text-xs font-mono font-medium shrink-0 text-neutral-900">
                          {picked === undefined ? 'Blank' : isCorrect ? `+${q.points}` : '0'}
                        </span>
                      </div>
                      <p className="text-xs text-neutral-600">
                        Selected:{' '}
                        <span className="text-neutral-950 font-medium">
                          {picked !== undefined
                            ? `${optionLetter(picked)}. ${q.options[picked] ?? ''}`
                            : 'No answer'}
                        </span>
                      </p>
                      {key && (
                        <p className="text-xs text-neutral-500">
                          Correct key: {optionLetter(key.correctIndex)}. {q.options[key.correctIndex] ?? ''}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reset Attempt Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-neutral-950 rounded-xl max-w-md w-full p-8">
            <h3 className="text-lg font-semibold text-neutral-950 mb-2">
              Reset attempt for {resetTarget.studentName}?
            </h3>
            <p className="text-sm text-neutral-600 leading-relaxed mb-6">
              This deletes their recorded answers and violations so they can re-enter the room and
              retake the paper.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="px-4 py-2 text-sm font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleReset()}
                className="px-4 py-2 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-400 rounded-lg"
              >
                {resetting ? 'Resetting...' : 'Confirm Reset'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
