import { Timestamp } from 'firebase/firestore';

export const LIMITS = {
  TITLE_MIN: 1,
  TITLE_MAX: 120,
  DESC_MAX: 600,
  PROMPT_MIN: 1,
  PROMPT_MAX: 1000,
  OPTION_MIN_LEN: 1,
  OPTION_MAX_LEN: 400,
  OPTIONS_MIN: 2,
  OPTIONS_MAX: 6,
  EXPLANATION_MAX: 500,
  STUDENT_NAME_MIN: 1,
  STUDENT_NAME_MAX: 80,
  STUDENT_CODE_MAX: 40,
  DURATION_MIN: 1,
  DURATION_MAX: 240,
  MAX_VIOLATIONS_MIN: 1,
  MAX_VIOLATIONS_MAX: 10,
  MAX_VIOLATION_LOG: 20,
  MAX_STUDENTS_MIN: 1,
  MAX_STUDENTS_MAX: 100,
  MAX_QUESTIONS: 100,
} as const;

export type ExamStatus = 'draft' | 'open' | 'closed';

export type AttemptStatus =
  | 'in_progress'
  | 'submitted'
  | 'auto_submitted_time'
  | 'auto_submitted_violation';

export interface RoomCodeDoc {
  examId: string;
  ownerId: string;
  title: string;
  isOpen: boolean;
  createdAt?: Timestamp;
}

export interface RoomSlugDoc {
  examId: string;
  ownerId: string;
  joinCode: string;
  title: string;
  isOpen: boolean;
  createdAt?: Timestamp;
}

export interface StartCodeDoc {
  ownerId: string;
  createdAt?: Timestamp;
}

export interface OverrideCodeDoc {
  ownerId: string;
  used: boolean;
  createdAt?: Timestamp;
  usedAt?: Timestamp | null;
  usedByStudentUid?: string | null;
  usedByStudentName?: string | null;
  usedExamId?: string | null;
}

export interface InstructorConfigDoc {
  ownerId: string;
  passwordHash: string;
  salt: string;
  startCode?: string;
  overrideCode?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ExamDoc {
  id: string;
  ownerId: string;
  joinCode: string;
  roomSlug?: string;
  title: string;
  description: string;
  durationMinutes: number;
  status: ExamStatus;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  maxViolations: number;
  autoSubmitOnMaxViolations: boolean;
  requireFullscreen: boolean;
  resultsPublished: boolean;
  allowAnswerReview?: boolean;
  questionCount: number;
  maxStudents: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface QuestionDoc {
  id: string;
  examId: string;
  ownerId: string;
  prompt: string;
  options: string[];
  points: number;
  order: number;
  updatedAt?: Timestamp;
}

export interface AnswerKeyDoc {
  id: string;
  examId: string;
  ownerId: string;
  correctIndex: number;
  explanation: string;
  updatedAt?: Timestamp;
}

export interface AttemptDoc {
  id: string;
  examId: string;
  ownerId: string;
  studentUid: string;
  studentName: string;
  studentCode: string;
  status: AttemptStatus;
  questionOrder: string[];
  answers: Record<string, number>;
  flaggedQuestionIds: string[];
  answeredCount: number;
  totalQuestions: number;
  violationCount: number;
  violationLog: string[];
  startedAt?: Timestamp;
  expiresAtMs: number;
  submittedAt?: Timestamp | null;
  lastActiveAt?: Timestamp;
  score?: number | null;
  maxScore?: number | null;
  gradedAt?: Timestamp | null;
  violationLockExpiresAtMs?: number | null;
  violationOverrideUsed?: boolean;
  overrideCodeUsed?: string | null;
}

export interface EditableQuestionDraft {
  id?: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  points: number;
  explanation: string;
}

export type AppView =
  | { name: 'landing' }
  | { name: 'join'; prefillCode?: string; prefillSlug?: string; standalone?: boolean }
  | { name: 'instructor' }
  | { name: 'studio'; examId: string; tab?: 'questions' | 'chat' | 'settings' | 'monitor' | 'analytics' }
  | {
      name: 'exam';
      exam: ExamDoc;
      questions: QuestionDoc[];
      attempt: AttemptDoc;
      preview?: boolean;
      standalone?: boolean;
    }
  | {
      name: 'receipt';
      exam: ExamDoc;
      attempt: AttemptDoc;
      preview?: boolean;
      standalone?: boolean;
      previewScore?: { score: number; maxScore: number };
    };
