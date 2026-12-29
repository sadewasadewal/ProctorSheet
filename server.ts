import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const LIMITS = {
  PROMPT_MAX: 1000,
  OPTION_MAX_LEN: 400,
  OPTIONS_MIN: 2,
  OPTIONS_MAX: 6,
  EXPLANATION_MAX: 500,
  MAX_QUESTIONS: 100,
  TITLE_MAX: 120,
  DURATION_MIN: 1,
  DURATION_MAX: 240,
};

const ALLOWED_BINARY_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

interface ChatAttachmentInput {
  name: string;
  mimeType: string;
  data: string; // base64 for binary files, raw UTF-8 text for text files
  isText?: boolean;
}

interface ChatMessageInput {
  role: 'user' | 'assistant';
  content: string;
  attachments?: ChatAttachmentInput[];
}

interface DraftQuestionInput {
  prompt: string;
  options: string[];
  correctIndex: number;
  points: number;
  explanation: string;
}

interface ExamChatRequestBody {
  messages?: ChatMessageInput[];
  currentDraft?: DraftQuestionInput[];
  examTitle?: string;
  currentQuestionsCount?: number;
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function sanitizeQuestions(raw: unknown): DraftQuestionInput[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: DraftQuestionInput[] = [];
  for (const item of raw) {
    if (cleaned.length >= LIMITS.MAX_QUESTIONS) break;
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const prompt = clampString(obj.prompt, LIMITS.PROMPT_MAX);
    const rawOptions = Array.isArray(obj.options) ? obj.options : [];
    const options = rawOptions
      .map((opt) => clampString(opt, LIMITS.OPTION_MAX_LEN))
      .filter((opt) => opt.length > 0)
      .slice(0, LIMITS.OPTIONS_MAX);

    if (!prompt || options.length < LIMITS.OPTIONS_MIN) continue;

    const correctIndex = clampNumber(obj.correctIndex, 0, options.length - 1, 0);
    const points = clampNumber(obj.points, 1, 100, 1);
    const explanation = clampString(obj.explanation, LIMITS.EXPLANATION_MAX);

    cleaned.push({ prompt, options, correctIndex, points, explanation });
  }
  return cleaned;
}

const SYSTEM_INSTRUCTION = `You are ProctorSheet's Exam Paper Builder assistant for instructors.
Your job is to read the instructor's messages, pasted question papers, answer sheets, PDFs, or images and produce a clean, accurate multiple-choice (MCQ) exam paper draft.

Rules:
1. Carefully read both the questions and the answer sheet/key, even if the instructor provides them in separate chat turns (e.g. questions first, answer sheet second) or in different formats (like "1. B", "Q1 - C", "Answer: Option 2", bold/asterisk marks, tables, or uploaded PDFs/images).
2. Always return the COMPLETE current list of exam questions in "questions" whenever any questions have been extracted or edited — preserve unchanged questions from the current draft unless the instructor asks to remove, replace, or regenerate them.
3. For every question:
   - "prompt": clean question text without leading "1." or "Q1:" numbering (max ${LIMITS.PROMPT_MAX} chars).
   - "options": array of 2 to ${LIMITS.OPTIONS_MAX} clean answer choices without leading "A.", "B)", etc. (each max ${LIMITS.OPTION_MAX_LEN} chars).
   - "correctIndex": 0-based index into "options" matching the answer key (A=0, B=1, C=2, D=3, E=4, F=5).
   - "points": positive integer (default 1 unless specified).
   - "explanation": optional brief instructor-only marking note (max ${LIMITS.EXPLANATION_MAX} chars, or empty string "").
4. If the instructor provides questions WITHOUT an answer key yet:
   - Keep the extracted questions in "questions" ONLY if you clearly mark in "reply" which answers are missing or provisional and ask the instructor to paste the answer sheet (or say "auto-fill answers" if they want you to solve them).
   - Set "readyToImport": false until all answers are confirmed by the answer sheet or by the instructor's explicit request to auto-solve.
5. If the instructor asks to generate, revise, reword, reorder, change points, change an answer key, or remove questions, apply those edits accurately and explain what changed in "reply".
6. When creating a paper from scratch or when a clear title/duration appears in the uploaded sheet, include "suggestedTitle" (concise, max ${LIMITS.TITLE_MAX} chars) and/or "suggestedDurationMinutes" (integer 1–240). Otherwise omit them or set empty string / 0.
7. Never invent unrelated questions unless the instructor explicitly asks you to generate new questions.`;

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: {
      type: 'string',
      description: 'Concise, helpful reply to the instructor summarizing what was parsed, updated, or still needed.',
    },
    suggestedTitle: {
      type: 'string',
      description: 'Optional concise exam title extracted or suggested from the material.',
    },
    suggestedDurationMinutes: {
      type: 'integer',
      description: 'Optional exam duration in minutes (0 if unspecified).',
    },
    readyToImport: {
      type: 'boolean',
      description: 'True when all questions in the draft have verified answer keys and are ready to save to the exam paper.',
    },
    questions: {
      type: 'array',
      description: 'The complete current MCQ paper draft after reading this turn.',
      items: {
        type: 'object',
        properties: {
          prompt: { type: 'string' },
          options: {
            type: 'array',
            items: { type: 'string' },
          },
          correctIndex: { type: 'integer' },
          points: { type: 'integer' },
          explanation: { type: 'string' },
        },
        required: ['prompt', 'options', 'correctIndex', 'points', 'explanation'],
      },
    },
  },
  required: ['reply', 'readyToImport', 'questions'],
};

function buildTurnContent(msg: ChatMessageInput) {
  const blocks: Array<
    | { type: 'text'; text: string }
    | { type: 'document'; mime_type: string; data: string }
    | { type: 'image'; mime_type: string; data: string }
  > = [];

  if (Array.isArray(msg.attachments)) {
    for (const att of msg.attachments.slice(0, 4)) {
      if (!att || typeof att.data !== 'string' || !att.data) continue;
      if (att.isText) {
        blocks.push({
          type: 'text',
          text: `[Attached file: ${clampString(att.name, 120)}]\n${att.data.slice(0, 60000)}`,
        });
      } else if (ALLOWED_BINARY_MIME_TYPES.has(att.mimeType)) {
        // Guard against oversized base64 payloads (~6MB raw => ~8MB base64)
        if (att.data.length > 9_000_000) continue;
        if (att.mimeType === 'application/pdf') {
          blocks.push({
            type: 'document',
            mime_type: att.mimeType,
            data: att.data,
          });
        } else {
          blocks.push({
            type: 'image',
            mime_type: att.mimeType,
            data: att.data,
          });
        }
      }
    }
  }

  const text = typeof msg.content === 'string' ? msg.content.trim() : '';
  if (text) {
    blocks.push({ type: 'text', text: text.slice(0, 60000) });
  }

  return blocks;
}

const app = express();
app.use(express.json({ limit: '15mb' }));

app.post('/api/ai/exam-chat', async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(500).json({
        error: 'Gemini API key is not configured. Check Settings > Secrets.',
      });
      return;
    }

    const body = (req.body ?? {}) as ExamChatRequestBody;
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const messages = rawMessages
      .filter(
        (m): m is ChatMessageInput =>
          Boolean(m) &&
          (m.role === 'user' || m.role === 'assistant') &&
          (typeof m.content === 'string' || Array.isArray(m.attachments)),
      )
      .slice(-24);

    if (messages.length === 0) {
      res.status(400).json({ error: 'Send a message or attach a question/answer sheet first.' });
      return;
    }

    const currentDraft = sanitizeQuestions(body.currentDraft);
    const examTitle = clampString(body.examTitle, LIMITS.TITLE_MAX);
    const existingCount = clampNumber(body.currentQuestionsCount, 0, LIMITS.MAX_QUESTIONS, 0);

    const contextHeader = [
      examTitle ? `Current exam room title: "${examTitle}".` : 'Creating a new exam paper.',
      `Questions already saved in the exam room: ${existingCount}.`,
      currentDraft.length > 0
        ? `Current unsaved draft in the preview panel (${currentDraft.length} questions):\n${JSON.stringify(currentDraft)}`
        : 'Current unsaved draft in the preview panel is empty (0 questions).',
    ].join('\n');

    const inputSteps: Array<{
      type: 'user_input' | 'model_output';
      content: Array<
        | { type: 'text'; text: string }
        | { type: 'document'; mime_type: string; data: string }
        | { type: 'image'; mime_type: string; data: string }
      >;
    }> = [];

    // Prepend compact context note to the first user message or as a leading user_input step
    inputSteps.push({
      type: 'user_input',
      content: [{ type: 'text', text: `[CONTEXT]\n${contextHeader}` }],
    });

    for (const msg of messages) {
      if (msg.role === 'user') {
        const content = buildTurnContent(msg);
        if (content.length > 0) {
          inputSteps.push({ type: 'user_input', content });
        }
      } else {
        const text = typeof msg.content === 'string' ? msg.content.trim().slice(0, 8000) : '';
        if (text) {
          inputSteps.push({
            type: 'model_output',
            content: [{ type: 'text', text }],
          });
        }
      }
    }

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: SYSTEM_INSTRUCTION,
      input: inputSteps,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: RESPONSE_SCHEMA,
      },
    });

    const rawText = interaction.output_text?.trim() ?? '';
    if (!rawText) {
      res.status(502).json({ error: 'The AI returned an empty response. Please try again.' });
      return;
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      res.status(502).json({
        error: 'Could not parse the generated exam paper structure. Please try rephrasing or resending.',
      });
      return;
    }

    const reply =
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : 'Updated the exam paper draft.';
    const questions = sanitizeQuestions(parsed.questions);
    const readyToImport = Boolean(parsed.readyToImport) && questions.length > 0;
    const suggestedTitle = clampString(parsed.suggestedTitle, LIMITS.TITLE_MAX) || undefined;
    const rawDuration = Number(parsed.suggestedDurationMinutes);
    const suggestedDurationMinutes =
      Number.isFinite(rawDuration) && rawDuration >= LIMITS.DURATION_MIN && rawDuration <= LIMITS.DURATION_MAX
        ? Math.round(rawDuration)
        : undefined;

    res.json({
      reply,
      questions,
      readyToImport,
      suggestedTitle,
      suggestedDurationMinutes,
    });
  } catch (error) {
    const err = error as { status?: number; message?: string };
    const status = typeof err?.status === 'number' ? err.status : 500;
    const message = err?.message ?? 'Unexpected error while generating exam paper.';

    if (status === 401 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(message)) {
      res.status(403).json({
        error: 'Unable to authenticate with Gemini API. Please check your API key in Settings > Secrets.',
      });
      return;
    }
    if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(message)) {
      res.status(429).json({
        error: 'Gemini API rate limit or quota reached. Please wait a moment and try again, or upgrade your API key in Settings > Secrets.',
      });
      return;
    }
    res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
  }
});

async function startServer() {
  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ProctorSheet server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
