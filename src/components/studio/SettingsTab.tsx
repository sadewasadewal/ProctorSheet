import { useState, type FormEvent } from 'react';
import { Check, Copy, RefreshCw, Trash2 } from 'lucide-react';
import {
  deleteExam,
  regenerateJoinCode,
  updateExamRoomSlug,
  updateExamSettings,
} from '../../services/examService';
import { LIMITS, type ExamDoc, type ExamStatus } from '../../types';
import { buildJoinLink, buildJoinPortalLink, buildRoomSlugLink, normalizeSlug } from '../../utils/exam';

interface SettingsTabProps {
  exam: ExamDoc;
  onRefresh: () => Promise<void>;
  onDeleted: () => void;
}

export function SettingsTab({ exam, onRefresh, onDeleted }: SettingsTabProps) {
  const [title, setTitle] = useState(exam.title);
  const [description, setDescription] = useState(exam.description);
  const [durationMinutes, setDurationMinutes] = useState(exam.durationMinutes);
  const [status, setStatus] = useState<ExamStatus>(exam.status);
  const [maxStudents, setMaxStudents] = useState(exam.maxStudents);
  const [shuffleQuestions, setShuffleQuestions] = useState(exam.shuffleQuestions);
  const [shuffleOptions, setShuffleOptions] = useState(exam.shuffleOptions);
  const [maxViolations, setMaxViolations] = useState(exam.maxViolations);
  const [autoSubmitOnMaxViolations, setAutoSubmitOnMaxViolations] = useState(
    exam.autoSubmitOnMaxViolations,
  );
  const [requireFullscreen, setRequireFullscreen] = useState(exam.requireFullscreen);
  const [resultsPublished, setResultsPublished] = useState(exam.resultsPublished);
  const [allowAnswerReview, setAllowAnswerReview] = useState(Boolean(exam.allowAnswerReview));

  const [slugInput, setSlugInput] = useState(exam.roomSlug ?? '');
  const [savingSlug, setSavingSlug] = useState(false);
  const [slugMessage, setSlugMessage] = useState('');
  const [slugError, setSlugError] = useState('');
  const [copiedSlugLink, setCopiedSlugLink] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedPortalLink, setCopiedPortalLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const joinPortalLink = buildJoinPortalLink();
  const joinLink = buildJoinLink(exam.joinCode);
  const simpleLink = exam.roomSlug ? buildRoomSlugLink(exam.roomSlug) : '';

  const handleSaveSlug = async () => {
    setSlugError('');
    setSlugMessage('');
    setSavingSlug(true);
    try {
      const saved = await updateExamRoomSlug(exam, slugInput);
      setSlugInput(saved);
      await onRefresh();
      setSlugMessage(
        saved ? 'Simple redirect link saved.' : 'Simple redirect link removed.',
      );
      window.setTimeout(() => setSlugMessage(''), 2500);
    } catch (err) {
      setSlugError(err instanceof Error ? err.message : 'Unable to save simple room name.');
    } finally {
      setSavingSlug(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      await updateExamSettings(exam, {
        title,
        description,
        durationMinutes,
        status,
        maxStudents,
        shuffleQuestions,
        shuffleOptions,
        maxViolations,
        autoSubmitOnMaxViolations,
        requireFullscreen,
        resultsPublished,
        allowAnswerReview,
      });
      await onRefresh();
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2200);
    } finally {
      setSaving(false);
    }
  };

  const handleRegenerateCode = async () => {
    setRegenerating(true);
    try {
      await regenerateJoinCode(exam);
      await onRefresh();
    } finally {
      setRegenerating(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteExam(exam);
      onDeleted();
    } finally {
      setDeleting(false);
    }
  };

  const copyText = async (value: string, kind: 'link' | 'code' | 'slug' | 'portal') => {
    try {
      await navigator.clipboard.writeText(value);
      if (kind === 'link') {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 1800);
      } else if (kind === 'portal') {
        setCopiedPortalLink(true);
        window.setTimeout(() => setCopiedPortalLink(false), 1800);
      } else if (kind === 'slug') {
        setCopiedSlugLink(true);
        window.setTimeout(() => setCopiedSlugLink(false), 1800);
      } else {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 1800);
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-10 max-w-3xl">
      {/* Shareable Room Link & Simple Name Redirect */}
      <section className="border border-neutral-200 rounded-xl bg-neutral-50 p-6 sm:p-8 space-y-6">
        <div>
          <h3 className="text-base font-semibold text-neutral-950">Student Access Links</h3>
          <p className="text-xs text-neutral-600 mt-1">
            All student links open the standalone Join Exam page directly with no access to the main dashboard or Instructor tab.
          </p>
        </div>

        {/* Generic Simple Join Page Link */}
        <div className="space-y-2 pb-5 border-b border-neutral-200">
          <label htmlFor="portal-link-input" className="block text-xs font-medium text-neutral-700">
            Simple Join Page Link (Students type Room Code)
          </label>
          <div className="flex">
            <input
              id="portal-link-input"
              type="text"
              readOnly
              value={joinPortalLink}
              className="flex-1 min-w-0 px-3 py-2 text-xs font-mono border border-neutral-300 rounded-l-lg bg-white text-neutral-900"
            />
            <button
              type="button"
              onClick={() => void copyText(joinPortalLink, 'portal')}
              className="px-4 py-2 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-r-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {copiedPortalLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedPortalLink ? 'Copied' : 'Copy'}
            </button>
          </div>
          <p className="text-xs text-neutral-500">
            Share this short link and announce the 6-character room code below so students enter the code and join directly.
          </p>
        </div>

        {/* Custom Simple Room Name */}
        <div className="space-y-2.5 pb-5 border-b border-neutral-200">
          <label htmlFor="simple-slug-input" className="block text-xs font-medium text-neutral-700">
            Simple Room Name (Custom Redirect Link)
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="simple-slug-input"
              type="text"
              value={slugInput}
              onChange={(e) => setSlugInput(normalizeSlug(e.target.value))}
              placeholder="e.g. biology-midterm or grade10-math"
              maxLength={40}
              className="flex-1 min-w-0 px-3.5 py-2 text-sm font-mono border border-neutral-300 rounded-lg bg-white text-neutral-950"
            />
            <button
              type="button"
              onClick={() => void handleSaveSlug()}
              disabled={savingSlug}
              className="px-4 py-2 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-400 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {savingSlug ? 'Saving...' : 'Save Room Name'}
            </button>
          </div>
          <p className="text-xs text-neutral-500">
            Use 3–40 lowercase letters, numbers, or hyphens. Students opening this link still must enter the matching room code to join. Clear and save to remove it.
          </p>
          {slugError && <p className="text-xs font-medium text-neutral-950">{slugError}</p>}
          {slugMessage && <p className="text-xs font-medium text-neutral-700">{slugMessage}</p>}

          {simpleLink && (
            <div className="flex pt-1">
              <input
                type="text"
                readOnly
                value={simpleLink}
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono border border-neutral-300 rounded-l-lg bg-white text-neutral-900"
              />
              <button
                type="button"
                onClick={() => void copyText(simpleLink, 'slug')}
                className="px-4 py-2 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-r-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {copiedSlugLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedSlugLink ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-neutral-700 mb-1.5">
              Direct Join Link (Code pre-filled)
            </label>
            <div className="flex">
              <input
                type="text"
                readOnly
                value={joinLink}
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono border border-neutral-300 rounded-l-lg bg-white text-neutral-900"
              />
              <button
                type="button"
                onClick={() => void copyText(joinLink, 'link')}
                className="px-4 py-2 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-r-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLink ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1.5">
              Room Code
            </label>
            <div className="flex">
              <input
                type="text"
                readOnly
                value={exam.joinCode}
                className="w-full min-w-0 px-3 py-2 text-sm font-mono font-semibold tracking-[0.2em] border border-neutral-300 rounded-l-lg bg-white text-neutral-950 tabular-nums"
              />
              <button
                type="button"
                onClick={() => void copyText(exam.joinCode, 'code')}
                className="px-3 py-2 border-y border-r border-neutral-300 rounded-r-lg bg-white text-neutral-700 hover:text-neutral-950 shrink-0"
                title="Copy code"
                aria-label="Copy room code"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleRegenerateCode()}
          disabled={regenerating}
          className="text-xs font-medium text-neutral-700 hover:text-neutral-950 inline-flex items-center gap-1.5 underline underline-offset-4 disabled:opacity-50 rounded-md px-1 py-0.5"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? 'animate-spin' : ''}`} />
          Regenerate join code (invalidates previous code link)
        </button>
      </section>

      {/* Configuration form */}
      <form onSubmit={handleSave} className="space-y-8">
        <div className="space-y-4">
          <h3 className="text-base font-semibold text-neutral-950 pb-2 border-b border-neutral-200">
            Paper &amp; Timing
          </h3>

          <div>
            <label htmlFor="s-title" className="block text-xs font-medium text-neutral-700 mb-1.5">
              Exam Title
            </label>
            <input
              id="s-title"
              type="text"
              required
              maxLength={LIMITS.TITLE_MAX}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
            />
          </div>

          <div>
            <label htmlFor="s-desc" className="block text-xs font-medium text-neutral-700 mb-1.5">
              Instructions shown before starting
            </label>
            <textarea
              id="s-desc"
              rows={3}
              maxLength={LIMITS.DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950 resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="s-status" className="block text-xs font-medium text-neutral-700 mb-1.5">
                Room Status
              </label>
              <select
                id="s-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ExamStatus)}
                className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
              >
                <option value="draft">Locked (students cannot log in)</option>
                <option value="open">Open (students can join)</option>
                <option value="closed">Closed (no new entries)</option>
              </select>
            </div>
            <div>
              <label htmlFor="s-duration" className="block text-xs font-medium text-neutral-700 mb-1.5">
                Time Limit (minutes)
              </label>
              <input
                id="s-duration"
                type="number"
                min={LIMITS.DURATION_MIN}
                max={LIMITS.DURATION_MAX}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-neutral-300 rounded-lg bg-white text-neutral-950 tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="s-max-students" className="block text-xs font-medium text-neutral-700 mb-1.5">
                Room Capacity
              </label>
              <input
                id="s-max-students"
                type="number"
                min={LIMITS.MAX_STUDENTS_MIN}
                max={LIMITS.MAX_STUDENTS_MAX}
                value={maxStudents}
                onChange={(e) => setMaxStudents(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-neutral-300 rounded-lg bg-white text-neutral-950 tabular-nums"
              />
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <h3 className="text-base font-semibold text-neutral-950 pb-2 border-b border-neutral-200">
            Anti-Cheating &amp; Randomization
          </h3>

          <div className="space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={shuffleQuestions}
                onChange={(e) => setShuffleQuestions(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-neutral-950 rounded"
              />
              <div>
                <p className="text-sm font-medium text-neutral-950">Shuffle question order per student</p>
                <p className="text-xs text-neutral-500">
                  Each student receives a unique deterministic sequence that stays stable if they refresh.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={shuffleOptions}
                onChange={(e) => setShuffleOptions(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-neutral-950 rounded"
              />
              <div>
                <p className="text-sm font-medium text-neutral-950">Shuffle answer options (A/B/C/D)</p>
                <p className="text-xs text-neutral-500">
                  Randomizes option order per student while grading accurately against your original key.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSubmitOnMaxViolations}
                onChange={(e) => setAutoSubmitOnMaxViolations(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-neutral-950 rounded"
              />
              <div>
                <p className="text-sm font-medium text-neutral-950">
                  Lock paper when violation limit is reached (2-min unlock timer)
                </p>
                <p className="text-xs text-neutral-500">
                  Locks a student&apos;s paper for 02:00 waiting for your override code on every violation at or over the limit.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={requireFullscreen}
                onChange={(e) => setRequireFullscreen(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-neutral-950 rounded"
              />
              <div>
                <p className="text-sm font-medium text-neutral-950">Require fullscreen mode</p>
                <p className="text-xs text-neutral-500">
                  Requests fullscreen when starting and logs a strike if the student exits fullscreen.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={resultsPublished}
                onChange={(e) => setResultsPublished(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-neutral-950 rounded"
              />
              <div>
                <p className="text-sm font-medium text-neutral-950">Publish graded scores to students</p>
                <p className="text-xs text-neutral-500">
                  Allows students to view their final graded score on their submission receipt.
                </p>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={allowAnswerReview}
                onChange={(e) => setAllowAnswerReview(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-neutral-950 rounded"
              />
              <div>
                <p className="text-sm font-medium text-neutral-950">
                  Allow candidates to view &amp; download answers, correct keys, and marks after release
                </p>
                <p className="text-xs text-neutral-500">
                  Once scores are graded and published, candidates can review their answers alongside the correct key and download their report (CSV or PDF print).
                </p>
              </div>
            </label>
          </div>

          <div className="max-w-xs pt-2">
            <label htmlFor="s-violations" className="block text-xs font-medium text-neutral-700 mb-1.5">
              Max tab-switch warnings (1–10)
            </label>
            <input
              id="s-violations"
              type="number"
              min={LIMITS.MAX_VIOLATIONS_MIN}
              max={LIMITS.MAX_VIOLATIONS_MAX}
              value={maxViolations}
              onChange={(e) => setMaxViolations(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 text-sm font-mono border border-neutral-300 rounded-lg bg-white text-neutral-950 tabular-nums"
            />
          </div>
        </div>

        <div className="flex items-center gap-4 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-400 rounded-lg transition-colors whitespace-nowrap"
          >
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
          {savedNotice && <span className="text-xs font-medium text-neutral-700">Changes saved.</span>}
        </div>
      </form>

      {/* Danger zone */}
      <section className="pt-8 border-t border-neutral-200">
        <h3 className="text-sm font-semibold text-neutral-950 mb-1">Delete Exam Room</h3>
        <p className="text-xs text-neutral-500 mb-4">
          Permanently removes this exam, all questions, answer keys, room code, simple link, and student attempts.
        </p>
        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="px-4 py-2 text-xs font-medium border border-neutral-300 text-neutral-950 hover:border-neutral-950 rounded-lg inline-flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete Room
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDelete()}
              className="px-4 py-2 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-400 rounded-lg"
            >
              {deleting ? 'Deleting...' : 'Confirm Permanent Delete'}
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="px-4 py-2 text-xs font-medium border border-neutral-300 text-neutral-700 hover:border-neutral-950 rounded-lg"
            >
              Cancel
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
