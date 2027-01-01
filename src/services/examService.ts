import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  LIMITS,
  type AnswerKeyDoc,
  type AttemptDoc,
  type AttemptStatus,
  type EditableQuestionDraft,
  type ExamDoc,
  type ExamStatus,
  type InstructorConfigDoc,
  type OverrideCodeDoc,
  type QuestionDoc,
  type RoomCodeDoc,
  type RoomSlugDoc,
  type StartCodeDoc,
} from '../types';
import {
  computeAttemptScore,
  generateId,
  generateJoinCode,
  generateSalt,
  hashPassword,
  isValidSlugFormat,
  normalizeJoinCode,
  normalizeSlug,
  SAMPLE_MCQ_PAPER,
  seededShuffle,
} from '../utils/exam';

function clampString(val: string, max: number): string {
  return val.trim().slice(0, max);
}

function clampNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export async function listInstructorExams(ownerId: string): Promise<ExamDoc[]> {
  const path = 'exams';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', ownerId),
      orderBy('updatedAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamDoc, 'id'>) }));
  } catch (error) {
    // Fallback without orderBy if composite index is still building
    try {
      const qFallback = query(collection(db, path), where('ownerId', '==', ownerId), limit(50));
      const snap = await getDocs(qFallback);
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamDoc, 'id'>) }));
      return list.sort((a, b) => {
        const ta = a.updatedAt?.toMillis() ?? 0;
        const tb = b.updatedAt?.toMillis() ?? 0;
        return tb - ta;
      });
    } catch {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  }
}

export async function getExamById(examId: string): Promise<ExamDoc | null> {
  const path = `exams/${examId}`;
  try {
    const snap = await getDoc(doc(db, 'exams', examId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<ExamDoc, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getExamByJoinCode(
  rawCode: string,
): Promise<{ roomCode: RoomCodeDoc; exam: ExamDoc | null; locked?: boolean } | null> {
  const code = normalizeJoinCode(rawCode);
  if (code.length < 4) return null;
  const codePath = `roomCodes/${code}`;
  try {
    const codeSnap = await getDoc(doc(db, 'roomCodes', code));
    if (!codeSnap.exists()) return null;
    const roomCode = codeSnap.data() as RoomCodeDoc;
    try {
      const exam = await getExamById(roomCode.examId);
      if (!exam) return roomCode.isOpen ? null : { roomCode, exam: null, locked: true };
      if (exam.status === 'draft') {
        return { roomCode, exam, locked: true };
      }
      return { roomCode, exam, locked: false };
    } catch (err) {
      if (!roomCode.isOpen) {
        return { roomCode, exam: null, locked: true };
      }
      throw err;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, codePath);
  }
}

export async function getExamByRoomSlug(
  rawSlug: string,
): Promise<{ roomSlug: RoomSlugDoc; exam: ExamDoc | null; locked?: boolean } | null> {
  const slug = normalizeSlug(rawSlug);
  if (!isValidSlugFormat(slug)) return null;
  const slugPath = `roomSlugs/${slug}`;
  try {
    const snap = await getDoc(doc(db, 'roomSlugs', slug));
    if (!snap.exists()) return null;
    const roomSlug = snap.data() as RoomSlugDoc;
    try {
      const exam = await getExamById(roomSlug.examId);
      if (!exam) return roomSlug.isOpen ? null : { roomSlug, exam: null, locked: true };
      if (exam.status === 'draft') {
        return { roomSlug, exam, locked: true };
      }
      return { roomSlug, exam, locked: false };
    } catch (err) {
      if (!roomSlug.isOpen) {
        return { roomSlug, exam: null, locked: true };
      }
      throw err;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, slugPath);
  }
}

export async function updateExamRoomSlug(exam: ExamDoc, rawSlug: string): Promise<string> {
  const nextSlug = normalizeSlug(rawSlug);
  const oldSlug = exam.roomSlug ? normalizeSlug(exam.roomSlug) : '';

  if (nextSlug && !isValidSlugFormat(nextSlug)) {
    throw new Error(
      'Simple room name must be 3–40 characters using lowercase letters, numbers, and hyphens (cannot start or end with a hyphen).',
    );
  }

  if (nextSlug === oldSlug) return nextSlug;

  const path = `exams/${exam.id}`;
  try {
    if (nextSlug) {
      const existingSnap = await getDoc(doc(db, 'roomSlugs', nextSlug));
      if (existingSnap.exists()) {
        const existingData = existingSnap.data() as RoomSlugDoc;
        if (existingData.examId !== exam.id) {
          throw new Error(`The room name "${nextSlug}" is already taken. Try another name.`);
        }
      }
    }

    const batch = writeBatch(db);
    if (nextSlug) {
      batch.set(doc(db, 'roomSlugs', nextSlug), {
        examId: exam.id,
        ownerId: exam.ownerId,
        joinCode: exam.joinCode,
        title: exam.title,
        isOpen: exam.status === 'open',
        createdAt: serverTimestamp(),
      });
    }
    if (oldSlug && oldSlug !== nextSlug) {
      batch.delete(doc(db, 'roomSlugs', oldSlug));
    }
    batch.update(doc(db, 'exams', exam.id), {
      roomSlug: nextSlug,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return nextSlug;
  } catch (error) {
    if (error instanceof Error && (error.message.includes('already taken') || error.message.includes('3–40'))) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getInstructorConfig(userId: string): Promise<InstructorConfigDoc | null> {
  const path = `instructorConfig/${userId}`;
  try {
    const snap = await getDoc(doc(db, 'instructorConfig', userId));
    if (!snap.exists()) return null;
    return snap.data() as InstructorConfigDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

async function allocateUniqueStartCode(): Promise<string> {
  for (let i = 0; i < 10; i++) {
    const candidate = generateJoinCode(4);
    const snap = await getDoc(doc(db, 'startCodes', candidate));
    if (!snap.exists()) return candidate;
  }
  return generateJoinCode(5);
}

async function allocateUniqueOverrideCode(): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const candidate = generateJoinCode(6);
    const snap = await getDoc(doc(db, 'overrideCodes', candidate));
    if (!snap.exists()) return candidate;
  }
  return generateJoinCode(8);
}

export async function setInstructorPassword(
  userId: string,
  newPassword: string,
  isUpdate: boolean,
): Promise<{ startCode?: string; overrideCode?: string } | undefined> {
  const path = `instructorConfig/${userId}`;
  try {
    const salt = generateSalt();
    const passwordHash = await hashPassword(newPassword, salt);
    const batch = writeBatch(db);
    if (isUpdate) {
      batch.update(doc(db, 'instructorConfig', userId), {
        passwordHash,
        salt,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return undefined;
    } else {
      const [startCode, overrideCode] = await Promise.all([
        allocateUniqueStartCode(),
        allocateUniqueOverrideCode(),
      ]);
      batch.set(doc(db, 'instructorConfig', userId), {
        ownerId: userId,
        passwordHash,
        salt,
        startCode,
        overrideCode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'startCodes', startCode), {
        ownerId: userId,
        createdAt: serverTimestamp(),
      });
      batch.set(doc(db, 'overrideCodes', overrideCode), {
        ownerId: userId,
        used: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return { startCode, overrideCode };
    }
  } catch (error) {
    handleFirestoreError(error, isUpdate ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function ensureInstructorOverrideCode(userId: string): Promise<string> {
  const path = `instructorConfig/${userId}`;
  try {
    const cfg = await getInstructorConfig(userId);
    if (cfg?.overrideCode) return cfg.overrideCode;
    const overrideCode = await allocateUniqueOverrideCode();
    const batch = writeBatch(db);
    batch.update(doc(db, 'instructorConfig', userId), {
      overrideCode,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'overrideCodes', overrideCode), {
      ownerId: userId,
      used: false,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return overrideCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getOverrideCodeStatus(code: string): Promise<OverrideCodeDoc | null> {
  const clean = normalizeJoinCode(code);
  if (clean.length < 4) return null;
  const path = `overrideCodes/${clean}`;
  try {
    const snap = await getDoc(doc(db, 'overrideCodes', clean));
    if (!snap.exists()) return null;
    return snap.data() as OverrideCodeDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function regenerateInstructorOverrideCode(
  userId: string,
  oldOverrideCode?: string,
): Promise<string> {
  const path = `instructorConfig/${userId}`;
  try {
    const nextCode = await allocateUniqueOverrideCode();
    const batch = writeBatch(db);
    batch.update(doc(db, 'instructorConfig', userId), {
      overrideCode: nextCode,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'overrideCodes', nextCode), {
      ownerId: userId,
      used: false,
      createdAt: serverTimestamp(),
    });
    if (oldOverrideCode && oldOverrideCode !== nextCode) {
      batch.delete(doc(db, 'overrideCodes', oldOverrideCode));
    }
    await batch.commit();
    return nextCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function unlockAttemptWithOverrideCode(
  exam: ExamDoc,
  attempt: AttemptDoc,
  rawCode: string,
  nextViolationLog: string[],
): Promise<{ ok: boolean; reason?: string }> {
  const clean = normalizeJoinCode(rawCode);
  if (clean.length < 4) {
    return { ok: false, reason: 'Enter the instructor override code.' };
  }
  const codePath = `overrideCodes/${clean}`;
  try {
    const codeSnap = await getDoc(doc(db, 'overrideCodes', clean));
    if (!codeSnap.exists()) {
      return { ok: false, reason: 'Invalid override code. Check with your instructor.' };
    }
    const data = codeSnap.data() as OverrideCodeDoc;
    if (data.ownerId !== exam.ownerId) {
      return { ok: false, reason: 'This override code does not belong to this instructor.' };
    }
    if (data.used) {
      return {
        ok: false,
        reason: 'This override code has already been used and expired. Ask the instructor to regenerate a new code.',
      };
    }

    const safeLog = nextViolationLog.slice(-LIMITS.MAX_VIOLATION_LOG);
    const batch = writeBatch(db);
    batch.update(doc(db, 'overrideCodes', clean), {
      used: true,
      usedAt: serverTimestamp(),
      usedByStudentUid: attempt.studentUid,
      usedByStudentName: clampString(attempt.studentName, LIMITS.STUDENT_NAME_MAX),
      usedExamId: exam.id,
    });
    batch.update(doc(db, 'exams', exam.id, 'attempts', attempt.studentUid), {
      violationLockExpiresAtMs: null,
      violationOverrideUsed: true,
      overrideCodeUsed: clean,
      violationLog: safeLog,
      lastActiveAt: serverTimestamp(),
    });
    await batch.commit();
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, codePath);
  }
}

export async function ensureInstructorStartCode(userId: string): Promise<string> {
  const path = `instructorConfig/${userId}`;
  try {
    const cfg = await getInstructorConfig(userId);
    if (cfg?.startCode) return cfg.startCode;
    const startCode = await allocateUniqueStartCode();
    const batch = writeBatch(db);
    batch.update(doc(db, 'instructorConfig', userId), {
      startCode,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'startCodes', startCode), {
      ownerId: userId,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return startCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function regenerateInstructorStartCode(
  userId: string,
  oldStartCode?: string,
): Promise<string> {
  const path = `instructorConfig/${userId}`;
  try {
    const nextCode = await allocateUniqueStartCode();
    const batch = writeBatch(db);
    batch.update(doc(db, 'instructorConfig', userId), {
      startCode: nextCode,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'startCodes', nextCode), {
      ownerId: userId,
      createdAt: serverTimestamp(),
    });
    if (oldStartCode && oldStartCode !== nextCode) {
      batch.delete(doc(db, 'startCodes', oldStartCode));
    }
    await batch.commit();
    return nextCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function verifyStartCodeForExam(
  rawCode: string,
  examOwnerId: string,
): Promise<boolean> {
  const clean = normalizeJoinCode(rawCode);
  if (clean.length < 4) return false;
  const path = `startCodes/${clean}`;
  try {
    const snap = await getDoc(doc(db, 'startCodes', clean));
    if (!snap.exists()) return false;
    const data = snap.data() as StartCodeDoc;
    return data.ownerId === examOwnerId;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function verifyInstructorPassword(
  userId: string,
  candidatePassword: string,
): Promise<boolean> {
  const config = await getInstructorConfig(userId);
  if (!config) return false;
  const computed = await hashPassword(candidatePassword, config.salt);
  return computed === config.passwordHash;
}

async function allocateUniqueJoinCode(): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const candidate = generateJoinCode(6);
    const snap = await getDoc(doc(db, 'roomCodes', candidate));
    if (!snap.exists()) return candidate;
  }
  return generateJoinCode(8);
}

export async function createExam(
  ownerId: string,
  input: {
    title: string;
    description: string;
    durationMinutes: number;
    maxStudents?: number;
  },
): Promise<ExamDoc> {
  const examId = generateId('exam', 18);
  const path = `exams/${examId}`;
  try {
    const joinCode = await allocateUniqueJoinCode();
    const title = clampString(input.title, LIMITS.TITLE_MAX) || 'Untitled Exam';
    const description = clampString(input.description, LIMITS.DESC_MAX);
    const durationMinutes = clampNumber(
      input.durationMinutes,
      LIMITS.DURATION_MIN,
      LIMITS.DURATION_MAX,
    );
    const maxStudents = clampNumber(
      input.maxStudents ?? 25,
      LIMITS.MAX_STUDENTS_MIN,
      LIMITS.MAX_STUDENTS_MAX,
    );

    const examPayload = {
      ownerId,
      joinCode,
      title,
      description,
      durationMinutes,
      status: 'open' as ExamStatus,
      shuffleQuestions: true,
      shuffleOptions: false,
      maxViolations: 3,
      autoSubmitOnMaxViolations: true,
      requireFullscreen: false,
      resultsPublished: false,
      allowAnswerReview: false,
      questionCount: 0,
      maxStudents,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const roomCodePayload = {
      examId,
      ownerId,
      title,
      isOpen: true,
      createdAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'exams', examId), examPayload);
    batch.set(doc(db, 'roomCodes', joinCode), roomCodePayload);
    await batch.commit();

    const created = await getExamById(examId);
    if (!created) throw new Error('Exam could not be loaded after creation.');
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateExamSettings(
  exam: ExamDoc,
  patch: Partial<{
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
    allowAnswerReview: boolean;
    maxStudents: number;
  }>,
): Promise<void> {
  const path = `exams/${exam.id}`;
  try {
    const nextTitle =
      patch.title !== undefined
        ? clampString(patch.title, LIMITS.TITLE_MAX) || exam.title
        : exam.title;
    const nextDesc =
      patch.description !== undefined
        ? clampString(patch.description, LIMITS.DESC_MAX)
        : exam.description;
    const nextDuration =
      patch.durationMinutes !== undefined
        ? clampNumber(patch.durationMinutes, LIMITS.DURATION_MIN, LIMITS.DURATION_MAX)
        : exam.durationMinutes;
    const nextMaxViolations =
      patch.maxViolations !== undefined
        ? clampNumber(
            patch.maxViolations,
            LIMITS.MAX_VIOLATIONS_MIN,
            LIMITS.MAX_VIOLATIONS_MAX,
          )
        : exam.maxViolations;
    const nextMaxStudents =
      patch.maxStudents !== undefined
        ? clampNumber(patch.maxStudents, LIMITS.MAX_STUDENTS_MIN, LIMITS.MAX_STUDENTS_MAX)
        : exam.maxStudents;
    const nextStatus = patch.status ?? exam.status;

    const batch = writeBatch(db);
    batch.update(doc(db, 'exams', exam.id), {
      title: nextTitle,
      description: nextDesc,
      durationMinutes: nextDuration,
      status: nextStatus,
      shuffleQuestions: patch.shuffleQuestions ?? exam.shuffleQuestions,
      shuffleOptions: patch.shuffleOptions ?? exam.shuffleOptions,
      maxViolations: nextMaxViolations,
      autoSubmitOnMaxViolations:
        patch.autoSubmitOnMaxViolations ?? exam.autoSubmitOnMaxViolations,
      requireFullscreen: patch.requireFullscreen ?? exam.requireFullscreen,
      resultsPublished: patch.resultsPublished ?? exam.resultsPublished,
      allowAnswerReview: patch.allowAnswerReview ?? exam.allowAnswerReview ?? false,
      maxStudents: nextMaxStudents,
      updatedAt: serverTimestamp(),
    });

    if (nextTitle !== exam.title || nextStatus !== exam.status) {
      batch.update(doc(db, 'roomCodes', exam.joinCode), {
        title: nextTitle,
        isOpen: nextStatus === 'open',
      });
      if (exam.roomSlug) {
        batch.update(doc(db, 'roomSlugs', exam.roomSlug), {
          joinCode: exam.joinCode,
          title: nextTitle,
          isOpen: nextStatus === 'open',
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function regenerateJoinCode(exam: ExamDoc): Promise<string> {
  const path = `exams/${exam.id}`;
  try {
    const nextCode = await allocateUniqueJoinCode();
    const batch = writeBatch(db);
    batch.update(doc(db, 'exams', exam.id), {
      joinCode: nextCode,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'roomCodes', nextCode), {
      examId: exam.id,
      ownerId: exam.ownerId,
      title: exam.title,
      isOpen: exam.status === 'open',
      createdAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'roomCodes', exam.joinCode));
    if (exam.roomSlug) {
      batch.update(doc(db, 'roomSlugs', exam.roomSlug), {
        joinCode: nextCode,
        title: exam.title,
        isOpen: exam.status === 'open',
      });
    }
    await batch.commit();
    return nextCode;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteExam(exam: ExamDoc): Promise<void> {
  const path = `exams/${exam.id}`;
  try {
    const [qSnap, kSnap, aSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, `exams/${exam.id}/questions`),
          where('ownerId', '==', exam.ownerId),
          limit(100),
        ),
      ),
      getDocs(
        query(
          collection(db, `exams/${exam.id}/answerKeys`),
          where('ownerId', '==', exam.ownerId),
          limit(100),
        ),
      ),
      getDocs(
        query(
          collection(db, `exams/${exam.id}/attempts`),
          where('ownerId', '==', exam.ownerId),
          limit(100),
        ),
      ),
    ]);

    const batch = writeBatch(db);
    qSnap.forEach((d) => batch.delete(d.ref));
    kSnap.forEach((d) => batch.delete(d.ref));
    aSnap.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'roomCodes', exam.joinCode));
    if (exam.roomSlug) {
      batch.delete(doc(db, 'roomSlugs', exam.roomSlug));
    }
    batch.delete(doc(db, 'exams', exam.id));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchExamQuestions(
  examId: string,
  ownerId?: string,
): Promise<QuestionDoc[]> {
  const path = `exams/${examId}/questions`;
  try {
    const q = ownerId
      ? query(collection(db, path), where('ownerId', '==', ownerId), limit(LIMITS.MAX_QUESTIONS))
      : query(collection(db, path), orderBy('order', 'asc'), limit(LIMITS.MAX_QUESTIONS));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<QuestionDoc, 'id'>) }));
    return list.sort((a, b) => a.order - b.order);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchExamAnswerKeys(
  examId: string,
  ownerId: string,
): Promise<Record<string, AnswerKeyDoc>> {
  const path = `exams/${examId}/answerKeys`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', ownerId),
      limit(LIMITS.MAX_QUESTIONS),
    );
    const snap = await getDocs(q);
    const map: Record<string, AnswerKeyDoc> = {};
    snap.docs.forEach((d) => {
      map[d.id] = { id: d.id, ...(d.data() as Omit<AnswerKeyDoc, 'id'>) };
    });
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchExamAnswerKeysForReview(
  examId: string,
): Promise<Record<string, AnswerKeyDoc>> {
  const path = `exams/${examId}/answerKeys`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(LIMITS.MAX_QUESTIONS)));
    const map: Record<string, AnswerKeyDoc> = {};
    snap.docs.forEach((d) => {
      map[d.id] = { id: d.id, ...(d.data() as Omit<AnswerKeyDoc, 'id'>) };
    });
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveQuestion(
  exam: ExamDoc,
  draft: EditableQuestionDraft,
  currentQuestionsCount: number,
  orderIndex?: number,
): Promise<string> {
  const isNew = !draft.id;
  const questionId = draft.id ?? generateId('q', 14);
  const path = `exams/${exam.id}/questions/${questionId}`;
  try {
    const cleanOptions = draft.options
      .map((o) => clampString(o, LIMITS.OPTION_MAX_LEN))
      .filter((o) => o.length > 0)
      .slice(0, LIMITS.OPTIONS_MAX);

    if (cleanOptions.length < LIMITS.OPTIONS_MIN) {
      throw new Error('Please provide at least 2 answer options.');
    }

    const safeCorrectIndex = clampNumber(draft.correctIndex, 0, cleanOptions.length - 1);
    const prompt = clampString(draft.prompt, LIMITS.PROMPT_MAX);
    if (!prompt) {
      throw new Error('Question prompt cannot be empty.');
    }
    const points = clampNumber(draft.points, 1, 100);
    const explanation = clampString(draft.explanation, LIMITS.EXPLANATION_MAX);
    const order = orderIndex ?? currentQuestionsCount;

    const batch = writeBatch(db);
    if (isNew) {
      batch.set(doc(db, 'exams', exam.id, 'questions', questionId), {
        examId: exam.id,
        ownerId: exam.ownerId,
        prompt,
        options: cleanOptions,
        points,
        order,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'exams', exam.id, 'answerKeys', questionId), {
        examId: exam.id,
        ownerId: exam.ownerId,
        correctIndex: safeCorrectIndex,
        explanation,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'exams', exam.id), {
        questionCount: Math.min(LIMITS.MAX_QUESTIONS, currentQuestionsCount + 1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(doc(db, 'exams', exam.id, 'questions', questionId), {
        prompt,
        options: cleanOptions,
        points,
        order,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'exams', exam.id, 'answerKeys', questionId), {
        correctIndex: safeCorrectIndex,
        explanation,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return questionId;
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteQuestion(
  exam: ExamDoc,
  questionId: string,
  remainingQuestions: QuestionDoc[],
): Promise<void> {
  const path = `exams/${exam.id}/questions/${questionId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'exams', exam.id, 'questions', questionId));
    batch.delete(doc(db, 'exams', exam.id, 'answerKeys', questionId));
    remainingQuestions.forEach((q, idx) => {
      if (q.order !== idx) {
        batch.update(doc(db, 'exams', exam.id, 'questions', q.id), {
          order: idx,
          updatedAt: serverTimestamp(),
        });
      }
    });
    batch.update(doc(db, 'exams', exam.id), {
      questionCount: remainingQuestions.length,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function reorderQuestions(
  examId: string,
  orderedQuestions: QuestionDoc[],
): Promise<void> {
  const path = `exams/${examId}/questions`;
  try {
    const batch = writeBatch(db);
    orderedQuestions.forEach((q, idx) => {
      batch.update(doc(db, 'exams', examId, 'questions', q.id), {
        order: idx,
        updatedAt: serverTimestamp(),
      });
    });
    batch.update(doc(db, 'exams', examId), {
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function loadSampleQuestions(
  exam: ExamDoc,
  existingCount: number,
): Promise<void> {
  const path = `exams/${exam.id}/questions`;
  try {
    const batch = writeBatch(db);
    let added = 0;
    SAMPLE_MCQ_PAPER.forEach((item, idx) => {
      if (existingCount + added >= LIMITS.MAX_QUESTIONS) return;
      const qid = generateId('q', 14);
      batch.set(doc(db, 'exams', exam.id, 'questions', qid), {
        examId: exam.id,
        ownerId: exam.ownerId,
        prompt: item.prompt,
        options: item.options,
        points: item.points,
        order: existingCount + idx,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'exams', exam.id, 'answerKeys', qid), {
        examId: exam.id,
        ownerId: exam.ownerId,
        correctIndex: item.correctIndex,
        explanation: item.explanation,
        updatedAt: serverTimestamp(),
      });
      added++;
    });
    batch.update(doc(db, 'exams', exam.id), {
      questionCount: existingCount + added,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveQuestionsBatch(
  exam: ExamDoc,
  drafts: EditableQuestionDraft[],
  existingQuestions: QuestionDoc[],
  mode: 'append' | 'replace',
): Promise<number> {
  const path = `exams/${exam.id}/questions`;
  try {
    const cleaned = drafts
      .map((d) => {
        const prompt = clampString(d.prompt, LIMITS.PROMPT_MAX);
        const options = d.options
          .map((o) => clampString(o, LIMITS.OPTION_MAX_LEN))
          .filter((o) => o.length > 0)
          .slice(0, LIMITS.OPTIONS_MAX);
        if (!prompt || options.length < LIMITS.OPTIONS_MIN) return null;
        return {
          prompt,
          options,
          correctIndex: clampNumber(d.correctIndex, 0, options.length - 1),
          points: clampNumber(d.points, 1, 100),
          explanation: clampString(d.explanation, LIMITS.EXPLANATION_MAX),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (cleaned.length === 0) {
      throw new Error('No valid MCQ questions to save.');
    }

    const startOrder = mode === 'replace' ? 0 : existingQuestions.length;
    const capacity = Math.max(0, LIMITS.MAX_QUESTIONS - startOrder);
    const toInsert = cleaned.slice(0, capacity);

    if (toInsert.length === 0) {
      throw new Error(`This exam already has the maximum of ${LIMITS.MAX_QUESTIONS} questions.`);
    }

    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    if (mode === 'replace') {
      for (const q of existingQuestions) {
        ops.push((b) => {
          b.delete(doc(db, 'exams', exam.id, 'questions', q.id));
          b.delete(doc(db, 'exams', exam.id, 'answerKeys', q.id));
        });
      }
    }

    toInsert.forEach((item, idx) => {
      const qid = generateId('q', 14);
      ops.push((b) => {
        b.set(doc(db, 'exams', exam.id, 'questions', qid), {
          examId: exam.id,
          ownerId: exam.ownerId,
          prompt: item.prompt,
          options: item.options,
          points: item.points,
          order: startOrder + idx,
          updatedAt: serverTimestamp(),
        });
        b.set(doc(db, 'exams', exam.id, 'answerKeys', qid), {
          examId: exam.id,
          ownerId: exam.ownerId,
          correctIndex: item.correctIndex,
          explanation: item.explanation,
          updatedAt: serverTimestamp(),
        });
      });
    });

    const finalCount = startOrder + toInsert.length;

    // Commit in chunks of 180 items (~360 writes) to stay safely under Firestore's 500-op batch limit
    const CHUNK = 180;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const applyOp of ops.slice(i, i + CHUNK)) {
        applyOp(batch);
      }
      if (i + CHUNK >= ops.length) {
        batch.update(doc(db, 'exams', exam.id), {
          questionCount: finalCount,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    return toInsert.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function getStudentAttempt(
  examId: string,
  studentUid: string,
): Promise<AttemptDoc | null> {
  const path = `exams/${examId}/attempts/${studentUid}`;
  try {
    const snap = await getDoc(doc(db, 'exams', examId, 'attempts', studentUid));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<AttemptDoc, 'id'>) };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function startStudentAttempt(
  exam: ExamDoc,
  studentUid: string,
  studentName: string,
  studentCode: string,
  questions: QuestionDoc[],
): Promise<AttemptDoc> {
  const path = `exams/${exam.id}/attempts/${studentUid}`;
  try {
    const cleanName = clampString(studentName, LIMITS.STUDENT_NAME_MAX);
    const cleanCode = clampString(studentCode, LIMITS.STUDENT_CODE_MAX);
    if (!cleanName) {
      throw new Error('Please enter your full name before starting.');
    }

    const baseIds = questions.map((q) => q.id);
    const questionOrder = exam.shuffleQuestions
      ? seededShuffle(baseIds, `${exam.id}:${studentUid}:questions`)
      : baseIds;

    const expiresAtMs = Date.now() + exam.durationMinutes * 60 * 1000;

    await writeBatch(db)
      .set(doc(db, 'exams', exam.id, 'attempts', studentUid), {
        examId: exam.id,
        ownerId: exam.ownerId,
        studentUid,
        studentName: cleanName,
        studentCode: cleanCode,
        status: 'in_progress' as AttemptStatus,
        questionOrder,
        answers: {},
        flaggedQuestionIds: [],
        answeredCount: 0,
        totalQuestions: questions.length,
        violationCount: 0,
        violationLog: [],
        startedAt: serverTimestamp(),
        expiresAtMs,
        submittedAt: null,
        lastActiveAt: serverTimestamp(),
        violationLockExpiresAtMs: null,
        violationOverrideUsed: false,
      })
      .commit();

    const created = await getStudentAttempt(exam.id, studentUid);
    if (!created) throw new Error('Unable to start exam attempt.');
    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveAttemptProgress(
  examId: string,
  studentUid: string,
  answers: Record<string, number>,
  flaggedQuestionIds: string[],
): Promise<void> {
  const path = `exams/${examId}/attempts/${studentUid}`;
  try {
    const safeFlags = flaggedQuestionIds.slice(0, LIMITS.MAX_QUESTIONS);
    await updateDoc(doc(db, 'exams', examId, 'attempts', studentUid), {
      answers,
      flaggedQuestionIds: safeFlags,
      answeredCount: Object.keys(answers).length,
      lastActiveAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordAttemptViolation(
  examId: string,
  studentUid: string,
  violationCount: number,
  violationLog: string[],
  violationLockExpiresAtMs?: number | null,
): Promise<void> {
  const path = `exams/${examId}/attempts/${studentUid}`;
  try {
    const safeLog = violationLog.slice(-LIMITS.MAX_VIOLATION_LOG);
    const patch: Record<string, unknown> = {
      violationCount,
      violationLog: safeLog,
      lastActiveAt: serverTimestamp(),
    };
    if (violationLockExpiresAtMs !== undefined) {
      patch.violationLockExpiresAtMs = violationLockExpiresAtMs;
    }
    await updateDoc(doc(db, 'exams', examId, 'attempts', studentUid), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function submitStudentAttempt(
  examId: string,
  studentUid: string,
  payload: {
    answers: Record<string, number>;
    flaggedQuestionIds: string[];
    violationCount: number;
    violationLog: string[];
    status: Exclude<AttemptStatus, 'in_progress'>;
  },
): Promise<void> {
  const path = `exams/${examId}/attempts/${studentUid}`;
  try {
    await updateDoc(doc(db, 'exams', examId, 'attempts', studentUid), {
      answers: payload.answers,
      flaggedQuestionIds: payload.flaggedQuestionIds.slice(0, LIMITS.MAX_QUESTIONS),
      answeredCount: Object.keys(payload.answers).length,
      violationCount: payload.violationCount,
      violationLog: payload.violationLog.slice(-LIMITS.MAX_VIOLATION_LOG),
      violationLockExpiresAtMs: null,
      status: payload.status,
      submittedAt: serverTimestamp(),
      lastActiveAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function gradeAllAttempts(
  examId: string,
  attempts: AttemptDoc[],
  questions: QuestionDoc[],
  answerKeys: Record<string, AnswerKeyDoc>,
): Promise<number> {
  const path = `exams/${examId}/attempts`;
  try {
    const batch = writeBatch(db);
    let gradedCount = 0;
    for (const attempt of attempts) {
      const { score, maxScore } = computeAttemptScore(attempt, questions, answerKeys);
      batch.update(doc(db, 'exams', examId, 'attempts', attempt.studentUid), {
        score,
        maxScore,
        gradedAt: serverTimestamp(),
      });
      gradedCount++;
    }
    if (gradedCount > 0) {
      await batch.commit();
    }
    return gradedCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resetStudentAttempt(
  examId: string,
  studentUid: string,
): Promise<void> {
  const path = `exams/${examId}/attempts/${studentUid}`;
  try {
    await deleteDoc(doc(db, 'exams', examId, 'attempts', studentUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
