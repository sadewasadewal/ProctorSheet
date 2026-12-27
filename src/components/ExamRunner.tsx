import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Maximize2,
  Minimize2,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  recordAttemptViolation,
  saveAttemptProgress,
  submitStudentAttempt,
} from '../services/examService';
import {
  LIMITS,
  type AttemptDoc,
  type AttemptStatus,
  type ExamDoc,
  type QuestionDoc,
} from '../types';
import { formatClockTime, formatRemainingTime, optionLetter, seededShuffle } from '../utils/exam';

interface ExamRunnerProps {
  exam: ExamDoc;
  questions: QuestionDoc[];
  initialAttempt: AttemptDoc;
  preview?: boolean;
  onFinish: (
    finalAttempt: AttemptDoc,
    meta?: { preview?: boolean },
  ) => void;
  onExitPreview?: () => void;
}

export function ExamRunner({
  exam,
  questions,
  initialAttempt,
  preview = false,
  onFinish,
  onExitPreview,
}: ExamRunnerProps) {
  const orderedQuestions = useMemo(() => {
    const byId = new Map(questions.map((q) => [q.id, q]));
    const ordered: QuestionDoc[] = [];
    for (const qid of initialAttempt.questionOrder) {
      const q = byId.get(qid);
      if (q) ordered.push(q);
    }
    for (const q of questions) {
      if (!ordered.some((item) => item.id === q.id)) ordered.push(q);
    }
    return ordered;
  }, [questions, initialAttempt.questionOrder]);

  // Deterministic option order mapping per question: maps displayed idx -> original option idx
  const optionMappings = useMemo(() => {
    const map: Record<string, number[]> = {};
    for (const q of orderedQuestions) {
      const indices = q.options.map((_, i) => i);
      map[q.id] = exam.shuffleOptions
        ? seededShuffle(indices, `${exam.id}:${initialAttempt.studentUid}:opt:${q.id}`)
        : indices;
    }
    return map;
  }, [orderedQuestions, exam.id, exam.shuffleOptions, initialAttempt.studentUid]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>(initialAttempt.answers ?? {});
  const [flagged, setFlagged] = useState<string[]>(initialAttempt.flaggedQuestionIds ?? []);
  const [navFilter, setNavFilter] = useState<'all' | 'left' | 'flagged'>('all');
  const [showMobileNav, setShowMobileNav] = useState(false);

  const [remainingMs, setRemainingMs] = useState(() =>
    Math.max(0, initialAttempt.expiresAtMs - Date.now()),
  );
  const [violationCount, setViolationCount] = useState(initialAttempt.violationCount ?? 0);
  const [violationLog, setViolationLog] = useState<string[]>(initialAttempt.violationLog ?? []);
  const [activeWarning, setActiveWarning] = useState<{ reason: string; time: string } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(Boolean(document.fullscreenElement));

  const [showSubmitModal, setShowSubmitModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');

  const submittedRef = useRef(false);
  const answersRef = useRef(answers);
  const flaggedRef = useRef(flagged);
  const violationCountRef = useRef(violationCount);
  const violationLogRef = useRef(violationLog);
  const lastViolationAtRef = useRef(0);
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const blurTimerRef = useRef<number | null>(null);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);
  useEffect(() => {
    flaggedRef.current = flagged;
  }, [flagged]);
  useEffect(() => {
    violationCountRef.current = violationCount;
  }, [violationCount]);
  useEffect(() => {
    violationLogRef.current = violationLog;
  }, [violationLog]);

  const totalQuestions = orderedQuestions.length;
  const answeredCount = orderedQuestions.filter((q) => answers[q.id] !== undefined).length;
  const remainingCount = Math.max(0, totalQuestions - answeredCount);
  const progressPct = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;

  const currentQuestion = orderedQuestions[currentIndex];

  const finalizeExam = useCallback(
    async (status: Exclude<AttemptStatus, 'in_progress'>) => {
      if (submittedRef.current) return;
      submittedRef.current = true;
      setSubmitting(true);
      setSubmitError('');
      setActiveWarning(null);

      // Cancel any pending debounced auto-save so it cannot race after terminal submission
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
      dirtyRef.current = false;

      const finalAnswers = answersRef.current;
      const finalFlags = flaggedRef.current;
      const finalViolations = violationCountRef.current;
      const finalLog = violationLogRef.current;

      if (!preview) {
        const payload = {
          answers: finalAnswers,
          flaggedQuestionIds: finalFlags,
          violationCount: finalViolations,
          violationLog: finalLog,
          status,
        };
        let saved = false;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            await submitStudentAttempt(exam.id, initialAttempt.studentUid, payload);
            saved = true;
            break;
          } catch {
            // brief pause before retry
            if (attempt === 0) {
              await new Promise((r) => window.setTimeout(r, 400));
            }
          }
        }
        if (!saved && status === 'submitted') {
          submittedRef.current = false;
          setSubmitting(false);
          setShowSubmitModal(true);
          setSubmitError(
            'Could not save your submission due to a connection issue. Please check your internet and click Confirm Submit again.',
          );
          return;
        }
      }

      setShowSubmitModal(false);

      if (document.fullscreenElement && document.exitFullscreen) {
        try {
          await document.exitFullscreen();
        } catch {
          // ignore
        }
      }

      onFinish(
        {
          ...initialAttempt,
          answers: finalAnswers,
          flaggedQuestionIds: finalFlags,
          answeredCount: Object.keys(finalAnswers).length,
          violationCount: finalViolations,
          violationLog: finalLog,
          status,
        },
        { preview },
      );
    },
    [exam.id, initialAttempt, onFinish, preview],
  );

  // Countdown timer
  useEffect(() => {
    const tick = () => {
      const left = Math.max(0, initialAttempt.expiresAtMs - Date.now());
      setRemainingMs(left);
      if (left <= 0 && !submittedRef.current) {
        void finalizeExam('auto_submitted_time');
      }
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [initialAttempt.expiresAtMs, finalizeExam]);

  // Debounced auto-save for answers & flags
  useEffect(() => {
    if (preview || !dirtyRef.current || submittedRef.current) return;
    setSaveState('saving');
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(async () => {
      saveTimerRef.current = null;
      if (submittedRef.current) return;
      try {
        await saveAttemptProgress(
          exam.id,
          initialAttempt.studentUid,
          answersRef.current,
          flaggedRef.current,
        );
        dirtyRef.current = false;
        setSaveState('saved');
      } catch {
        setSaveState('idle');
      }
    }, 1200);
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [answers, flagged, exam.id, initialAttempt.studentUid, preview]);

  // Strict Anti-Cheating Engine: Tab switch, window blur, fullscreen exit, copy/paste/keys
  const registerViolation = useCallback(
    (reason: string) => {
      if (submittedRef.current) return;
      const now = Date.now();
      // Debounce 1.2s so simultaneous blur + visibilitychange counts as 1 strike
      if (now - lastViolationAtRef.current < 1200) return;
      lastViolationAtRef.current = now;

      const timeStr = formatClockTime(new Date(now));
      const nextCount = violationCountRef.current + 1;
      const entry = `${timeStr} · ${reason}`;
      const nextLog = [...violationLogRef.current, entry].slice(-LIMITS.MAX_VIOLATION_LOG);

      violationCountRef.current = nextCount;
      violationLogRef.current = nextLog;
      setViolationCount(nextCount);
      setViolationLog(nextLog);

      if (!preview) {
        void recordAttemptViolation(exam.id, initialAttempt.studentUid, nextCount, nextLog).catch(
          () => {
            // keep local strike active even if transient offline error
          },
        );
      }

      if (exam.autoSubmitOnMaxViolations && nextCount >= exam.maxViolations) {
        void finalizeExam('auto_submitted_violation');
      } else {
        setActiveWarning({ reason, time: timeStr });
      }
    },
    [exam.autoSubmitOnMaxViolations, exam.id, exam.maxViolations, finalizeExam, initialAttempt.studentUid, preview],
  );

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        registerViolation('Tab switched or browser hidden');
      }
    };

    const handleWindowBlur = () => {
      // Wait briefly so fullscreen transitions don't misfire
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
      }
      blurTimerRef.current = window.setTimeout(() => {
        blurTimerRef.current = null;
        if (!document.hasFocus() && !submittedRef.current) {
          registerViolation('Browser window lost focus');
        }
      }, 150);
    };

    const handleFullscreenChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (exam.requireFullscreen && !fs && !submittedRef.current) {
        registerViolation('Exited fullscreen mode');
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const handleClipboard = (e: ClipboardEvent) => {
      e.preventDefault();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const lower = e.key.toLowerCase();
      if (mod && ['c', 'v', 'x', 'u', 'p', 'a', 's'].includes(lower)) {
        e.preventDefault();
        return;
      }
      if (e.key === 'F12' || e.key === 'PrintScreen') {
        e.preventDefault();
        registerViolation('Restricted shortcut pressed');
        return;
      }

      // Skip navigation shortcuts if modal open, Alt pressed, no questions, or typing inside input
      if (showSubmitModal || activeWarning || e.altKey || totalQuestions === 0) return;
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.key === 'ArrowRight' || lower === 'n') {
        setCurrentIndex((i) => Math.min(totalQuestions - 1, i + 1));
      } else if (e.key === 'ArrowLeft' || lower === 'p') {
        setCurrentIndex((i) => Math.max(0, i - 1));
      } else if (lower === 'f' && currentQuestion) {
        dirtyRef.current = true;
        setFlagged((prev) =>
          prev.includes(currentQuestion.id)
            ? prev.filter((id) => id !== currentQuestion.id)
            : [...prev, currentQuestion.id],
        );
      } else if (currentQuestion) {
        const digit = Number(e.key);
        const letterIdx = 'abcdef'.indexOf(lower);
        const dispIdx =
          Number.isInteger(digit) && digit >= 1 && digit <= currentQuestion.options.length
            ? digit - 1
            : letterIdx >= 0 && letterIdx < currentQuestion.options.length
              ? letterIdx
              : -1;
        if (dispIdx >= 0) {
          const originalIdx = optionMappings[currentQuestion.id]?.[dispIdx] ?? dispIdx;
          dirtyRef.current = true;
          setAnswers((prev) => ({ ...prev, [currentQuestion.id]: originalIdx }));
        }
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!submittedRef.current) {
        e.preventDefault();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    document.addEventListener('contextmenu', handleContextMenu);
    document.addEventListener('copy', handleClipboard);
    document.addEventListener('cut', handleClipboard);
    document.addEventListener('paste', handleClipboard);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      if (blurTimerRef.current !== null) {
        window.clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      document.removeEventListener('contextmenu', handleContextMenu);
      document.removeEventListener('copy', handleClipboard);
      document.removeEventListener('cut', handleClipboard);
      document.removeEventListener('paste', handleClipboard);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [
    activeWarning,
    currentQuestion,
    exam.requireFullscreen,
    optionMappings,
    registerViolation,
    showSubmitModal,
    totalQuestions,
  ]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore if restricted by iframe
    }
  };

  const selectAnswer = (questionId: string, originalOptionIdx: number) => {
    dirtyRef.current = true;
    setAnswers((prev) => ({ ...prev, [questionId]: originalOptionIdx }));
  };

  const toggleFlag = (questionId: string) => {
    dirtyRef.current = true;
    setFlagged((prev) =>
      prev.includes(questionId) ? prev.filter((id) => id !== questionId) : [...prev, questionId],
    );
  };

  const urgentTime = remainingMs <= 5 * 60 * 1000;
  const criticalTime = remainingMs <= 60 * 1000;

  const filteredIndexes = orderedQuestions
    .map((q, idx) => ({ q, idx }))
    .filter(({ q }) => {
      if (navFilter === 'left') return answers[q.id] === undefined;
      if (navFilter === 'flagged') return flagged.includes(q.id);
      return true;
    });

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col exam-protected">
      {/* Pinned top examination header with Timer + Progress Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-neutral-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="min-w-0 flex items-center gap-2 text-sm">
            <span className="font-semibold text-neutral-950 truncate max-w-[180px] sm:max-w-xs">
              {exam.title}
            </span>
            <span className="hidden sm:inline text-neutral-300" aria-hidden="true">
              ·
            </span>
            <span className="hidden sm:inline text-neutral-600 truncate max-w-[160px]">
              {initialAttempt.studentName}
            </span>
            {preview && (
              <>
                <span className="text-neutral-300" aria-hidden="true">
                  ·
                </span>
                <button
                  type="button"
                  onClick={onExitPreview}
                  className="text-xs font-medium underline underline-offset-4 text-neutral-700 hover:text-neutral-950 rounded-md px-1.5 py-0.5 whitespace-nowrap shrink-0"
                >
                  Exit preview
                </button>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 sm:gap-5 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 text-xs tabular-nums whitespace-nowrap ${
                violationCount > 0 ? 'font-semibold text-neutral-950' : 'text-neutral-600'
              }`}
              title="Tab-switch and focus violation strikes"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Warnings</span>
              {violationCount}/{exam.maxViolations}
            </span>

            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg font-mono text-sm font-semibold tabular-nums whitespace-nowrap ${
                criticalTime
                  ? 'bg-neutral-950 text-white'
                  : urgentTime
                    ? 'border border-neutral-950 text-neutral-950 bg-neutral-100'
                    : 'border border-neutral-200 text-neutral-950 bg-neutral-50'
              }`}
              aria-live="polite"
            >
              <Clock className="w-3.5 h-3.5" />
              {formatRemainingTime(remainingMs)}
            </div>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="hidden sm:inline-flex items-center justify-center w-8 h-8 rounded-lg border border-neutral-200 text-neutral-700 hover:border-neutral-950 hover:text-neutral-950 transition-colors"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
              title={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Full-width progress bar showing answered vs remaining */}
        <div className="border-t border-neutral-100 bg-neutral-50">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-4 text-xs text-neutral-600">
            <div className="flex items-center gap-2 tabular-nums whitespace-nowrap">
              <span className="font-medium text-neutral-950">{answeredCount} finished</span>
              <span aria-hidden="true">·</span>
              <span>{remainingCount} left</span>
              <span className="hidden sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="hidden sm:inline">{totalQuestions} total</span>
            </div>
            <div className="flex items-center gap-3">
              {!preview && saveState === 'saving' && (
                <span className="hidden sm:inline text-neutral-500">Saving...</span>
              )}
              {!preview && saveState === 'saved' && (
                <span className="hidden sm:inline text-neutral-500">Saved</span>
              )}
              <span className="font-mono font-medium text-neutral-950 tabular-nums">
                {progressPct}%
              </span>
            </div>
          </div>
          <div className="w-full h-1.5 bg-neutral-200">
            <div
              className="h-full bg-neutral-950 transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </header>

      {/* Main split workspace */}
      <div className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
        <main className="lg:col-span-8 flex flex-col">
          {currentQuestion ? (
            <>
              <div className="flex items-center justify-between gap-4 mb-6">
                <div className="flex items-center gap-2 text-xs text-neutral-500 tabular-nums">
                  <span className="font-medium text-neutral-950">
                    Question {currentIndex + 1} of {totalQuestions}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {currentQuestion.points} {currentQuestion.points === 1 ? 'point' : 'points'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => toggleFlag(currentQuestion.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                    flagged.includes(currentQuestion.id)
                      ? 'bg-neutral-950 text-white border-neutral-950'
                      : 'bg-white text-neutral-700 border-neutral-300 hover:border-neutral-950'
                  }`}
                >
                  <Flag className="w-3.5 h-3.5" />
                  {flagged.includes(currentQuestion.id) ? 'Flagged' : 'Flag for review'}
                </button>
              </div>

              <h2 className="text-xl sm:text-2xl font-medium tracking-tight text-neutral-950 leading-snug mb-8">
                {currentQuestion.prompt}
              </h2>

              <div className="space-y-3 mb-10" role="radiogroup" aria-label="Answer choices">
                {(optionMappings[currentQuestion.id] ?? currentQuestion.options.map((_, i) => i)).map(
                  (originalIdx, displayIdx) => {
                    const text = currentQuestion.options[originalIdx];
                    const selected = answers[currentQuestion.id] === originalIdx;
                    return (
                      <button
                        key={`${currentQuestion.id}-${originalIdx}`}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => selectAnswer(currentQuestion.id, originalIdx)}
                        className={`w-full text-left px-5 py-4 border rounded-lg flex items-start gap-4 transition-colors ${
                          selected
                            ? 'bg-neutral-950 text-white border-neutral-950'
                            : 'bg-white text-neutral-950 border-neutral-300 hover:border-neutral-950 hover:bg-neutral-50'
                        }`}
                      >
                        <span
                          className={`w-6 h-6 shrink-0 flex items-center justify-center text-xs font-mono font-semibold border rounded-md mt-0.5 ${
                            selected
                              ? 'border-white bg-white text-neutral-950'
                              : 'border-neutral-400 text-neutral-700'
                          }`}
                        >
                          {selected ? <Check className="w-3.5 h-3.5" /> : optionLetter(displayIdx)}
                        </span>
                        <span className="text-sm sm:text-base leading-relaxed flex-1">{text}</span>
                      </button>
                    );
                  },
                )}
              </div>

              {/* Action row */}
              <div className="mt-auto pt-6 border-t border-neutral-200 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={currentIndex === 0}
                    onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                    className="px-4 py-2.5 text-sm font-medium border border-neutral-300 rounded-lg text-neutral-950 hover:border-neutral-950 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    Previous
                  </button>

                  {currentIndex < totalQuestions - 1 ? (
                    <button
                      type="button"
                      onClick={() => setCurrentIndex((i) => Math.min(totalQuestions - 1, i + 1))}
                      className="px-5 py-2.5 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      Next
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowSubmitModal(true)}
                      className="px-5 py-2.5 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Review &amp; Submit
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowMobileNav((v) => !v)}
                    className="lg:hidden px-3.5 py-2.5 text-xs font-medium border border-neutral-300 rounded-lg text-neutral-950 whitespace-nowrap"
                  >
                    Questions ({answeredCount}/{totalQuestions})
                  </button>
                  {answers[currentQuestion.id] !== undefined && (
                    <button
                      type="button"
                      onClick={() => {
                        dirtyRef.current = true;
                        setAnswers((prev) => {
                          const next = { ...prev };
                          delete next[currentQuestion.id];
                          return next;
                        });
                      }}
                      className="text-xs text-neutral-500 hover:text-neutral-950 underline underline-offset-4 whitespace-nowrap"
                    >
                      Clear choice
                    </button>
                  )}
                </div>
              </div>

              <p className="hidden sm:block mt-4 text-xs text-neutral-400">
                Keyboard shortcuts: keys 1–{currentQuestion.options.length} select an answer · left/right arrows navigate · F flags question
              </p>
            </>
          ) : (
            <div className="py-16 text-center border border-neutral-200 rounded-xl">
              <p className="text-sm text-neutral-600">This exam has no questions.</p>
            </div>
          )}
        </main>

        {/* Right rail question navigator */}
        <aside
          className={`lg:col-span-4 ${
            showMobileNav ? 'block' : 'hidden lg:block'
          } border border-neutral-200 rounded-xl bg-neutral-50 p-6 self-start lg:sticky lg:top-32`}
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-neutral-950">Question Map</h3>
            <span className="text-xs font-mono text-neutral-600 tabular-nums">
              {answeredCount}/{totalQuestions} done
            </span>
          </div>

          <div className="flex items-center gap-1 p-1 bg-neutral-200/70 rounded-lg mb-5">
            {(
              [
                { id: 'all', label: `All (${totalQuestions})` },
                { id: 'left', label: `Left (${remainingCount})` },
                { id: 'flagged', label: `Flag (${flagged.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setNavFilter(tab.id)}
                className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                  navFilter === tab.id
                    ? 'bg-white text-neutral-950'
                    : 'text-neutral-600 hover:text-neutral-950'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {filteredIndexes.length === 0 ? (
            <p className="text-xs text-neutral-500 py-6 text-center">
              No questions match this filter.
            </p>
          ) : (
            <div className="grid grid-cols-5 gap-2 mb-6">
              {filteredIndexes.map(({ q, idx }) => {
                const isAnswered = answers[q.id] !== undefined;
                const isCurrent = idx === currentIndex;
                const isFlagged = flagged.includes(q.id);
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setCurrentIndex(idx);
                      setShowMobileNav(false);
                    }}
                    className={`relative h-10 text-xs font-mono font-medium tabular-nums border rounded-lg transition-colors ${
                      isAnswered
                        ? 'bg-neutral-950 text-white border-neutral-950'
                        : 'bg-white text-neutral-900 border-neutral-300 hover:border-neutral-950'
                    } ${isCurrent ? 'ring-2 ring-neutral-950 ring-offset-1' : ''}`}
                    aria-label={`Question ${idx + 1}${isAnswered ? ', answered' : ', unanswered'}${
                      isFlagged ? ', flagged' : ''
                    }`}
                  >
                    {idx + 1}
                    {isFlagged && (
                      <span
                        className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${
                          isAnswered ? 'bg-white' : 'bg-neutral-950'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="space-y-1.5 text-xs text-neutral-600 border-t border-neutral-200 pt-4 mb-6">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-sm bg-neutral-950 inline-block" aria-hidden="true" />
              <span>Answered</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-sm bg-white border border-neutral-300 inline-block" aria-hidden="true" />
              <span>Unanswered</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="relative w-3 h-3 rounded-sm bg-white border border-neutral-300 inline-block" aria-hidden="true">
                <span className="absolute top-0.5 right-0.5 w-1 h-1 rounded-full bg-neutral-950" />
              </span>
              <span>Flagged for review</span>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setSubmitError('');
              setShowSubmitModal(true);
            }}
            className="w-full py-2.5 px-4 text-sm font-medium bg-red-600 text-white hover:bg-red-700 disabled:bg-red-300 rounded-lg transition-colors whitespace-nowrap"
          >
            Submit Paper
          </button>
        </aside>
      </div>

      {/* Submit Confirmation Modal */}
      {showSubmitModal && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-neutral-950 rounded-xl max-w-md w-full p-8">
            <div className="flex items-start justify-between gap-4 mb-4">
              <h3 className="text-lg font-semibold text-neutral-950">Submit your exam?</h3>
              <button
                type="button"
                onClick={() => setShowSubmitModal(false)}
                className="text-neutral-500 hover:text-neutral-950 rounded-lg p-1"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2 py-4 border-y border-neutral-200 text-sm mb-6 tabular-nums">
              <div className="flex justify-between">
                <span className="text-neutral-600">Questions finished</span>
                <span className="font-medium text-neutral-950">{answeredCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Questions unanswered</span>
                <span className="font-medium text-neutral-950">{remainingCount}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Flagged for review</span>
                <span className="font-medium text-neutral-950">{flagged.length}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Tab-switch warnings</span>
                <span className="font-medium text-neutral-950">
                  {violationCount}/{exam.maxViolations}
                </span>
              </div>
            </div>

            {remainingCount > 0 && (
              <p className="text-xs text-neutral-700 mb-6 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  You still have {remainingCount} unanswered{' '}
                  {remainingCount === 1 ? 'question' : 'questions'}. Once submitted, answers cannot
                  be changed.
                </span>
              </p>
            )}

            {submitError && (
              <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-4">
                {submitError}
              </p>
            )}

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setSubmitError('');
                  setShowSubmitModal(false);
                }}
                className="px-4 py-2 text-sm font-medium border border-neutral-300 text-neutral-950 hover:border-neutral-950 rounded-lg transition-colors whitespace-nowrap"
              >
                Keep Working
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void finalizeExam('submitted')}
                className="px-5 py-2 text-sm font-medium bg-red-600 text-white hover:bg-red-700 disabled:bg-red-300 rounded-lg transition-colors whitespace-nowrap"
              >
                {submitting ? 'Submitting...' : 'Confirm Submit'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Strict Tab-Switching Violation Warning Overlay */}
      {activeWarning && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/95 text-white flex items-center justify-center p-6"
          role="alertdialog"
          aria-modal="true"
        >
          <div className="max-w-md w-full border border-neutral-700 rounded-xl bg-neutral-950 p-8">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-neutral-400 mb-3 tabular-nums">
              <ShieldAlert className="w-4 h-4 text-white" />
              <span>
                Strike {violationCount} of {exam.maxViolations}
              </span>
            </div>
            <h3 className="text-2xl font-semibold tracking-tight text-white mb-3">
              Focus Violation Detected
            </h3>
            <p className="text-sm text-neutral-300 leading-relaxed mb-4">
              {activeWarning.reason} at{' '}
              <span className="font-mono text-white tabular-nums">{activeWarning.time}</span>. This
              event has been logged for your instructor.
            </p>
            <p className="text-xs text-neutral-400 leading-relaxed mb-8">
              {exam.autoSubmitOnMaxViolations
                ? `If you reach ${exam.maxViolations} total strikes, your paper will be submitted automatically.`
                : 'Continued violations will remain flagged on your instructor report.'}
            </p>
            <button
              type="button"
              onClick={async () => {
                setActiveWarning(null);
                if (exam.requireFullscreen && !document.fullscreenElement) {
                  try {
                    await document.documentElement.requestFullscreen();
                  } catch {
                    // ignore
                  }
                }
              }}
              className="w-full py-3 px-4 text-sm font-medium bg-white text-neutral-950 hover:bg-neutral-200 rounded-lg transition-colors whitespace-nowrap"
            >
              Return to Exam
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
