import { useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  FilePlus2,
  Pencil,
  Plus,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteQuestion,
  loadSampleQuestions,
  reorderQuestions,
  saveQuestion,
} from '../../services/examService';
import {
  LIMITS,
  type AnswerKeyDoc,
  type EditableQuestionDraft,
  type ExamDoc,
  type QuestionDoc,
} from '../../types';
import { optionLetter, seededShuffle } from '../../utils/exam';

interface QuestionsTabProps {
  exam: ExamDoc;
  questions: QuestionDoc[];
  answerKeys: Record<string, AnswerKeyDoc>;
  onRefresh: () => Promise<void>;
  onOpenChat?: () => void;
}

const emptyDraft = (): EditableQuestionDraft => ({
  prompt: '',
  options: ['', '', '', ''],
  correctIndex: 0,
  points: 1,
  explanation: '',
});

export function QuestionsTab({
  exam,
  questions,
  answerKeys,
  onRefresh,
  onOpenChat,
}: QuestionsTabProps) {
  const [editing, setEditing] = useState<EditableQuestionDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [formError, setFormError] = useState('');

  const totalPoints = questions.reduce((sum, q) => sum + q.points, 0);

  const openNew = () => {
    setFormError('');
    setEditing(emptyDraft());
  };

  const openEdit = (q: QuestionDoc) => {
    setFormError('');
    const key = answerKeys[q.id];
    setEditing({
      id: q.id,
      prompt: q.prompt,
      options: [...q.options],
      correctIndex: key?.correctIndex ?? 0,
      points: q.points,
      explanation: key?.explanation ?? '',
    });
  };

  const handleSaveDraft = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setFormError('');

    const filledOptions = editing.options.map((o) => o.trim()).filter(Boolean);
    if (!editing.prompt.trim()) {
      setFormError('Enter a question prompt.');
      return;
    }
    if (filledOptions.length < 2) {
      setFormError('Provide at least two answer options.');
      return;
    }

    // Re-map correctIndex if blank options before it were filtered out
    let mappedCorrect = 0;
    let nonEmptyIdx = 0;
    for (let i = 0; i < editing.options.length; i++) {
      if (editing.options[i].trim()) {
        if (i === editing.correctIndex) mappedCorrect = nonEmptyIdx;
        nonEmptyIdx++;
      }
    }

    setSaving(true);
    try {
      const existingOrder = editing.id
        ? questions.find((q) => q.id === editing.id)?.order
        : undefined;
      await saveQuestion(
        exam,
        {
          ...editing,
          options: filledOptions,
          correctIndex: mappedCorrect,
        },
        questions.length,
        existingOrder,
      );
      setEditing(null);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save question.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (q: QuestionDoc) => {
    setBusyId(q.id);
    try {
      const remaining = questions.filter((item) => item.id !== q.id);
      await deleteQuestion(exam, q.id, remaining);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleMove = async (index: number, delta: -1 | 1) => {
    if (reordering) return;
    const target = index + delta;
    if (target < 0 || target >= questions.length) return;
    const copy = [...questions];
    const tmp = copy[index];
    copy[index] = copy[target];
    copy[target] = tmp;
    setReordering(true);
    try {
      await reorderQuestions(exam.id, copy);
      await onRefresh();
    } finally {
      setReordering(false);
    }
  };

  const handleShuffleMasterOrder = async () => {
    if (reordering || questions.length < 2) return;
    setReordering(true);
    try {
      const shuffled = seededShuffle(questions, `${Date.now()}`);
      await reorderQuestions(exam.id, shuffled);
      await onRefresh();
    } finally {
      setReordering(false);
    }
  };

  const handleLoadSample = async () => {
    setLoadingSample(true);
    try {
      await loadSampleQuestions(exam, questions.length);
      await onRefresh();
    } finally {
      setLoadingSample(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <p className="text-sm text-neutral-600 tabular-nums">
          {questions.length} MCQ {questions.length === 1 ? 'question' : 'questions'} · {totalPoints}{' '}
          total {totalPoints === 1 ? 'point' : 'points'} · Answer keys are isolated from students
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          {questions.length >= 2 && (
            <button
              type="button"
              disabled={reordering}
              onClick={() => void handleShuffleMasterOrder()}
              className="px-3.5 py-2 text-xs font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 disabled:opacity-40 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Shuffle className="w-3.5 h-3.5" />
              {reordering ? 'Reordering...' : 'Shuffle Order'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleLoadSample()}
            disabled={loadingSample || questions.length >= LIMITS.MAX_QUESTIONS}
            className="px-3.5 py-2 text-xs font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            {loadingSample ? 'Adding...' : 'Add 10 Sample MCQs'}
          </button>
          {onOpenChat && (
            <button
              type="button"
              onClick={onOpenChat}
              title="AI Paper Chat"
              aria-label="AI Paper Chat"
              className="w-8 h-8 border border-neutral-300 text-neutral-900 hover:border-neutral-950 rounded-lg inline-flex items-center justify-center transition-colors shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={openNew}
            className="px-4 py-2 text-xs font-medium bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Question
          </button>
        </div>
      </div>

      {/* Inline Question Composer / Editor */}
      {editing && (
        <form
          onSubmit={handleSaveDraft}
          className="border border-neutral-950 rounded-xl bg-neutral-50 p-6 sm:p-8 space-y-6"
        >
          <div className="flex items-center justify-between gap-4">
            <h3 className="text-base font-semibold text-neutral-950">
              {editing.id ? 'Edit Question' : 'New MCQ Question'}
            </h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="text-neutral-500 hover:text-neutral-950 rounded-lg p-1"
              aria-label="Close editor"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div>
            <label htmlFor="q-prompt" className="block text-xs font-medium text-neutral-700 mb-1.5">
              Question Prompt
            </label>
            <textarea
              id="q-prompt"
              rows={3}
              required
              maxLength={LIMITS.PROMPT_MAX}
              value={editing.prompt}
              onChange={(e) => setEditing({ ...editing, prompt: e.target.value })}
              placeholder="Write the multiple choice question here..."
              className="w-full px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-neutral-700">
                Options — select the circle to mark the correct answer
              </span>
              {editing.options.length < LIMITS.OPTIONS_MAX && (
                <button
                  type="button"
                  onClick={() =>
                    setEditing({ ...editing, options: [...editing.options, ''] })
                  }
                  className="text-xs font-medium text-neutral-900 underline underline-offset-4 rounded-md px-1.5 py-0.5"
                >
                  + Add option
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {editing.options.map((opt, idx) => {
                const isCorrect = editing.correctIndex === idx;
                return (
                  <div key={idx} className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setEditing({ ...editing, correctIndex: idx })}
                      className={`w-8 h-8 shrink-0 flex items-center justify-center border rounded-lg text-xs font-mono transition-colors ${
                        isCorrect
                          ? 'bg-neutral-950 text-white border-neutral-950'
                          : 'bg-white text-neutral-600 border-neutral-300 hover:border-neutral-950'
                      }`}
                      title={isCorrect ? 'Correct answer' : 'Mark as correct answer'}
                      aria-label={`Mark option ${optionLetter(idx)} as correct`}
                    >
                      {isCorrect ? <Check className="w-3.5 h-3.5" /> : optionLetter(idx)}
                    </button>
                    <input
                      type="text"
                      maxLength={LIMITS.OPTION_MAX_LEN}
                      value={opt}
                      onChange={(e) => {
                        const next = [...editing.options];
                        next[idx] = e.target.value;
                        setEditing({ ...editing, options: next });
                      }}
                      placeholder={`Option ${optionLetter(idx)}`}
                      className="flex-1 px-3 py-2 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
                    />
                    {editing.options.length > LIMITS.OPTIONS_MIN && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = editing.options.filter((_, i) => i !== idx);
                          const nextCorrect =
                            editing.correctIndex === idx
                              ? 0
                              : editing.correctIndex > idx
                                ? editing.correctIndex - 1
                                : editing.correctIndex;
                          setEditing({ ...editing, options: next, correctIndex: nextCorrect });
                        }}
                        className="p-2 text-neutral-400 hover:text-neutral-950"
                        aria-label={`Remove option ${optionLetter(idx)}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label htmlFor="q-points" className="block text-xs font-medium text-neutral-700 mb-1.5">
                Points
              </label>
              <input
                id="q-points"
                type="number"
                min={1}
                max={100}
                value={editing.points}
                onChange={(e) => setEditing({ ...editing, points: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg bg-white text-neutral-950 tabular-nums"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="q-explanation" className="block text-xs font-medium text-neutral-700 mb-1.5">
                Explanation / Marking Note <span className="text-neutral-400">(instructor only)</span>
              </label>
              <input
                id="q-explanation"
                type="text"
                maxLength={LIMITS.EXPLANATION_MAX}
                value={editing.explanation}
                onChange={(e) => setEditing({ ...editing, explanation: e.target.value })}
                placeholder="Optional note explaining why this option is correct"
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
              />
            </div>
          </div>

          {formError && <p className="text-xs font-medium text-neutral-950">{formError}</p>}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-4 py-2 text-sm font-medium border border-neutral-300 bg-white text-neutral-900 hover:border-neutral-950 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-400 rounded-lg"
            >
              {saving ? 'Saving...' : editing.id ? 'Update Question' : 'Save Question'}
            </button>
          </div>
        </form>
      )}

      {/* Question list */}
      {questions.length === 0 ? (
        <div className="border border-neutral-200 rounded-xl bg-neutral-50 p-12 text-center">
          <h3 className="text-base font-semibold text-neutral-950 mb-2">
            No questions on this paper yet
          </h3>
          <p className="text-sm text-neutral-600 mb-6">
            Add your own MCQ questions or load a 10-question sample paper to test the room right
            away.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {onOpenChat && (
              <button
                type="button"
                onClick={onOpenChat}
                title="AI Paper Chat"
                aria-label="AI Paper Chat"
                className="w-10 h-10 bg-neutral-950 text-white hover:bg-neutral-800 rounded-lg inline-flex items-center justify-center shrink-0"
              >
                <Sparkles className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={openNew}
              className={`px-5 py-2.5 text-sm font-medium rounded-lg ${
                onOpenChat
                  ? 'border border-neutral-300 bg-white text-neutral-950 hover:border-neutral-950'
                  : 'bg-neutral-950 text-white hover:bg-neutral-800'
              }`}
            >
              Add First Question
            </button>
            <button
              type="button"
              onClick={() => void handleLoadSample()}
              disabled={loadingSample}
              className="px-5 py-2.5 text-sm font-medium border border-neutral-300 bg-white text-neutral-950 hover:border-neutral-950 rounded-lg"
            >
              {loadingSample ? 'Adding...' : 'Load 10 Sample MCQs'}
            </button>
          </div>
        </div>
      ) : (
        <div className="divide-y divide-neutral-200 border-y border-neutral-200">
          {questions.map((q, index) => {
            const key = answerKeys[q.id];
            return (
              <div key={q.id} className="py-6 flex flex-col gap-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs text-neutral-500 mb-1.5 tabular-nums">
                      <span className="font-mono font-medium text-neutral-950">
                        Q{index + 1}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {q.points} {q.points === 1 ? 'pt' : 'pts'}
                      </span>
                      {key && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-neutral-900 font-medium">
                            Key: {optionLetter(key.correctIndex)}
                          </span>
                        </>
                      )}
                    </div>
                    <h4 className="text-base font-medium text-neutral-950 leading-snug">
                      {q.prompt}
                    </h4>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={reordering || index === 0}
                      onClick={() => void handleMove(index, -1)}
                      className="p-2 rounded-lg text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 disabled:opacity-30 transition-colors"
                      aria-label="Move question up"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={reordering || index === questions.length - 1}
                      onClick={() => void handleMove(index, 1)}
                      className="p-2 rounded-lg text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 disabled:opacity-30 transition-colors"
                      aria-label="Move question down"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(q)}
                      className="p-2 rounded-lg text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 transition-colors"
                      aria-label="Edit question"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === q.id}
                      onClick={() => void handleDelete(q)}
                      className="p-2 rounded-lg text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 disabled:opacity-30 transition-colors"
                      aria-label="Delete question"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {q.options.map((opt, optIdx) => {
                    const isCorrect = key?.correctIndex === optIdx;
                    return (
                      <div
                        key={optIdx}
                        className={`px-3.5 py-2 text-sm border rounded-lg flex items-center gap-2.5 ${
                          isCorrect
                            ? 'border-neutral-950 bg-neutral-950 text-white'
                            : 'border-neutral-200 bg-white text-neutral-700'
                        }`}
                      >
                        <span className="font-mono text-xs font-medium shrink-0">
                          {optionLetter(optIdx)}
                        </span>
                        <span className="flex-1">{opt}</span>
                        {isCorrect && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
