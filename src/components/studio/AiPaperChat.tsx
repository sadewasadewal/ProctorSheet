import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  Check,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  RotateCcw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { createExam, saveQuestionsBatch } from '../../services/examService';
import {
  LIMITS,
  type EditableQuestionDraft,
  type ExamDoc,
  type QuestionDoc,
} from '../../types';
import { optionLetter } from '../../utils/exam';

interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  data: string; // raw text if isText, base64 (without data: prefix) otherwise
  isText: boolean;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachment[];
  summaryCount?: number;
  readyToImport?: boolean;
}

interface AiPaperChatProps {
  mode: 'studio' | 'create';
  // Studio mode (adding/replacing questions inside an existing exam)
  exam?: ExamDoc;
  existingQuestions?: QuestionDoc[];
  onSavedToExam?: (count: number, mode: 'append' | 'replace') => Promise<void>;
  // Create mode (building a brand-new exam room from chat on the dashboard)
  ownerUid?: string;
  onExamCreated?: (examId: string) => void;
  onClose?: () => void;
}

const WELCOME_MESSAGE: ChatMessage = {
  id: 'welcome',
  role: 'assistant',
  content:
    'Share your questions and answer sheet here — paste them together, send them in separate messages, or attach a PDF, text file, or photo of your paper. I will read everything, match each answer key, and keep your MCQ exam paper draft updated on the right.',
};

const STARTER_PROMPTS = [
  'Paste questions + answer key',
  'Questions first, answers next',
  'Auto-fill missing answers',
];

const TEXT_EXTENSIONS = /\.(txt|md|csv|tsv|json)$/i;
const BINARY_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const makeId = () => `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function readFileAsAttachment(file: File): Promise<ChatAttachment> {
  return new Promise((resolve, reject) => {
    const isText = file.type.startsWith('text/') || TEXT_EXTENSIONS.test(file.name);
    if (isText) {
      const reader = new FileReader();
      reader.onload = () => {
        resolve({
          id: makeId(),
          name: file.name,
          mimeType: file.type || 'text/plain',
          data: String(reader.result ?? ''),
          isText: true,
        });
      };
      reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
      reader.readAsText(file);
      return;
    }

    if (!BINARY_MIME_TYPES.has(file.type)) {
      reject(new Error(`Unsupported file "${file.name}". Use PDF, PNG, JPG, WEBP, TXT, MD, or CSV.`));
      return;
    }

    if (file.size > 6 * 1024 * 1024) {
      reject(new Error(`"${file.name}" is too large. Please keep files under 6 MB.`));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve({
        id: makeId(),
        name: file.name,
        mimeType: file.type,
        data: base64,
        isText: false,
      });
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export function AiPaperChat({
  mode,
  exam,
  existingQuestions = [],
  onSavedToExam,
  ownerUid,
  onExamCreated,
  onClose,
}: AiPaperChatProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([WELCOME_MESSAGE]);
  const [draftQuestions, setDraftQuestions] = useState<EditableQuestionDraft[]>([]);
  const [input, setInput] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const [readyToImport, setReadyToImport] = useState(false);

  // New-exam fields (used in create mode)
  const [newTitle, setNewTitle] = useState('');
  const [newDuration, setNewDuration] = useState(30);
  const [newMaxStudents, setNewMaxStudents] = useState(25);

  // Save state
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');
  const [confirmReplace, setConfirmReplace] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  const totalPoints = draftQuestions.reduce((sum, q) => sum + (Number(q.points) || 1), 0);

  const handleFilePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;

    setChatError('');
    const remainingSlots = Math.max(0, 4 - pendingAttachments.length);
    if (remainingSlots === 0) {
      setChatError('You can attach up to 4 files per message.');
      return;
    }

    const loaded: ChatAttachment[] = [];
    for (const file of files.slice(0, remainingSlots)) {
      try {
        loaded.push(await readFileAsAttachment(file));
      } catch (err) {
        setChatError(err instanceof Error ? err.message : 'Unable to attach file.');
      }
    }
    if (loaded.length > 0) {
      setPendingAttachments((prev) => [...prev, ...loaded]);
    }
  };

  const handleSend = async () => {
    const text = input.trim();
    if ((!text && pendingAttachments.length === 0) || sending) return;

    setChatError('');
    setSaveNotice('');
    setSaveError('');
    setConfirmReplace(false);

    const userMsg: ChatMessage = {
      id: makeId(),
      role: 'user',
      content: text,
      attachments: pendingAttachments.length > 0 ? pendingAttachments : undefined,
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setInput('');
    setPendingAttachments([]);
    setSending(true);

    try {
      const apiMessages = nextMessages
        .filter((m) => m.id !== 'welcome')
        .map((m) => ({
          role: m.role,
          content: m.content,
          attachments: m.attachments?.map((a) => ({
            name: a.name,
            mimeType: a.mimeType,
            data: a.data,
            isText: a.isText,
          })),
        }));

      const response = await fetch('/api/ai/exam-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: apiMessages,
          currentDraft: draftQuestions,
          examTitle: exam?.title || newTitle || undefined,
          currentQuestionsCount: existingQuestions.length,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        reply?: string;
        questions?: EditableQuestionDraft[];
        readyToImport?: boolean;
        suggestedTitle?: string;
        suggestedDurationMinutes?: number;
      };

      if (!response.ok) {
        throw new Error(payload.error || 'Could not generate exam paper from your message.');
      }

      const nextQuestions = Array.isArray(payload.questions) ? payload.questions : [];
      setDraftQuestions(nextQuestions);
      setReadyToImport(Boolean(payload.readyToImport) && nextQuestions.length > 0);

      if (mode === 'create') {
        if (payload.suggestedTitle && !newTitle.trim()) {
          setNewTitle(payload.suggestedTitle.slice(0, LIMITS.TITLE_MAX));
        }
        if (
          typeof payload.suggestedDurationMinutes === 'number' &&
          payload.suggestedDurationMinutes >= LIMITS.DURATION_MIN &&
          payload.suggestedDurationMinutes <= LIMITS.DURATION_MAX
        ) {
          setNewDuration(payload.suggestedDurationMinutes);
        }
      }

      const assistantMsg: ChatMessage = {
        id: makeId(),
        role: 'assistant',
        content: payload.reply || 'Updated your exam paper draft.',
        summaryCount: nextQuestions.length,
        readyToImport: Boolean(payload.readyToImport) && nextQuestions.length > 0,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach AI exam builder right now.';
      setChatError(msg);
    } finally {
      setSending(false);
    }
  };

  const handleComposerKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handleReset = () => {
    setMessages([WELCOME_MESSAGE]);
    setDraftQuestions([]);
    setPendingAttachments([]);
    setInput('');
    setChatError('');
    setSaveError('');
    setSaveNotice('');
    setReadyToImport(false);
    setConfirmReplace(false);
  };

  const handleSaveToStudio = async (saveMode: 'append' | 'replace') => {
    if (!exam || draftQuestions.length === 0 || saving) return;
    setSaving(true);
    setSaveError('');
    setSaveNotice('');
    try {
      const savedCount = await saveQuestionsBatch(exam, draftQuestions, existingQuestions, saveMode);
      setConfirmReplace(false);
      setSaveNotice(
        saveMode === 'replace'
          ? `Replaced paper with ${savedCount} questions.`
          : `Added ${savedCount} questions to the paper.`,
      );
      setDraftQuestions([]);
      setReadyToImport(false);
      if (onSavedToExam) {
        await onSavedToExam(savedCount, saveMode);
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save generated questions.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateExamFromChat = async () => {
    if (!ownerUid || draftQuestions.length === 0 || saving) return;
    const titleToUse = newTitle.trim();
    if (!titleToUse) {
      setSaveError('Enter an exam room title before generating the paper.');
      return;
    }
    setSaving(true);
    setSaveError('');
    try {
      const created = await createExam(ownerUid, {
        title: titleToUse,
        description: `Generated via AI Paper Chat (${draftQuestions.length} MCQ questions).`,
        durationMinutes: Math.min(LIMITS.DURATION_MAX, Math.max(LIMITS.DURATION_MIN, newDuration)),
        maxStudents: Math.min(LIMITS.MAX_STUDENTS_MAX, Math.max(LIMITS.MAX_STUDENTS_MIN, newMaxStudents)),
      });
      await saveQuestionsBatch(created, draftQuestions, [], 'append');
      if (onExamCreated) {
        onExamCreated(created.id);
      }
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to create exam room right now.');
    } finally {
      setSaving(false);
    }
  };

  const handleSetCorrect = (qIdx: number, optIdx: number) => {
    setDraftQuestions((prev) =>
      prev.map((q, i) => (i === qIdx ? { ...q, correctIndex: optIdx } : q)),
    );
  };

  const handleRemoveDraftQuestion = (qIdx: number) => {
    setDraftQuestions((prev) => prev.filter((_, i) => i !== qIdx));
  };

  const applyStarter = (kind: string) => {
    if (kind === 'Paste questions + answer key') {
      setInput(
        'Create an exam paper from these questions and answer sheet:\n\n1. Question text?\nA) Option 1\nB) Option 2\nC) Option 3\nD) Option 4\n\nAnswer Sheet:\n1. B',
      );
    } else if (kind === 'Questions first, answers next') {
      setInput('Here are the questions first. Wait for my answer sheet in the next message:\n\n');
    } else {
      setInput('Auto-fill the correct answers for the questions above and mark the paper ready.');
    }
  };

  const canAppendCount = Math.max(0, LIMITS.MAX_QUESTIONS - existingQuestions.length);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left column: Chat conversation */}
      <section className="lg:col-span-7 border border-neutral-200 rounded-xl bg-white flex flex-col min-h-[540px] max-h-[76vh]">
        <div className="px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-neutral-950 inline-flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0" />
              AI Exam Paper Chat
            </h2>
            <p className="text-xs text-neutral-500 truncate">
              {mode === 'create'
                ? 'Paste questions & answers or attach files to generate a new exam room'
                : `Building paper for "${exam?.title ?? 'exam'}"`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleReset}
              disabled={sending}
              className="px-3 py-1.5 text-xs font-medium border border-neutral-200 text-neutral-700 hover:border-neutral-950 hover:text-neutral-950 disabled:opacity-40 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Clear
            </button>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 text-neutral-500 hover:text-neutral-950 rounded-lg"
                aria-label="Close AI chat"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Messages stream */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-4">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <span className="text-[11px] font-medium text-neutral-500 mb-1 px-1">
                  {isUser ? 'Instructor' : 'Paper Builder'}
                </span>
                <div
                  className={`max-w-[90%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                    isUser
                      ? 'bg-neutral-950 text-white'
                      : 'bg-neutral-50 text-neutral-900 border border-neutral-200'
                  }`}
                >
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {msg.attachments.map((att) => (
                        <span
                          key={att.id}
                          className={`inline-flex items-center gap-1.5 text-[11px] font-mono px-2.5 py-1 rounded-md border ${
                            isUser
                              ? 'bg-neutral-800 border-neutral-700 text-neutral-100'
                              : 'bg-white border-neutral-200 text-neutral-700'
                          }`}
                        >
                          {att.mimeType.startsWith('image/') ? (
                            <ImageIcon className="w-3 h-3 shrink-0" />
                          ) : (
                            <FileText className="w-3 h-3 shrink-0" />
                          )}
                          <span className="max-w-[180px] truncate">{att.name}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  {msg.content}
                  {!isUser && typeof msg.summaryCount === 'number' && msg.summaryCount > 0 && (
                    <p className="mt-2.5 pt-2.5 border-t border-neutral-200 text-xs font-medium text-neutral-700 tabular-nums">
                      Draft updated: {msg.summaryCount}{' '}
                      {msg.summaryCount === 1 ? 'question' : 'questions'}
                      {msg.readyToImport ? ' · Ready to save' : ' · Review answer keys'}
                    </p>
                  )}
                </div>
              </div>
            );
          })}

          {sending && (
            <div className="flex flex-col items-start">
              <span className="text-[11px] font-medium text-neutral-500 mb-1 px-1">
                Paper Builder
              </span>
              <div className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-3 text-sm text-neutral-600 inline-flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Reading questions and answer sheet...
              </div>
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        {/* Quick prompt chips when chat is fresh */}
        {messages.length <= 2 && (
          <div className="px-5 pb-2 flex flex-wrap gap-2 shrink-0">
            {STARTER_PROMPTS.map((label) => (
              <button
                key={label}
                type="button"
                onClick={() => applyStarter(label)}
                className="px-3 py-1.5 text-xs font-medium border border-neutral-200 bg-neutral-50 text-neutral-700 hover:border-neutral-950 hover:text-neutral-950 rounded-lg transition-colors whitespace-nowrap"
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Composer */}
        <div className="p-4 border-t border-neutral-200 bg-neutral-50/70 rounded-b-xl space-y-3 shrink-0">
          {chatError && (
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {chatError}
            </p>
          )}

          {pendingAttachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {pendingAttachments.map((att) => (
                <div
                  key={att.id}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-white border border-neutral-300 rounded-lg text-neutral-800"
                >
                  {att.mimeType.startsWith('image/') ? (
                    <ImageIcon className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                  )}
                  <span className="max-w-[160px] truncate">{att.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingAttachments((prev) => prev.filter((item) => item.id !== att.id))
                    }
                    className="text-neutral-400 hover:text-neutral-950 rounded-md"
                    aria-label={`Remove ${att.name}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".txt,.md,.csv,.tsv,.pdf,image/png,image/jpeg,image/webp"
              onChange={(e) => void handleFilePick(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={sending || pendingAttachments.length >= 4}
              onClick={() => fileInputRef.current?.click()}
              className="h-11 w-11 shrink-0 inline-flex items-center justify-center border border-neutral-300 bg-white text-neutral-700 hover:border-neutral-950 hover:text-neutral-950 disabled:opacity-40 rounded-lg transition-colors"
              title="Attach question or answer sheet (PDF, image, TXT, CSV)"
              aria-label="Attach question or answer sheet"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              placeholder="Paste questions and answer sheet, or give an instruction (Enter to send, Shift+Enter for new line)..."
              className="flex-1 min-h-[44px] max-h-40 resize-y px-3.5 py-2.5 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
            />

            <button
              type="button"
              disabled={sending || (!input.trim() && pendingAttachments.length === 0)}
              onClick={() => void handleSend()}
              className="h-11 px-4 shrink-0 inline-flex items-center gap-1.5 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-300 disabled:text-neutral-500 rounded-lg transition-colors whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              Send
            </button>
          </div>
          <p className="text-[11px] text-neutral-500">
            Supports pasted text, PDFs, screenshots/photos (PNG, JPG, WEBP), TXT, MD, and CSV (max 6 MB each).
          </p>
        </div>
      </section>

      {/* Right column: Generated Exam Paper Preview & Actions */}
      <aside className="lg:col-span-5 border border-neutral-200 rounded-xl bg-neutral-50 flex flex-col max-h-[76vh]">
        <div className="px-5 py-3.5 border-b border-neutral-200 bg-white rounded-t-xl shrink-0">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-neutral-950">Generated Paper Preview</h3>
            <span className="text-xs font-mono text-neutral-600 tabular-nums">
              {draftQuestions.length} Q · {totalPoints} pts
            </span>
          </div>
          <p className="text-xs text-neutral-500 mt-0.5">
            {draftQuestions.length === 0
              ? 'Questions parsed from the chat will appear here.'
              : readyToImport
                ? 'All answer keys matched. Click an option below if you want to adjust a key.'
                : 'Review or click any option to set the correct answer before saving.'}
          </p>
        </div>

        {/* Optional create-mode metadata fields */}
        {mode === 'create' && (
          <div className="px-5 py-4 border-b border-neutral-200 bg-white/80 space-y-3 shrink-0">
            <div>
              <label
                htmlFor="ai-exam-title"
                className="block text-xs font-medium text-neutral-700 mb-1"
              >
                New Exam Room Title
              </label>
              <input
                id="ai-exam-title"
                type="text"
                maxLength={LIMITS.TITLE_MAX}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Biology Midterm — Unit 3"
                className="w-full px-3 py-2 text-sm border border-neutral-300 rounded-lg bg-white text-neutral-950"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="ai-exam-duration"
                  className="block text-xs font-medium text-neutral-700 mb-1"
                >
                  Duration (min)
                </label>
                <input
                  id="ai-exam-duration"
                  type="number"
                  min={LIMITS.DURATION_MIN}
                  max={LIMITS.DURATION_MAX}
                  value={newDuration}
                  onChange={(e) => setNewDuration(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg bg-white text-neutral-950 tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="ai-exam-students"
                  className="block text-xs font-medium text-neutral-700 mb-1"
                >
                  Cohort Size
                </label>
                <input
                  id="ai-exam-students"
                  type="number"
                  min={LIMITS.MAX_STUDENTS_MIN}
                  max={LIMITS.MAX_STUDENTS_MAX}
                  value={newMaxStudents}
                  onChange={(e) => setNewMaxStudents(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-neutral-300 rounded-lg bg-white text-neutral-950 tabular-nums"
                />
              </div>
            </div>
          </div>
        )}

        {/* Draft questions list */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {draftQuestions.length === 0 ? (
            <div className="py-14 text-center">
              <p className="text-sm font-medium text-neutral-900 mb-1">No draft questions yet</p>
              <p className="text-xs text-neutral-500 max-w-xs mx-auto leading-relaxed">
                Send your questions and answer sheet in the chat to generate a structured MCQ paper
                with private answer keys.
              </p>
            </div>
          ) : (
            draftQuestions.map((q, qIdx) => (
              <div
                key={`${qIdx}-${q.prompt.slice(0, 12)}`}
                className="border border-neutral-200 rounded-lg bg-white p-3.5 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] text-neutral-500 font-mono tabular-nums mb-0.5">
                      Q{qIdx + 1} · {q.points} {q.points === 1 ? 'pt' : 'pts'} · Key:{' '}
                      <span className="font-semibold text-neutral-950">
                        {optionLetter(q.correctIndex)}
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm font-medium text-neutral-950 leading-snug">
                      {q.prompt}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveDraftQuestion(qIdx)}
                    className="p-1 text-neutral-400 hover:text-neutral-950 rounded-md shrink-0"
                    aria-label={`Remove question ${qIdx + 1}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  {q.options.map((opt, optIdx) => {
                    const isCorrect = q.correctIndex === optIdx;
                    return (
                      <button
                        key={optIdx}
                        type="button"
                        onClick={() => handleSetCorrect(qIdx, optIdx)}
                        className={`w-full text-left px-2.5 py-1.5 text-xs border rounded-md flex items-center gap-2 transition-colors ${
                          isCorrect
                            ? 'bg-neutral-950 text-white border-neutral-950'
                            : 'bg-neutral-50 text-neutral-700 border-neutral-200 hover:border-neutral-950'
                        }`}
                      >
                        <span className="font-mono font-semibold shrink-0">
                          {optionLetter(optIdx)}
                        </span>
                        <span className="flex-1 break-words">{opt}</span>
                        {isCorrect && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                {q.explanation && (
                  <p className="text-[11px] text-neutral-500 border-t border-neutral-100 pt-2">
                    Note: {q.explanation}
                  </p>
                )}
              </div>
            ))
          )}
        </div>

        {/* Footer actions */}
        <div className="p-4 border-t border-neutral-200 bg-white rounded-b-xl space-y-2.5 shrink-0">
          {saveError && (
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {saveError}
            </p>
          )}
          {saveNotice && (
            <p className="text-xs font-medium text-neutral-950 bg-neutral-100 border border-neutral-300 rounded-lg px-3 py-2">
              {saveNotice}
            </p>
          )}

          {mode === 'create' ? (
            <button
              type="button"
              disabled={saving || draftQuestions.length === 0 || !newTitle.trim()}
              onClick={() => void handleCreateExamFromChat()}
              className="w-full py-2.5 px-4 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-300 disabled:text-neutral-500 rounded-lg transition-colors whitespace-nowrap"
            >
              {saving
                ? 'Generating Exam Room...'
                : `Generate Exam Room (${draftQuestions.length})`}
            </button>
          ) : confirmReplace ? (
            <div className="space-y-2">
              <p className="text-xs text-neutral-700">
                Replace all {existingQuestions.length} existing questions with these{' '}
                {draftQuestions.length} generated questions?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmReplace(false)}
                  className="flex-1 py-2 px-3 text-xs font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveToStudio('replace')}
                  className="flex-1 py-2 px-3 text-xs font-medium bg-red-600 text-white hover:bg-red-700 disabled:bg-red-300 rounded-lg"
                >
                  {saving ? 'Replacing...' : 'Confirm Replace'}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                disabled={saving || draftQuestions.length === 0 || canAppendCount === 0}
                onClick={() => void handleSaveToStudio('append')}
                className="flex-1 py-2.5 px-4 text-sm font-medium bg-neutral-950 text-white hover:bg-neutral-800 disabled:bg-neutral-300 disabled:text-neutral-500 rounded-lg transition-colors whitespace-nowrap"
              >
                {saving
                  ? 'Saving...'
                  : existingQuestions.length > 0
                    ? `Add to Paper (${draftQuestions.length})`
                    : `Generate Exam Paper (${draftQuestions.length})`}
              </button>
              {existingQuestions.length > 0 && draftQuestions.length > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setConfirmReplace(true)}
                  className="py-2.5 px-3.5 text-xs font-medium border border-neutral-300 text-neutral-900 hover:border-neutral-950 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
                >
                  Replace Paper
                </button>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
