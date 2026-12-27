import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExamRunner } from './components/ExamRunner';
import { ExamStudio } from './components/ExamStudio';
import { InstructorDashboard } from './components/InstructorDashboard';
import { InstructorGate } from './components/InstructorGate';
import { LandingView } from './components/LandingView';
import { StudentJoinFlow } from './components/StudentJoinFlow';
import { StudentReceipt } from './components/StudentReceipt';
import { TopBar } from './components/TopBar';
import type { AppView } from './types';
import { isValidSlugFormat, normalizeJoinCode, normalizeSlug } from './utils/exam';

function getInitialView(): AppView {
  const params = new URLSearchParams(window.location.search);
  const roomParam = params.get('room');
  if (roomParam) {
    const cleanSlug = normalizeSlug(roomParam);
    if (isValidSlugFormat(cleanSlug)) {
      return { name: 'join', prefillSlug: cleanSlug, standalone: true };
    }
  }
  if (params.has('join')) {
    const rawJoin = params.get('join') ?? '';
    const clean = normalizeJoinCode(rawJoin);
    if (clean.length >= 4) {
      return { name: 'join', prefillCode: clean, standalone: true };
    }
    return { name: 'join', standalone: true };
  }

  const rawPath = window.location.pathname.replace(/^\/+|\/+$/g, '');
  if (rawPath === 'join') {
    return { name: 'join', standalone: true };
  }
  if (rawPath && !rawPath.includes('.') && !rawPath.includes('/')) {
    const cleanSlug = normalizeSlug(rawPath);
    if (isValidSlugFormat(cleanSlug)) {
      return { name: 'join', prefillSlug: cleanSlug, standalone: true };
    }
  }

  return { name: 'landing' };
}

function getUnlockKey(uid: string): string {
  return `proctorsheet_instructor_unlocked_${uid}`;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [view, setView] = useState<AppView>(getInitialView);
  const [lastStudioExamId, setLastStudioExamId] = useState<string | null>(null);
  const [unlockedUid, setUnlockedUid] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        try {
          const isUnlocked = sessionStorage.getItem(getUnlockKey(currentUser.uid)) === '1';
          setUnlockedUid(isUnlocked ? currentUser.uid : null);
        } catch {
          setUnlockedUid(null);
        }
      } else {
        setUnlockedUid(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const handleUnlockInstructor = (uid: string) => {
    try {
      sessionStorage.setItem(getUnlockKey(uid), '1');
    } catch {
      // ignore storage restriction
    }
    setUnlockedUid(uid);
  };

  const handleLockInstructor = () => {
    if (user) {
      try {
        sessionStorage.removeItem(getUnlockKey(user.uid));
      } catch {
        // ignore
      }
    }
    setUnlockedUid(null);
    setView({ name: 'landing' });
  };

  const handleRequireSignIn = async (): Promise<User | null> => {
    try {
      return await signInWithGoogle();
    } catch {
      return null;
    }
  };

  const handleSignOut = async () => {
    if (user) {
      try {
        sessionStorage.removeItem(getUnlockKey(user.uid));
      } catch {
        // ignore
      }
    }
    setUnlockedUid(null);
    await signOutUser();
    setView((prev) =>
      (prev.name === 'join' || prev.name === 'receipt') && prev.standalone
        ? { name: 'join', prefillCode: prev.name === 'join' ? prev.prefillCode : undefined, prefillSlug: prev.name === 'join' ? prev.prefillSlug : undefined, standalone: true }
        : { name: 'landing' },
    );
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-white text-neutral-950 flex items-center justify-center">
        <p className="text-sm text-neutral-500">Loading ProctorSheet...</p>
      </div>
    );
  }

  // Distraction-free full-screen student exam mode
  if (view.name === 'exam') {
    return (
      <ErrorBoundary>
        <ExamRunner
          exam={view.exam}
          questions={view.questions}
          initialAttempt={view.attempt}
          preview={view.preview}
          onExitPreview={() => {
            if (lastStudioExamId) {
              setView({ name: 'studio', examId: lastStudioExamId, tab: 'questions' });
            } else {
              setView({ name: 'instructor' });
            }
          }}
          onFinish={(finalAttempt, meta) => {
            setView({
              name: 'receipt',
              exam: view.exam,
              attempt: finalAttempt,
              preview: meta?.preview,
              standalone: view.standalone,
            });
          }}
        />
      </ErrorBoundary>
    );
  }

  const isStandalone =
    (view.name === 'join' || view.name === 'receipt') && Boolean(view.standalone);

  const activeSection: 'landing' | 'join' | 'instructor' | 'studio' =
    view.name === 'join' || view.name === 'receipt'
      ? 'join'
      : view.name === 'studio'
        ? 'studio'
        : view.name === 'instructor'
          ? 'instructor'
          : 'landing';

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-white text-neutral-950 flex flex-col">
        <TopBar
          user={user}
          activeSection={activeSection}
          standalone={isStandalone}
          onNavigateHome={() => setView({ name: 'landing' })}
          onNavigateJoin={() => setView({ name: 'join' })}
          onNavigateInstructor={() => setView({ name: 'instructor' })}
          onSignIn={() => void handleRequireSignIn()}
          onSignOut={() => void handleSignOut()}
        />

        <div className="flex-1">
          {view.name === 'landing' && (
            <LandingView
              onJoinWithCode={(code) =>
                setView({ name: 'join', prefillCode: code || undefined })
              }
              onOpenInstructor={() => setView({ name: 'instructor' })}
            />
          )}

          {view.name === 'join' && (
            <StudentJoinFlow
              user={user}
              prefillCode={view.prefillCode}
              prefillSlug={view.prefillSlug}
              standalone={view.standalone}
              onBackHome={() => setView({ name: 'landing' })}
              onStartExam={(exam, questions, attempt) =>
                setView({
                  name: 'exam',
                  exam,
                  questions,
                  attempt,
                  standalone: view.standalone,
                })
              }
              onOpenReceipt={(exam, attempt) =>
                setView({
                  name: 'receipt',
                  exam,
                  attempt,
                  standalone: view.standalone,
                })
              }
            />
          )}

          {view.name === 'instructor' &&
            (user ? (
              <InstructorGate
                user={user}
                unlocked={unlockedUid === user.uid}
                onUnlock={() => handleUnlockInstructor(user.uid)}
                onBackHome={() => setView({ name: 'join' })}
              >
                <InstructorDashboard
                  user={user}
                  onRequireSignIn={handleRequireSignIn}
                  onLockConsole={handleLockInstructor}
                  onOpenExam={(examId, tab) => {
                    setLastStudioExamId(examId);
                    setView({ name: 'studio', examId, tab });
                  }}
                />
              </InstructorGate>
            ) : (
              <InstructorDashboard
                user={null}
                onRequireSignIn={handleRequireSignIn}
                onLockConsole={handleLockInstructor}
                onOpenExam={() => undefined}
              />
            ))}

          {view.name === 'studio' && user && (
            <InstructorGate
              user={user}
              unlocked={unlockedUid === user.uid}
              onUnlock={() => handleUnlockInstructor(user.uid)}
              onBackHome={() => setView({ name: 'join' })}
            >
              <ExamStudio
                examId={view.examId}
                initialTab={view.tab}
                ownerUid={user.uid}
                onBack={() => setView({ name: 'instructor' })}
                onPreviewExam={(exam, questions, attempt) => {
                  setLastStudioExamId(exam.id);
                  setView({ name: 'exam', exam, questions, attempt, preview: true });
                }}
              />
            </InstructorGate>
          )}

          {view.name === 'receipt' && (
            <StudentReceipt
              exam={view.exam}
              initialAttempt={view.attempt}
              preview={view.preview}
              standalone={view.standalone}
              onReturnHome={() => {
                if (view.preview && lastStudioExamId) {
                  setView({ name: 'studio', examId: lastStudioExamId, tab: 'questions' });
                } else if (view.standalone) {
                  setView({ name: 'join', standalone: true });
                } else {
                  setView({ name: 'landing' });
                }
              }}
            />
          )}
        </div>

        <footer className="border-t border-neutral-200 py-6 px-6">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-neutral-500">
            <span>ProctorSheet</span>
            <span>
              {isStandalone
                ? 'Exam room entry'
                : 'Timed MCQ assessments · Isolated answer keys · Real-time proctoring'}
            </span>
          </div>
        </footer>
      </div>
    </ErrorBoundary>
  );
}
