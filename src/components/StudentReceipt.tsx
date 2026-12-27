import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { db } from '../firebase';
import type { AttemptDoc, ExamDoc } from '../types';
import { formatAttemptStatus } from '../utils/exam';

interface StudentReceiptProps {
  exam: ExamDoc;
  initialAttempt: AttemptDoc;
  preview?: boolean;
  standalone?: boolean;
  onReturnHome: () => void;
}

export function StudentReceipt({
  exam,
  initialAttempt,
  preview = false,
  standalone = false,
  onReturnHome,
}: StudentReceiptProps) {
  const [attempt, setAttempt] = useState<AttemptDoc>(initialAttempt);
  const [resultsPublished, setResultsPublished] = useState(exam.resultsPublished);

  useEffect(() => {
    if (preview) return;
    const unsubAttempt = onSnapshot(
      doc(db, 'exams', exam.id, 'attempts', initialAttempt.studentUid),
      (snap) => {
        if (snap.exists()) {
          setAttempt({ id: snap.id, ...(snap.data() as Omit<AttemptDoc, 'id'>) });
        }
      },
      () => {
        // Keep last known snapshot silently on receipt
      },
    );

    const unsubExam = onSnapshot(
      doc(db, 'exams', exam.id),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as Partial<ExamDoc>;
          setResultsPublished(Boolean(data.resultsPublished));
        }
      },
      () => {
        // ignore
      },
    );

    return () => {
      unsubAttempt();
      unsubExam();
    };
  }, [exam.id, initialAttempt.studentUid, preview]);

  const isGraded =
    attempt.score !== undefined &&
    attempt.score !== null &&
    attempt.maxScore !== undefined &&
    attempt.maxScore !== null;
  const pct =
    isGraded && attempt.maxScore && attempt.maxScore > 0
      ? Math.round(((attempt.score ?? 0) / attempt.maxScore) * 100)
      : 0;

  return (
    <main className="max-w-2xl mx-auto px-6 py-16">
      <div className="border border-neutral-200 rounded-xl bg-white p-8 sm:p-10">
        <div className="flex items-center gap-2.5 text-neutral-950 mb-4">
          {attempt.status === 'auto_submitted_violation' ? (
            <ShieldAlert className="w-6 h-6" />
          ) : (
            <CheckCircle2 className="w-6 h-6" />
          )}
          <span className="text-sm font-medium">{formatAttemptStatus(attempt.status)}</span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950 mb-2">
          {preview ? 'Preview Complete' : 'Your paper has been recorded'}
        </h1>
        <p className="text-sm text-neutral-600 mb-8">
          {exam.title} · Submitted by{' '}
          <span className="text-neutral-950 font-medium">{attempt.studentName}</span>
          {attempt.studentCode ? ` (${attempt.studentCode})` : ''}
        </p>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-6 py-6 border-y border-neutral-200 mb-8 tabular-nums">
          <div>
            <p className="text-xs text-neutral-500 mb-1">Questions Answered</p>
            <p className="text-xl font-semibold text-neutral-950">
              {attempt.answeredCount} / {attempt.totalQuestions}
            </p>
          </div>
          <div>
            <p className="text-xs text-neutral-500 mb-1">Tab Violations</p>
            <p className="text-xl font-semibold text-neutral-950">
              {attempt.violationCount} / {exam.maxViolations}
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <p className="text-xs text-neutral-500 mb-1">Grade</p>
            {preview ? (
              <p className="text-xl font-semibold text-neutral-950">Preview</p>
            ) : isGraded && resultsPublished ? (
              <p className="text-xl font-semibold text-neutral-950">
                {attempt.score}/{attempt.maxScore} ({pct}%)
              </p>
            ) : (
              <p className="text-sm font-medium text-neutral-600 pt-1">Pending release</p>
            )}
          </div>
        </div>

        {!preview && !resultsPublished && (
          <p className="text-xs text-neutral-500 leading-relaxed mb-8">
            Your instructor will release scores once grading is complete. Keep this tab or revisit
            your join link to check your published score.
          </p>
        )}

        {attempt.violationLog.length > 0 && (
          <div className="border border-neutral-200 rounded-lg bg-neutral-50 p-4 mb-8">
            <p className="text-xs font-medium text-neutral-950 mb-2">
              Recorded Integrity Events ({attempt.violationLog.length})
            </p>
            <ul className="space-y-1 text-xs font-mono text-neutral-600 tabular-nums">
              {attempt.violationLog.map((line, idx) => (
                <li key={`${line}-${idx}`}>{line}</li>
              ))}
            </ul>
          </div>
        )}

        <button
          type="button"
          onClick={onReturnHome}
          className="px-6 py-2.5 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg transition-colors whitespace-nowrap"
        >
          {preview ? 'Back to Studio' : standalone ? 'Back to Join Page' : 'Done'}
        </button>
      </div>
    </main>
  );
}
