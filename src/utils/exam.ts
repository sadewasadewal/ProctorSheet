import type {
  AnswerKeyDoc,
  AttemptDoc,
  AttemptStatus,
  ExamDoc,
  ExamStatus,
  QuestionDoc,
} from '../types';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ID_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export function generateJoinCode(length = 6): string {
  const array = new Uint32Array(length);
  crypto.getRandomValues(array);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += CODE_CHARS[array[i] % CODE_CHARS.length];
  }
  return out;
}

export function generateId(prefix = 'id', length = 16): string {
  const array = new Uint32Array(length);
  crypto.getRandomValues(array);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ID_CHARS[array[i] % ID_CHARS.length];
  }
  return `${prefix}_${out}`;
}

export function getOrCreateGuestStudentId(examId: string): string {
  const key = `proctorsheet_tab_student_uid_${examId}`;
  try {
    const existing = sessionStorage.getItem(key);
    if (existing && /^stu_[a-zA-Z0-9]{12,32}$/.test(existing)) {
      return existing;
    }
  } catch {
    // ignore storage errors
  }
  const created = generateId('stu', 18);
  try {
    sessionStorage.setItem(key, created);
  } catch {
    // ignore storage errors
  }
  return created;
}

export function normalizeJoinCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededShuffle<T>(items: T[], seedStr: string): T[] {
  const copy = [...items];
  const rand = mulberry32(hashSeed(seedStr));
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function formatRemainingTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatClockTime(date: Date = new Date()): string {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone,
  }).format(date);
}

export function formatLocalDateTime(
  value: Date | number | { toDate: () => Date } | null | undefined,
): string {
  if (value === null || value === undefined) return '';
  let date: Date;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'number') {
    date = new Date(value);
  } else if (typeof value.toDate === 'function') {
    date = value.toDate();
  } else {
    return '';
  }
  if (Number.isNaN(date.getTime())) return '';
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone,
    timeZoneName: 'short',
  }).format(date);
}

export function formatExamStatus(status: ExamStatus): string {
  switch (status) {
    case 'draft':
      return 'Locked';
    case 'open':
      return 'Open';
    case 'closed':
      return 'Closed';
  }
}

export function buildJoinLink(joinCode: string): string {
  const url = new URL(window.location.href);
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  url.searchParams.set('join', normalizeJoinCode(joinCode));
  return url.toString();
}

export function normalizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9\-]/g, '')
    .replace(/\-+/g, '-')
    .slice(0, 40);
}

export function isValidSlugFormat(slug: string): boolean {
  return slug.length >= 3 && slug.length <= 40 && /^[a-z0-9][a-z0-9\-]*[a-z0-9]$/.test(slug);
}

export function buildRoomSlugLink(slug: string): string {
  const url = new URL(window.location.href);
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', normalizeSlug(slug));
  return url.toString();
}

export function buildJoinPortalLink(): string {
  const url = new URL(window.location.href);
  url.pathname = '/';
  url.search = '';
  url.hash = '';
  url.searchParams.set('join', '');
  return url.toString().replace(/=$/, '');
}

export function generateSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPassword(password: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function formatAttemptStatus(status: AttemptStatus): string {
  switch (status) {
    case 'in_progress':
      return 'In progress';
    case 'submitted':
      return 'Submitted';
    case 'auto_submitted_time':
      return 'Auto-submitted · Time up';
    case 'auto_submitted_violation':
      return 'Auto-submitted · Violation limit';
  }
}

export function optionLetter(index: number): string {
  return String.fromCharCode(65 + index);
}

export function computeAttemptScore(
  attempt: AttemptDoc,
  questions: QuestionDoc[],
  answerKeys: Record<string, AnswerKeyDoc>,
): { score: number; maxScore: number } {
  let score = 0;
  let maxScore = 0;
  for (const q of questions) {
    maxScore += q.points;
    const key = answerKeys[q.id];
    const picked = attempt.answers[q.id];
    if (key !== undefined && picked !== undefined && picked === key.correctIndex) {
      score += q.points;
    }
  }
  return { score, maxScore };
}

export function exportAttemptsToCsv(
  exam: ExamDoc,
  attempts: AttemptDoc[],
  questions: QuestionDoc[],
  answerKeys: Record<string, AnswerKeyDoc>,
): void {
  const headers = [
    'Student Name',
    'Student ID',
    'Status',
    'Answered',
    'Total Questions',
    'Score',
    'Max Score',
    'Percentage',
    'Tab Violations',
    'Violation Log',
    'Started At',
    'Submitted At',
  ];

  const escapeCsv = (val: unknown): string => {
    let str = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = attempts.map((a) => {
    const computed =
      a.score !== undefined && a.score !== null && a.maxScore !== undefined && a.maxScore !== null
        ? { score: a.score, maxScore: a.maxScore }
        : computeAttemptScore(a, questions, answerKeys);
    const pct = computed.maxScore > 0 ? Math.round((computed.score / computed.maxScore) * 100) : 0;
    const started = formatLocalDateTime(a.startedAt);
    const submitted = formatLocalDateTime(a.submittedAt);
    return [
      a.studentName,
      a.studentCode,
      formatAttemptStatus(a.status),
      a.answeredCount,
      a.totalQuestions,
      computed.score,
      computed.maxScore,
      `${pct}%`,
      a.violationCount,
      a.violationLog.join(' | '),
      started,
      submitted,
    ].map(escapeCsv);
  });

  const csv = [headers.map(escapeCsv).join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${exam.joinCode}-results.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadCandidateReviewCsv(
  exam: ExamDoc,
  attempt: AttemptDoc,
  questions: QuestionDoc[],
  answerKeys: Record<string, AnswerKeyDoc>,
): void {
  const escapeCsv = (val: unknown): string => {
    let str = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const computed =
    attempt.score !== undefined &&
    attempt.score !== null &&
    attempt.maxScore !== undefined &&
    attempt.maxScore !== null
      ? { score: attempt.score, maxScore: attempt.maxScore }
      : computeAttemptScore(attempt, questions, answerKeys);
  const pct = computed.maxScore > 0 ? Math.round((computed.score / computed.maxScore) * 100) : 0;

  const metaRows = [
    ['Exam', exam.title],
    ['Candidate', attempt.studentName],
    ['Candidate ID', attempt.studentCode || '-'],
    ['Total Marks', `${computed.score} / ${computed.maxScore} (${pct}%)`],
    ['Started At', formatLocalDateTime(attempt.startedAt)],
    ['Submitted At', formatLocalDateTime(attempt.submittedAt)],
    [''],
  ].map((row) => row.map(escapeCsv).join(','));

  const headers = [
    'No.',
    'Question',
    'Your Answer',
    'Correct Answer',
    'Result',
    'Marks Earned',
    'Max Marks',
    'Explanation',
  ];

  const rows = questions.map((q, idx) => {
    const picked = attempt.answers[q.id];
    const key = answerKeys[q.id];
    const isCorrect = picked !== undefined && key !== undefined && picked === key.correctIndex;
    const earned = isCorrect ? q.points : 0;
    const resultLabel = picked === undefined ? 'Unanswered' : isCorrect ? 'Correct' : 'Incorrect';
    return [
      idx + 1,
      q.prompt,
      picked !== undefined ? `${optionLetter(picked)}. ${q.options[picked] ?? ''}` : 'No answer',
      key !== undefined ? `${optionLetter(key.correctIndex)}. ${q.options[key.correctIndex] ?? ''}` : '-',
      resultLabel,
      earned,
      q.points,
      key?.explanation ?? '',
    ].map(escapeCsv);
  });

  const csv = [
    ...metaRows,
    headers.map(escapeCsv).join(','),
    ...rows.map((r) => r.join(',')),
  ].join('\n');

  const safeStudent = attempt.studentName.replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 32) || 'candidate';
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${exam.joinCode}-${safeStudent}-answers.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const SAMPLE_MCQ_PAPER: Array<{
  prompt: string;
  options: string[];
  correctIndex: number;
  points: number;
  explanation: string;
}> = [
  {
    prompt: 'Which data structure follows the Last-In, First-Out (LIFO) principle?',
    options: ['Queue', 'Stack', 'Linked List', 'Binary Heap'],
    correctIndex: 1,
    points: 1,
    explanation: 'A stack pushes and pops elements from the same end, making it LIFO.',
  },
  {
    prompt: 'What is the time complexity of binary search on a sorted array of n elements?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctIndex: 1,
    points: 1,
    explanation: 'Binary search halves the remaining search interval on every comparison.',
  },
  {
    prompt: 'Which HTTP status code indicates that a request succeeded and created a new resource?',
    options: ['200 OK', '201 Created', '204 No Content', '304 Not Modified'],
    correctIndex: 1,
    points: 1,
    explanation: '201 Created confirms resource creation, commonly returned after POST requests.',
  },
  {
    prompt: 'In relational databases, what ensures that a column value uniquely identifies each row?',
    options: ['Foreign Key', 'Index', 'Primary Key', 'Check Constraint'],
    correctIndex: 2,
    points: 1,
    explanation: 'A primary key enforces uniqueness and non-null identity across a table.',
  },
  {
    prompt: 'Which CSS property controls whether flex items wrap onto multiple lines?',
    options: ['flex-direction', 'flex-wrap', 'align-items', 'justify-content'],
    correctIndex: 1,
    points: 1,
    explanation: 'flex-wrap toggles between nowrap, wrap, and wrap-reverse along the main axis.',
  },
  {
    prompt: 'What is the primary purpose of TLS/HTTPS on the web?',
    options: [
      'Compress image assets automatically',
      'Encrypt data in transit and verify server identity',
      'Cache static files on CDN edges',
      'Replace DNS hostname resolution',
    ],
    correctIndex: 1,
    points: 1,
    explanation: 'TLS provides confidentiality, integrity, and server authentication via certificates.',
  },
  {
    prompt: 'Which sorting algorithm guarantees O(n log n) time complexity in the worst case?',
    options: ['Quick Sort', 'Insertion Sort', 'Merge Sort', 'Bubble Sort'],
    correctIndex: 2,
    points: 1,
    explanation: 'Merge sort consistently splits and merges in O(n log n) regardless of input order.',
  },
  {
    prompt: 'In Git, which command creates a new local branch and immediately switches to it?',
    options: ['git merge -b feature', 'git switch -c feature', 'git init feature', 'git tag feature'],
    correctIndex: 1,
    points: 1,
    explanation: 'git switch -c (or git checkout -b) creates and checks out the branch in one step.',
  },
  {
    prompt: 'Which of the following is NOT a primitive data type in JavaScript?',
    options: ['symbol', 'bigint', 'object', 'boolean'],
    correctIndex: 2,
    points: 1,
    explanation: 'Objects are reference types, while symbol, bigint, and boolean are primitives.',
  },
  {
    prompt: 'What does the acronym ACID stand for in database transactions?',
    options: [
      'Atomicity, Consistency, Isolation, Durability',
      'Availability, Concurrency, Integrity, Distribution',
      'Access, Control, Indexing, Deletion',
      'Authentication, Caching, Isolation, Durability',
    ],
    correctIndex: 0,
    points: 1,
    explanation: 'ACID defines the four core guarantees for reliable transaction processing.',
  },
];
