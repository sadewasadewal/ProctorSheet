import type { User } from 'firebase/auth';

interface TopBarProps {
  user: User | null;
  activeSection: 'landing' | 'join' | 'instructor' | 'studio';
  standalone?: boolean;
  onNavigateHome: () => void;
  onNavigateJoin: () => void;
  onNavigateInstructor: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function TopBar({
  user,
  activeSection,
  standalone = false,
  onNavigateHome,
  onNavigateJoin,
  onNavigateInstructor,
  onSignIn,
  onSignOut,
}: TopBarProps) {
  if (standalone) {
    return (
      <header className="w-full border-b border-neutral-200 bg-white sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <span className="text-base font-semibold tracking-tight text-neutral-950 whitespace-nowrap shrink-0">
            ProctorSheet
          </span>

          <div className="flex items-center gap-3 shrink-0">
            {user ? (
              <button
                type="button"
                onClick={onSignOut}
                className="px-4 py-2 text-xs font-medium text-neutral-950 border border-neutral-300 hover:border-neutral-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
                title={user.email ?? 'Signed in'}
              >
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                className="px-4 py-2 text-xs font-medium text-white bg-neutral-950 hover:bg-neutral-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>
    );
  }

  return (
    <header className="w-full border-b border-neutral-200 bg-white sticky top-0 z-30">
      <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={onNavigateHome}
          className="text-base font-semibold tracking-tight text-neutral-950 whitespace-nowrap shrink-0 rounded-md px-1 py-0.5"
        >
          ProctorSheet
        </button>

        <nav className="hidden sm:flex items-center gap-6 text-sm text-neutral-600">
          <button
            type="button"
            onClick={onNavigateHome}
            className={`whitespace-nowrap shrink-0 rounded-md px-2 py-1 transition-colors ${
              activeSection === 'landing'
                ? 'text-neutral-950 font-medium underline underline-offset-4'
                : 'hover:text-neutral-950'
            }`}
          >
            Overview
          </button>
          <button
            type="button"
            onClick={onNavigateJoin}
            className={`whitespace-nowrap shrink-0 rounded-md px-2 py-1 transition-colors ${
              activeSection === 'join'
                ? 'text-neutral-950 font-medium underline underline-offset-4'
                : 'hover:text-neutral-950'
            }`}
          >
            Join Exam
          </button>
          <button
            type="button"
            onClick={onNavigateInstructor}
            className={`whitespace-nowrap shrink-0 rounded-md px-2 py-1 transition-colors ${
              activeSection === 'instructor' || activeSection === 'studio'
                ? 'text-neutral-950 font-medium underline underline-offset-4'
                : 'hover:text-neutral-950'
            }`}
          >
            Instructor
          </button>
        </nav>

        <div className="flex items-center gap-4 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              className="px-4 py-2 text-xs font-medium text-neutral-950 border border-neutral-300 hover:border-neutral-950 rounded-lg transition-colors whitespace-nowrap shrink-0"
              title={user.email ?? 'Signed in'}
            >
              Sign out
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="px-4 py-2 text-xs font-medium text-white bg-neutral-950 hover:bg-neutral-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Sign in
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
