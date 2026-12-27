import { useState, type FormEvent } from 'react';
import { ArrowRight } from 'lucide-react';
import { normalizeJoinCode } from '../utils/exam';

interface LandingViewProps {
  onJoinWithCode: (code: string) => void;
  onOpenInstructor: () => void;
}

export function LandingView({ onJoinWithCode, onOpenInstructor }: LandingViewProps) {
  const [code, setCode] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = normalizeJoinCode(code);
    if (clean.length >= 4) {
      onJoinWithCode(clean);
    }
  };

  return (
    <main className="bg-white">
      <section className="max-w-6xl mx-auto px-6 pt-20 pb-20 lg:pt-28 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center">
            <h1
              className="animate-headline-focus text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight text-neutral-950 leading-[1.12] mb-6"
              style={{ textWrap: 'balance' }}
            >
              Focused, fair{' '}
              <span className="font-script font-normal tracking-normal text-[1.28em] leading-none inline-block px-0.5 align-baseline">
                online
              </span>{' '}
              examinations.
            </h1>
            <p className="text-base sm:text-lg text-neutral-600 leading-relaxed max-w-xl mb-10">
              Built for classrooms of 15 to 20 students and beyond. Share a join link or room code,
              shuffle question orders per student, monitor progress live, and enforce strict
              tab-switching detection.
            </p>
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onOpenInstructor}
                className="px-6 py-3 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                Open Instructor Console
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onJoinWithCode('')}
                className="px-6 py-3 text-sm font-medium text-neutral-950 border border-neutral-300 hover:border-neutral-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Student Entry
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-center">
            <form
              onSubmit={handleSubmit}
              className="border border-neutral-200 rounded-xl bg-neutral-50 p-8"
            >
              <h2 className="text-lg font-semibold tracking-tight text-neutral-950 mb-1">
                Join an Exam Room
              </h2>
              <p className="text-sm text-neutral-600 mb-6">
                Enter the 6-character code shared by your instructor.
              </p>
              <label
                htmlFor="landing-join-code"
                className="block text-xs font-medium text-neutral-700 mb-2"
              >
                Room Code
              </label>
              <input
                id="landing-join-code"
                type="text"
                value={code}
                onChange={(e) => setCode(normalizeJoinCode(e.target.value))}
                placeholder="EXAM4K"
                autoComplete="off"
                spellCheck={false}
                maxLength={12}
                className="w-full px-4 py-3 text-lg font-mono tracking-[0.22em] text-neutral-950 bg-white border border-neutral-300 rounded-lg placeholder:text-neutral-300 mb-4 tabular-nums"
              />
              <button
                type="submit"
                disabled={code.length < 4}
                className="w-full py-3 px-4 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-300 disabled:text-neutral-500 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap"
              >
                Continue to Room
              </button>
              <p className="mt-4 text-xs text-neutral-500">
                You will enter your full name and review rules before the timer begins.
              </p>
            </form>
          </div>
        </div>
      </section>

      <section className="border-t border-neutral-200">
        <div className="max-w-6xl mx-auto px-6 py-20">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-10">
            <div>
              <p className="text-xs font-mono text-neutral-500 mb-3 tabular-nums">01</p>
              <h3 className="text-base font-semibold text-neutral-950 mb-2">
                Shuffled MCQ Papers
              </h3>
              <p className="text-sm text-neutral-600 leading-relaxed">
                Randomize question and option order per student automatically so adjacent screens
                never share the same sequence.
              </p>
            </div>
            <div>
              <p className="text-xs font-mono text-neutral-500 mb-3 tabular-nums">02</p>
              <h3 className="text-base font-semibold text-neutral-950 mb-2">
                Timer and Progress Bar
              </h3>
              <p className="text-sm text-neutral-600 leading-relaxed">
                A pinned header displays exact remaining time alongside how many questions are
                finished and how many remain.
              </p>
            </div>
            <div>
              <p className="text-xs font-mono text-neutral-500 mb-3 tabular-nums">03</p>
              <h3 className="text-base font-semibold text-neutral-950 mb-2">
                Tab-Switch Detection
              </h3>
              <p className="text-sm text-neutral-600 leading-relaxed">
                Tracks tab hides, window blur, fullscreen exits, and copy shortcuts with
                timestamped strike logs and auto-submission.
              </p>
            </div>
            <div>
              <p className="text-xs font-mono text-neutral-500 mb-3 tabular-nums">04</p>
              <h3 className="text-base font-semibold text-neutral-950 mb-2">
                Live Cohort Monitor
              </h3>
              <p className="text-sm text-neutral-600 leading-relaxed">
                Watch 15–20+ students join and answer in real time, grade against an isolated
                answer key, and export CSV results.
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
