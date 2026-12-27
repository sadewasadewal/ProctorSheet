import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { Lock, ShieldCheck } from 'lucide-react';
import {
  getInstructorConfig,
  setInstructorPassword,
  verifyInstructorPassword,
} from '../services/examService';

interface InstructorGateProps {
  user: User;
  unlocked: boolean;
  onUnlock: () => void;
  onBackHome: () => void;
  children: ReactNode;
}

export function InstructorGate({
  user,
  unlocked,
  onUnlock,
  onBackHome,
  children,
}: InstructorGateProps) {
  const [checking, setChecking] = useState(true);
  const [hasPassword, setHasPassword] = useState(false);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [issuedStartCode, setIssuedStartCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (unlocked) {
      setChecking(false);
      return;
    }
    let cancelled = false;
    setChecking(true);
    getInstructorConfig(user.uid)
      .then((cfg) => {
        if (!cancelled) {
          setHasPassword(Boolean(cfg));
        }
      })
      .catch(() => {
        if (!cancelled) setError('Unable to check instructor password settings.');
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user.uid, unlocked]);

  if (unlocked) {
    return <>{children}</>;
  }

  if (checking) {
    return (
      <main className="max-w-md mx-auto px-6 py-24 text-center text-sm text-neutral-500">
        Verifying instructor access...
      </main>
    );
  }

  if (issuedStartCode) {
    const handleCopy = async () => {
      try {
        await navigator.clipboard.writeText(issuedStartCode);
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 1800);
      } catch {
        // ignore
      }
    };

    return (
      <main className="max-w-md mx-auto px-6 py-16 lg:py-24">
        <div className="border border-neutral-200 bg-white p-8 rounded-xl">
          <div className="w-10 h-10 rounded-lg bg-neutral-100 border border-neutral-200 flex items-center justify-center text-neutral-950 mb-5">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-neutral-950 mb-1.5">
            Your Shared Exam Start Code
          </h1>
          <p className="text-sm text-neutral-600 leading-relaxed mb-6">
            This code stays the same for every exam you create. Announce it only after all
            candidates have entered their details and are waiting to begin.
          </p>

          <div className="border border-neutral-300 rounded-lg bg-neutral-50 px-4 py-4 mb-6 flex items-center justify-between gap-3">
            <span className="font-mono text-2xl font-semibold tracking-[0.25em] text-neutral-950 tabular-nums">
              {issuedStartCode}
            </span>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="px-3.5 py-2 text-xs font-medium border border-neutral-300 bg-white text-neutral-950 hover:border-neutral-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {copiedCode ? 'Copied' : 'Copy'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setIssuedStartCode(null);
              onUnlock();
            }}
            className="w-full py-2.5 px-4 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg transition-colors whitespace-nowrap"
          >
            Continue to Instructor Dashboard
          </button>
        </div>
      </main>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (hasPassword) {
      if (!password) {
        setError('Enter your instructor password.');
        return;
      }
      setSubmitting(true);
      try {
        const ok = await verifyInstructorPassword(user.uid, password);
        if (!ok) {
          setError('Incorrect password. Access denied.');
          return;
        }
        setPassword('');
        onUnlock();
      } catch {
        setError('Could not verify password. Please try again.');
      } finally {
        setSubmitting(false);
      }
    } else {
      if (password.length < 6) {
        setError('Choose a password with at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const startCode = await setInstructorPassword(user.uid, password, false);
        setPassword('');
        setConfirmPassword('');
        if (startCode) {
          setIssuedStartCode(startCode);
        } else {
          onUnlock();
        }
      } catch {
        setError('Could not save your password. Please try again.');
      } finally {
        setSubmitting(false);
      }
    }
  };

  return (
    <main className="max-w-md mx-auto px-6 py-16 lg:py-24">
      <div className="border border-neutral-200 bg-white p-8 rounded-xl">
        <div className="w-10 h-10 rounded-lg bg-neutral-100 border border-neutral-200 flex items-center justify-center text-neutral-950 mb-5">
          {hasPassword ? <Lock className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
        </div>

        <h1 className="text-xl font-semibold tracking-tight text-neutral-950 mb-1.5">
          {hasPassword ? 'Instructor Password Required' : 'Set Instructor Password'}
        </h1>
        <p className="text-sm text-neutral-600 leading-relaxed mb-6">
          {hasPassword
            ? 'Enter your console password to unlock exam management and answer keys.'
            : 'Create a password to protect your Instructor section from candidate access.'}
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="instructor-password"
              className="block text-xs font-medium text-neutral-700 mb-1.5"
            >
              {hasPassword ? 'Password' : 'New Password (min 6 characters)'}
            </label>
            <input
              id="instructor-password"
              type="password"
              required
              autoFocus
              autoComplete={hasPassword ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
            />
          </div>

          {!hasPassword && (
            <div>
              <label
                htmlFor="instructor-password-confirm"
                className="block text-xs font-medium text-neutral-700 mb-1.5"
              >
                Confirm Password
              </label>
              <input
                id="instructor-password-confirm"
                type="password"
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
              />
            </div>
          )}

          {error && (
            <p className="text-xs font-medium text-neutral-950 bg-neutral-100 border border-neutral-950 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-400 rounded-lg transition-colors whitespace-nowrap"
          >
            {submitting
              ? hasPassword
                ? 'Unlocking...'
                : 'Saving Password...'
              : hasPassword
                ? 'Unlock Console'
                : 'Save Password & Continue'}
          </button>

          <button
            type="button"
            onClick={onBackHome}
            className="w-full py-2.5 px-4 text-xs font-medium text-neutral-700 border border-neutral-300 hover:border-neutral-950 rounded-lg transition-colors whitespace-nowrap"
          >
            Back to Join Exam
          </button>
        </form>
      </div>
    </main>
  );
}
