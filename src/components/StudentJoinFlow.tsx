import { useEffect, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import { ArrowLeft, AlertTriangle, ShieldAlert, Clock, ListChecks, Shuffle } from 'lucide-react';
import {
  fetchExamQuestions,
  getExamByJoinCode,
  getExamByRoomSlug,
  getStudentAttempt,
  startStudentAttempt,
} from '../services/examService';
import { LIMITS, type AttemptDoc, type ExamDoc, type QuestionDoc } from '../types';
import { normalizeJoinCode } from '../utils/exam';

interface StudentJoinFlowProps {
  user: User | null;
  prefillCode?: string;
  prefillSlug?: string;
  standalone?: boolean;
  onRequireSignIn: () => Promise<User | null>;
  onBackHome: () => void;
  onStartExam: (exam: ExamDoc, questions: QuestionDoc[], attempt: AttemptDoc) => void;
  onOpenReceipt: (exam: ExamDoc, attempt: AttemptDoc) => void;
}

export function StudentJoinFlow({
  user,
  prefillCode,
  prefillSlug,
  standalone = false,
  onRequireSignIn,
  onBackHome,
  onStartExam,
  onOpenReceipt,
}: StudentJoinFlowProps) {
  const [code, setCode] = useState(normalizeJoinCode(prefillCode ?? ''));
  const [loadingLookup, setLoadingLookup] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [loadedExam, setLoadedExam] = useState<ExamDoc | null>(null);
  const [existingAttempt, setExistingAttempt] = useState<AttemptDoc | null>(null);

  const [studentName, setStudentName] = useState(user?.displayName ?? '');
  const [studentCode, setStudentCode] = useState('');
  const [agreedRules, setAgreedRules] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');

  useEffect(() => {
    if (user?.displayName && !studentName) {
      setStudentName(user.displayName);
    }
  }, [user, studentName]);

  const processFoundExam = async (foundExam: ExamDoc, currentUser: User) => {
    if (foundExam.status === 'draft') {
      setLookupError('This exam room is still in draft mode and not open yet.');
      return;
    }

    const attempt = await getStudentAttempt(foundExam.id, currentUser.uid);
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
  };

  const handleLookupCode = async (rawCode: string, activeUser: User | null) => {
    const clean = normalizeJoinCode(rawCode);
    setLookupError('');
    setStartError('');
    setLoadedExam(null);
    setExistingAttempt(null);

    if (clean.length < 4) {
      setLookupError('Enter a valid room code (at least 4 characters).');
      return;
    }

    let currentUser = activeUser;
    if (!currentUser) {
      currentUser = await onRequireSignIn();
      if (!currentUser) {
        setLookupError('Sign in is required to verify your exam attempt.');
        return;
      }
    }

    setLoadingLookup(true);
    try {
      const found = await getExamByJoinCode(clean);
      if (!found) {
        setLookupError('No exam room was found for that code. Double-check and try again.');
        return;
      }
      await processFoundExam(found.exam, currentUser);
    } catch (err) {
      setLookupError(
        err instanceof Error ? 'Unable to load that room right now. Please try again.' : 'Lookup failed.',
      );
    } finally {
      setLoadingLookup(false);
    }
  };

  const handleLookupSlug = async (rawSlug: string, activeUser: User) => {
    setLookupError('');
    setStartError('');
    setLoadedExam(null);
    setExistingAttempt(null);
    setLoadingLookup(true);
    try {
      const found = await getExamByRoomSlug(rawSlug);
      if (!found) {
        setLookupError(`No exam room was found for "${rawSlug}". Enter your 6-character room code below.`);
        return;
      }
      setCode(found.exam.joinCode);
      await processFoundExam(found.exam, activeUser);
    } catch {
      setLookupError('Unable to load that exam room link right now.');
    } finally {
      setLoadingLookup(false);
    }
  };

  useEffect(() => {
    if (!user || loadedExam || loadingLookup || lookupError) return;
    if (prefillSlug) {
      void handleLookupSlug(prefillSlug, user);
    } else if (prefillCode) {
      void handleLookupCode(prefillCode, user);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillCode, prefillSlug, user]);

  const onCodeFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleLookupCode(code, user);
  };

  const handleStart = async (e: FormEvent) => {
    e.preventDefault();
    if (!loadedExam) return;
    setStartError('');

    let currentUser = user;
    if (!currentUser) {
      currentUser = await onRequireSignIn();
      if (!currentUser) return;
    }

    const cleanName = studentName.trim().slice(0, LIMITS.STUDENT_NAME_MAX);
    if (!cleanName) {
      setStartError('Please type your full name before starting.');
      return;
    }
    if (!agreedRules) {
      setStartError('Please confirm that you understand the exam rules.');
      return;
    }

    setStarting(true);
    try {
      const questions = await fetchExamQuestions(loadedExam.id);
      if (questions.length === 0) {
        setStartError('This exam paper has no questions yet. Ask your instructor to add questions.');
        return;
      }

      if (loadedExam.requireFullscreen && document.documentElement.requestFullscreen) {
        try {
          await document.documentElement.requestFullscreen();
        } catch {
          // Some embedded frames restrict fullscreen; allow continuing safely
        }
      }

      const attempt = existingAttempt
        ? existingAttempt
        : await startStudentAttempt(
            loadedExam,
            currentUser.uid,
            cleanName,
            studentCode.trim(),
            questions,
          );

      onStartExam(loadedExam, questions, attempt);
    } catch (err) {
      setStartError(
        err instanceof Error
          ? err.message.startsWith('{')
            ? 'Could not start exam. Please check the room status with your instructor.'
            : err.message
          : 'Could not start exam.',
      );
    } finally {
      setStarting(false);
    }
  };

  return (
    <main className="max-w-3xl mx-auto px-6 py-12 lg:py-16">
      {(loadedExam || !standalone) && (
        <button
          type="button"
          onClick={() => {
            if (loadedExam) {
              setLoadedExam(null);
              setExistingAttempt(null);
              setAgreedRules(false);
            } else {
              onBackHome();
            }
          }}
          className="inline-flex items-center gap-2 text-sm text-neutral-600 hover:text-neutral-950 transition-colors mb-8 rounded-lg px-2 py-1"
        >
          <ArrowLeft className="w-4 h-4" />
          {loadedExam ? 'Change Room Code' : 'Back to Overview'}
        </button>
      )}

      {!loadedExam ? (
        <div className="border border-neutral-200 rounded-xl p-8 sm:p-10 bg-white">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950 mb-2">
            Enter Exam Room
          </h1>
          <p className="text-sm text-neutral-600 mb-8 max-w-lg">
            {prefillSlug
              ? `Direct exam link: ${prefillSlug}. Sign in below to enter your paper.`
              : 'Type the join code provided by your instructor. You will see the paper rules and enter your name before the countdown begins.'}
          </p>

          {!user && (
            <div className="border border-neutral-200 bg-neutral-50 rounded-lg p-4 mb-6 text-sm text-neutral-700 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <span>Sign in with Google first to record your verified attempt.</span>
              <button
                type="button"
                onClick={() => void onRequireSignIn()}
                className="px-4 py-2 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Sign in with Google
              </button>
            </div>
          )}

          {loadingLookup && prefillSlug ? (
            <p className="text-sm text-neutral-500 py-4">Opening exam room...</p>
          ) : (
            <form onSubmit={onCodeFormSubmit} className="space-y-5">
              <div>
                <label
                  htmlFor="join-code-input"
                  className="block text-xs font-medium text-neutral-700 mb-2"
                >
                  Room Join Code
                </label>
                <input
                  id="join-code-input"
                  type="text"
                  value={code}
                  onChange={(e) => setCode(normalizeJoinCode(e.target.value))}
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
                {loadingLookup ? 'Checking Room...' : 'Find Exam Room'}
              </button>
            </form>
          )}
        </div>
      ) : (
        <div className="border border-neutral-200 rounded-xl bg-white p-8 sm:p-10">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-500 mb-3">
            <span className="font-mono text-neutral-900 tabular-nums">{loadedExam.joinCode}</span>
            <span aria-hidden="true">·</span>
            <span>{loadedExam.status === 'open' ? 'Room open' : 'Resuming attempt'}</span>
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
                  ? `Reaching ${loadedExam.maxViolations} violations will automatically lock and submit your paper.`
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

          <form onSubmit={handleStart} className="space-y-5">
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
                  : 'Start Exam Now'}
            </button>
          </form>
        </div>
      )}
    </main>
  );
}
