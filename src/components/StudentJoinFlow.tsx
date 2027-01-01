import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeft,
  Clock,
  KeyRound,
  ListChecks,
  ShieldAlert,
  Shuffle,
} from 'lucide-react';
import {
  fetchExamQuestions,
  getExamByJoinCode,
  getExamByRoomSlug,
  getStudentAttempt,
  startStudentAttempt,
  verifyStartCodeForExam,
} from '../services/examService';
import { LIMITS, type AttemptDoc, type ExamDoc, type QuestionDoc } from '../types';
import { getOrCreateGuestStudentId, normalizeJoinCode } from '../utils/exam';

interface StudentJoinFlowProps {
  user: User | null;
  prefillCode?: string;
  prefillSlug?: string;
  standalone?: boolean;
  onBackHome: () => void;
  onStartExam: (exam: ExamDoc, questions: QuestionDoc[], attempt: AttemptDoc) => void;
  onOpenReceipt: (exam: ExamDoc, attempt: AttemptDoc) => void;
}

export function StudentJoinFlow({
  user: _user,
  prefillCode,
  prefillSlug,
  standalone = false,
  onBackHome,
  onStartExam,
  onOpenReceipt,
}: StudentJoinFlowProps) {
  const [stage, setStage] = useState<'code' | 'details' | 'waiting'>('code');
  const [code, setCode] = useState(normalizeJoinCode(prefillCode ?? ''));
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [slugTitle, setSlugTitle] = useState<string | null>(null);
  const [slugExamId, setSlugExamId] = useState<string | null>(null);
  const [loadedExam, setLoadedExam] = useState<ExamDoc | null>(null);
  const [existingAttempt, setExistingAttempt] = useState<AttemptDoc | null>(null);

  const [studentName, setStudentName] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [agreedRules, setAgreedRules] = useState(false);
  const [startError, setStartError] = useState('');

  const [startCodeInput, setStartCodeInput] = useState('');
  const [starting, setStarting] = useState(false);
  const [waitingError, setWaitingError] = useState('');

  useEffect(() => {
    if (prefillCode !== undefined) {
      setCode(normalizeJoinCode(prefillCode));
    }
  }, [prefillCode]);

  // Preload only the room title/ID for a simple ?room= link — student STILL must enter the Room Code!
  useEffect(() => {
    if (!prefillSlug) return;
    let cancelled = false;
    getExamByRoomSlug(prefillSlug)
      .then((found) => {
        if (cancelled) return;
        if (found) {
          setSlugTitle(found.exam?.title ?? found.roomSlug.title);
          setSlugExamId(found.roomSlug.examId);
          if (found.locked || found.exam?.status === 'draft') {
            setLookupError('Exam locked. Please wait for your instructor to open this room.');
          }
        } else {
          setLookupError(
            `No exam room was found for "${prefillSlug}". Check the link or enter your room code.`,
          );
        }
      })
      .catch(() => {
        // silent; user can still submit code form directly
      });
    return () => {
      cancelled = true;
    };
  }, [prefillSlug]);

  // Always isolate every browser tab with its own sessionStorage student ID,
  // even when multiple laptops or tabs share the exact same signed-in Google account.
  const resolveStudentUid = (examId: string): string => {
    return getOrCreateGuestStudentId(examId);
  };

  const processFoundExam = async (foundExam: ExamDoc) => {
    if (foundExam.status === 'draft') {
      setLookupError('Exam locked. Please wait for your instructor to open this room.');
      return;
    }

    const studentUid = resolveStudentUid(foundExam.id);
    const attempt = await getStudentAttempt(foundExam.id, studentUid);
    if (attempt && attempt.status !== 'in_progress') {
      onOpenReceipt(foundExam, attempt);
      return;
    }

    if (foundExam.status === 'closed' && !attempt) {
      setLookupError('This exam room is closed and no longer accepting new entries.');
      return;
    }

    setLoadedExam(foundExam);
    setExistingAttempt(attempt);
    if (attempt) {
      setStudentName(attempt.studentName);
      setStudentCode(attempt.studentCode);
    }
    setStage('details');
  };

  const handleLookupCode = async (rawCode: string) => {
    const clean = normalizeJoinCode(rawCode);
    setLookupError('');
    setStartError('');
    setWaitingError('');
    setLoadedExam(null);
    setExistingAttempt(null);

    if (clean.length < 4) {
      setLookupError('Enter a valid room code (at least 4 characters).');
      return;
    }

    setLoadingLookup(true);
    try {
      // If student opened a specific simple room link (?room=slug), require the typed Room Code to match THAT room
      let expectedExamId = slugExamId;
      if (prefillSlug && !expectedExamId) {
        const slugFound = await getExamByRoomSlug(prefillSlug);
        if (!slugFound) {
          setLookupError(`No exam room was found for "${prefillSlug}". Check your link.`);
          return;
        }
        expectedExamId = slugFound.roomSlug.examId;
        setSlugExamId(slugFound.roomSlug.examId);
        setSlugTitle(slugFound.exam?.title ?? slugFound.roomSlug.title);
        if (slugFound.locked || slugFound.exam?.status === 'draft') {
          setLookupError('Exam locked. Please wait for your instructor to open this room.');
          return;
        }
      }

      const found = await getExamByJoinCode(clean);
      if (!found) {
        setLookupError('No exam room was found for that code. Double-check and try again.');
        return;
      }
      if (expectedExamId && found.roomCode.examId !== expectedExamId) {
        setLookupError(
          'That room code does not match this exam room. Please check the code and try again.',
        );
        return;
      }
      if (found.locked || !found.exam || found.exam.status === 'draft') {
        setLookupError('Exam locked. Please wait for your instructor to open this room.');
        return;
      }
      await processFoundExam(found.exam);
    } catch (err) {
      setLookupError(
        err instanceof Error
          ? 'Unable to load that room right now. Please try again.'
          : 'Lookup failed.',
      );
    } finally {
      setLoadingLookup(false);
    }
  };

  const onCodeFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleLookupCode(code);
  };

  const launchExamSession = async (examToRun: ExamDoc, attemptOverride: AttemptDoc | null) => {
    const questions = await fetchExamQuestions(examToRun.id);
    if (questions.length === 0) {
      throw new Error('This exam paper has no questions yet. Ask your instructor to add questions.');
    }

    if (examToRun.requireFullscreen && document.documentElement.requestFullscreen) {
      try {
        await document.documentElement.requestFullscreen();
      } catch {
        // Some embedded frames restrict fullscreen; allow continuing safely
      }
    }

    const studentUid = resolveStudentUid(examToRun.id);
    const attempt = attemptOverride
      ? attemptOverride
      : await startStudentAttempt(
          examToRun,
          studentUid,
          studentName.trim().slice(0, LIMITS.STUDENT_NAME_MAX),
          studentCode.trim(),
          questions,
        );

    onStartExam(examToRun, questions, attempt);
  };

  const handleDetailsSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!loadedExam) return;
    setStartError('');

    const cleanName = studentName.trim().slice(0, LIMITS.STUDENT_NAME_MAX);
    if (!cleanName) {
      setStartError('Please type your full name before continuing.');
      return;
    }
    if (!agreedRules) {
      setStartError('Please confirm that you understand the exam rules.');
      return;
    }

    // If this tab already has an in-progress attempt (e.g., browser refreshed mid-exam), resume right away.
    if (existingAttempt) {
      setStarting(true);
      try {
        await launchExamSession(loadedExam, existingAttempt);
      } catch (err) {
        setStartError(
          err instanceof Error
            ? err.message.startsWith('{')
              ? 'Could not resume exam. Please check the room status with your instructor.'
              : err.message
            : 'Could not resume exam.',
        );
      } finally {
        setStarting(false);
      }
      return;
    }

    // Otherwise, hold candidate in the Waiting Room until instructor announces the shared Start Code.
    setWaitingError('');
    setStartCodeInput('');
    setStage('waiting');
  };

  const handleStartCodeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!loadedExam) return;
    setWaitingError('');

    const cleanStartCode = normalizeJoinCode(startCodeInput);
    if (cleanStartCode.length < 4) {
      setWaitingError('Enter the Start Code announced by your instructor.');
      return;
    }

    setStarting(true);
    try {
      const valid = await verifyStartCodeForExam(cleanStartCode, loadedExam.ownerId);
      if (!valid) {
        setWaitingError(
          'That Start Code is incorrect. Wait for your instructor to announce the code and try again.',
        );
        return;
      }
      await launchExamSession(loadedExam, null);
    } catch (err) {
      setWaitingError(
        err instanceof Error
          ? err.message.startsWith('{')
            ? 'Could not start exam. Please check with your instructor.'
            : err.message
          : 'Could not start exam.',
      );
    } finally {
      setStarting(false);
    }
  };

  const handleBackClick = () => {
    if (stage === 'waiting') {
      setWaitingError('');
      setStage('details');
    } else if (stage === 'details') {
      setLoadedExam(null);
      setExistingAttempt(null);
      setAgreedRules(false);
      setStartError('');
      setStage('code');
    } else {
      onBackHome();
    }
  };

  return (
    <main className="max-w-3xl mx-auto px-6 py-12 lg:py-16">
      {(stage !== 'code' || !standalone) && (
        <button
          type="button"
          onClick={handleBackClick}
          className="inline-flex items-center gap-2 text-sm text-neutral-600 hover:text-neutral-950 transition-colors mb-8 rounded-lg px-2 py-1"
        >
          <ArrowLeft className="w-4 h-4" />
          {stage === 'waiting'
            ? 'Edit Candidate Details'
            : stage === 'details'
              ? 'Change Room Code'
              : 'Back to Overview'}
        </button>
      )}

      {stage === 'code' && (
        <div className="border border-neutral-200 rounded-xl p-8 sm:p-10 bg-white">
          {prefillSlug && (
            <p className="text-xs font-mono text-neutral-500 mb-2">
              {slugTitle ? `${slugTitle} · ` : ''}Room link: {prefillSlug}
            </p>
          )}
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950 mb-2">
            {slugTitle ? 'Enter Room Code to Join' : 'Join Exam Room'}
          </h1>
          <p className="text-sm text-neutral-600 mb-8 max-w-lg">
            {prefillSlug
              ? 'Type the 6-character room code provided by your instructor to enter this exam.'
              : 'Type the room code provided by your instructor. You will enter your name and wait for the start code before the timer begins.'}
          </p>

          <form onSubmit={onCodeFormSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="join-code-input"
                className="block text-xs font-medium text-neutral-700 mb-2"
              >
                Room Code
              </label>
              <input
                id="join-code-input"
                type="text"
                autoFocus
                value={code}
                onChange={(e) => {
                  setCode(normalizeJoinCode(e.target.value));
                  if (lookupError) setLookupError('');
                }}
                placeholder="e.g. BIO42K"
                autoComplete="off"
                spellCheck={false}
                maxLength={12}
                className="w-full px-4 py-3.5 text-xl font-mono tracking-[0.25em] border border-neutral-300 rounded-lg bg-white text-neutral-950 placeholder:text-neutral-300 tabular-nums"
              />
            </div>

            {lookupError && (
              <div className="border border-neutral-950 bg-neutral-50 rounded-lg p-3.5 flex items-start gap-2.5 text-sm text-neutral-950">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{lookupError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loadingLookup || code.length < 4}
              className="px-6 py-3 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-300 disabled:text-neutral-500 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
            >
              {loadingLookup ? 'Checking Code...' : 'Join Room'}
            </button>
          </form>
        </div>
      )}

      {stage === 'details' && loadedExam && (
        <div className="border border-neutral-200 rounded-xl bg-white p-8 sm:p-10">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 mb-3">
            <span className="font-mono text-neutral-900 tabular-nums">{loadedExam.joinCode}</span>
            <span aria-hidden="true">·</span>
            <span>{existingAttempt ? 'Resuming attempt' : 'Step 1 of 2 · Candidate details'}</span>
            {loadedExam.shuffleQuestions && (
              <>
                <span aria-hidden="true">·</span>
                <span>Randomized order</span>
              </>
            )}
          </div>

          <h1
            className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950 mb-3"
            style={{ textWrap: 'balance' }}
          >
            {loadedExam.title}
          </h1>
          {loadedExam.description && (
            <p className="text-sm text-neutral-600 leading-relaxed mb-8">
              {loadedExam.description}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 py-5 border-y border-neutral-200 mb-8 text-sm">
            <div className="flex items-start gap-2.5">
              <Clock className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-neutral-950 tabular-nums">
                  {loadedExam.durationMinutes} minutes
                </p>
                <p className="text-xs text-neutral-500">Time limit</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <ListChecks className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-neutral-950 tabular-nums">
                  {loadedExam.questionCount} questions
                </p>
                <p className="text-xs text-neutral-500">Multiple choice</p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Shuffle className="w-4 h-4 text-neutral-500 shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-neutral-950 tabular-nums">
                  {loadedExam.maxViolations} max strikes
                </p>
                <p className="text-xs text-neutral-500">Tab-switch limit</p>
              </div>
            </div>
          </div>

          <div className="border border-neutral-200 bg-neutral-50 rounded-lg p-5 mb-8">
            <div className="flex items-center gap-2 text-sm font-semibold text-neutral-950 mb-2">
              <ShieldAlert className="w-4 h-4" />
              <span>Anti-Cheating Monitoring Active</span>
            </div>
            <ul className="space-y-1.5 text-xs text-neutral-700 leading-relaxed list-disc pl-5">
              <li>
                Switching tabs, minimizing the browser, or moving focus to another window is
                automatically logged with a timestamp and reported to your instructor.
              </li>
              <li>
                {loadedExam.autoSubmitOnMaxViolations
                  ? `Reaching ${loadedExam.maxViolations} violations will lock your paper for 2 minutes until your instructor unlocks it.`
                  : `Your instructor will see every recorded violation after ${loadedExam.maxViolations} warnings.`}
              </li>
              <li>
                Copy, paste, right-click menus, and print shortcuts are disabled during the paper.
              </li>
              {loadedExam.requireFullscreen && (
                <li>
                  Fullscreen mode is requested when starting; exiting fullscreen counts as a
                  violation.
                </li>
              )}
            </ul>
          </div>

          <form onSubmit={handleDetailsSubmit} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="student-name-input"
                  className="block text-xs font-medium text-neutral-700 mb-2"
                >
                  Full Name <span className="text-neutral-400">(required)</span>
                </label>
                <input
                  id="student-name-input"
                  type="text"
                  required
                  autoFocus
                  disabled={Boolean(existingAttempt)}
                  maxLength={LIMITS.STUDENT_NAME_MAX}
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950 disabled:bg-neutral-100 disabled:text-neutral-600"
                />
              </div>
              <div>
                <label
                  htmlFor="student-code-input"
                  className="block text-xs font-medium text-neutral-700 mb-2"
                >
                  Student ID / Roll No. <span className="text-neutral-400">(optional)</span>
                </label>
                <input
                  id="student-code-input"
                  type="text"
                  disabled={Boolean(existingAttempt)}
                  maxLength={LIMITS.STUDENT_CODE_MAX}
                  value={studentCode}
                  onChange={(e) => setStudentCode(e.target.value)}
                  placeholder="e.g. S-2026-14"
                  className="w-full px-3.5 py-2.5 text-sm font-mono border border-neutral-300 rounded-lg bg-white text-neutral-950 disabled:bg-neutral-100 disabled:text-neutral-600"
                />
              </div>
            </div>

            <label className="flex items-start gap-3 text-sm text-neutral-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={agreedRules}
                onChange={(e) => setAgreedRules(e.target.checked)}
                className="mt-1 h-4 w-4 accent-neutral-950 rounded"
              />
              <span>
                I confirm my name is accurate and I agree to keep this tab open until my paper is
                submitted.
              </span>
            </label>

            {startError && (
              <div className="border border-neutral-950 bg-neutral-50 rounded-lg p-3.5 flex items-start gap-2.5 text-sm text-neutral-950">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{startError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={starting || !studentName.trim() || !agreedRules}
              className="w-full sm:w-auto px-8 py-3 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-300 disabled:text-neutral-500 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
            >
              {starting
                ? 'Preparing Paper...'
                : existingAttempt
                  ? 'Resume Exam'
                  : 'Continue to Waiting Room'}
            </button>
          </form>
        </div>
      )}

      {stage === 'waiting' && loadedExam && (
        <div className="border border-neutral-200 rounded-xl bg-white p-8 sm:p-10">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 mb-4">
            <span className="font-mono text-neutral-900 tabular-nums">{loadedExam.joinCode}</span>
            <span aria-hidden="true">·</span>
            <span>Step 2 of 2 · Waiting for start code</span>
          </div>

          <div className="w-11 h-11 rounded-lg bg-neutral-100 border border-neutral-200 flex items-center justify-center text-neutral-950 mb-5">
            <KeyRound className="w-5 h-5" />
          </div>

          <h1
            className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950 mb-2"
            style={{ textWrap: 'balance' }}
          >
            Wait for Instructor Start Code
          </h1>
          <p className="text-sm text-neutral-600 leading-relaxed mb-6 max-w-xl">
            Your details are ready for <span className="font-medium text-neutral-950">{loadedExam.title}</span>.
            Stay on this page until every candidate has finished entering their details. When your
            instructor announces the Start Code, type it below to begin the exam timer.
          </p>

          <div className="border border-neutral-200 rounded-lg bg-neutral-50 px-5 py-4 mb-8 flex flex-wrap items-center justify-between gap-4 text-sm">
            <div>
              <p className="text-xs text-neutral-500 mb-0.5">Candidate</p>
              <p className="font-medium text-neutral-950">
                {studentName.trim()}
                {studentCode.trim() ? (
                  <span className="text-neutral-500 font-mono font-normal"> · {studentCode.trim()}</span>
                ) : null}
              </p>
            </div>
            <div className="text-right tabular-nums">
              <p className="text-xs text-neutral-500 mb-0.5">Paper</p>
              <p className="font-medium text-neutral-950">
                {loadedExam.durationMinutes} min · {loadedExam.questionCount} questions
              </p>
            </div>
          </div>

          <form onSubmit={handleStartCodeSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="start-code-input"
                className="block text-xs font-medium text-neutral-700 mb-2"
              >
                Exam Start Code
              </label>
              <input
                id="start-code-input"
                type="text"
                autoFocus
                required
                value={startCodeInput}
                onChange={(e) => {
                  setStartCodeInput(normalizeJoinCode(e.target.value));
                  if (waitingError) setWaitingError('');
                }}
                placeholder="Enter announced code"
                autoComplete="off"
                spellCheck={false}
                maxLength={12}
                className="w-full px-4 py-3.5 text-xl font-mono tracking-[0.25em] border border-neutral-300 rounded-lg bg-white text-neutral-950 placeholder:text-neutral-300 placeholder:tracking-normal placeholder:text-base tabular-nums"
              />
            </div>

            {waitingError && (
              <div className="border border-neutral-950 bg-neutral-50 rounded-lg p-3.5 flex items-start gap-2.5 text-sm text-neutral-950">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{waitingError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={starting || startCodeInput.length < 4}
              className="w-full sm:w-auto px-8 py-3 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-300 disabled:text-neutral-500 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
            >
              {starting ? 'Starting Exam...' : 'Start Exam Now'}
            </button>
          </form>
        </div>
      )}
    </main>
  );
}
