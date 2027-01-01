import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { Check, CheckCircle2, Download, Printer, ShieldAlert, X } from 'lucide-react';
import { db } from '../firebase';
import { fetchExamAnswerKeysForReview, fetchExamQuestions } from '../services/examService';
import type { AnswerKeyDoc, AttemptDoc, ExamDoc, QuestionDoc } from '../types';
import {
  downloadCandidateReviewCsv,
  formatAttemptStatus,
  formatLocalDateTime,
  optionLetter,
} from '../utils/exam';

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
  const [allowAnswerReview, setAllowAnswerReview] = useState(Boolean(exam.allowAnswerReview));
  const [reviewQuestions, setReviewQuestions] = useState<QuestionDoc[]>([]);
  const [reviewKeys, setReviewKeys] = useState<Record<string, AnswerKeyDoc>>({});
  const [loadingReview, setLoadingReview] = useState(false);
  const [reviewError, setReviewError] = useState('');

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
          setAllowAnswerReview(Boolean(data.allowAnswerReview));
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

  const canReviewAnswers = !preview && isGraded && resultsPublished && allowAnswerReview;

  useEffect(() => {
    if (!canReviewAnswers) {
      setReviewQuestions([]);
      setReviewKeys({});
      setReviewError('');
      return;
    }
    let cancelled = false;
    setLoadingReview(true);
    setReviewError('');
    Promise.all([fetchExamQuestions(exam.id), fetchExamAnswerKeysForReview(exam.id)])
      .then(([qs, keys]) => {
        if (cancelled) return;
        setReviewQuestions(qs);
        setReviewKeys(keys);
      })
      .catch(() => {
        if (cancelled) return;
        setReviewError('Could not load the released answer sheet right now. Please refresh.');
      })
      .finally(() => {
        if (!cancelled) setLoadingReview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canReviewAnswers, exam.id]);

  const startedLabel = formatLocalDateTime(attempt.startedAt);
  const endedLabel = formatLocalDateTime(attempt.submittedAt);

  return (
    <main className="max-w-3xl mx-auto px-6 py-12 sm:py-16">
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
        <p className="text-sm text-neutral-600 mb-4">
          {exam.title} · Submitted by{' '}
          <span className="text-neutral-950 font-medium">{attempt.studentName}</span>
          {attempt.studentCode ? ` (${attempt.studentCode})` : ''}
        </p>

        {(startedLabel || endedLabel) && (
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs font-mono text-neutral-500 mb-6 tabular-nums">
            {startedLabel && <span>Started: {startedLabel}</span>}
            {endedLabel && <span>Ended: {endedLabel}</span>}
          </div>
        )}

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

        {/* Released Candidate Answer Review & Download */}
        {canReviewAnswers && (
          <section className="mb-8 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-neutral-950">
                  Answer Sheet &amp; Marks Review
                </h2>
                <p className="text-xs text-neutral-500">
                  Your selected answers compared against the official key.
                </p>
              </div>
              {reviewQuestions.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
                  <button
                    type="button"
                    onClick={() =>
                      downloadCandidateReviewCsv(exam, attempt, reviewQuestions, reviewKeys)
                    }
                    className="px-3.5 py-2 text-xs font-medium border border-neutral-300 text-neutral-950 hover:border-neutral-950 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3.5 py-2 text-xs font-medium border border-neutral-300 text-neutral-950 hover:border-neutral-950 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print / Save PDF
                  </button>
                </div>
              )}
            </div>

            {loadingReview && (
              <p className="text-xs text-neutral-500 py-4">Loading answer sheet...</p>
            )}

            {reviewError && (
              <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {reviewError}
              </p>
            )}

            {!loadingReview && reviewQuestions.length > 0 && (
              <div className="divide-y divide-neutral-200 border-y border-neutral-200">
                {reviewQuestions.map((q, idx) => {
                  const picked = attempt.answers[q.id];
                  const key = reviewKeys[q.id];
                  const isCorrect =
                    picked !== undefined && key !== undefined && picked === key.correctIndex;
                  const earned = isCorrect ? q.points : 0;

                  return (
                    <div key={q.id} className="py-4 space-y-2 text-sm">
                      <div className="flex items-start justify-between gap-4">
                        <p className="font-medium text-neutral-950 leading-snug">
                          <span className="font-mono text-neutral-500 mr-2 tabular-nums">
                            Q{idx + 1}
                          </span>
                          {q.prompt}
                        </p>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-mono font-semibold shrink-0 tabular-nums ${
                            isCorrect ? 'text-neutral-950' : 'text-red-700'
                          }`}
                        >
                          {picked === undefined ? null : isCorrect ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <X className="w-3.5 h-3.5" />
                          )}
                          {earned}/{q.points}
                        </span>
                      </div>

                      <div className="space-y-1 text-xs">
                        <p className="text-neutral-600">
                          Your answer:{' '}
                          <span
                            className={`font-medium ${
                              picked === undefined
                                ? 'text-neutral-500'
                                : isCorrect
                                  ? 'text-neutral-950'
                                  : 'text-red-700'
                            }`}
                          >
                            {picked !== undefined
                              ? `${optionLetter(picked)}. ${q.options[picked] ?? ''}`
                              : 'No answer'}
                          </span>
                        </p>
                        {key && (
                          <p className="text-neutral-600">
                            Correct answer:{' '}
                            <span className="font-medium text-neutral-950">
                              {optionLetter(key.correctIndex)}. {q.options[key.correctIndex] ?? ''}
                            </span>
                          </p>
                        )}
                        {key?.explanation && (
                          <p className="text-neutral-500 pt-0.5">Note: {key.explanation}</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        <button
          type="button"
          onClick={onReturnHome}
          className="px-6 py-2.5 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg transition-colors whitespace-nowrap print:hidden"
        >
          {preview ? 'Back to Studio' : standalone ? 'Back to Join Page' : 'Done'}
        </button>
      </div>
    </main>
  );
}
