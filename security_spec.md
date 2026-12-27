# ProctorSheet Security Specification

## 1. Data Invariants
1. **Answer Key Isolation**: Only the exam owner (`ownerId == request.auth.uid`) may read, list, create, update, or delete `/exams/{examId}/answerKeys/{questionId}`. Students can never inspect correct answers.
2. **Owner Sovereignty**: Exams, room codes, questions, and answer keys can only be modified or deleted by the creator whose `uid` matches `ownerId`.
3. **One Attempt Per Student**: Each student's attempt is keyed by `/exams/{examId}/attempts/{request.auth.uid}`. A student can only read/create/update their own attempt.
4. **No Self-Grading**: Students cannot set or modify `score`, `maxScore`, or `gradedAt`. Only the exam instructor (`ownerId`) can write grading fields.
5. **Terminal State Lock**: Once an attempt status transitions away from `'in_progress'` (`submitted`, `auto_submitted_time`, `auto_submitted_violation`), the student can never alter answers, status, or violation counts.
6. **Monotonic Violations**: A student updating `violationCount` cannot decrease it below the existing recorded count.
7. **Room Code Enumeration Guard**: `/roomCodes/{joinCode}` permits exact `get` only and explicitly forbids `list` scraping.

## 2. The "Dirty Dozen" Attack Payloads
1. Student attempts `get` on `/exams/{examId}/answerKeys/q1` -> `PERMISSION_DENIED`.
2. Student attempts `create` on `/exams/{examId}/attempts/otherUserUid` -> `PERMISSION_DENIED`.
3. Student attempts `update` setting `score: 100` on own attempt -> `PERMISSION_DENIED`.
4. Student attempts `update` adding shadow field `isVerified: true` -> `PERMISSION_DENIED`.
5. Student attempts `update` changing `answers` after `status == 'submitted'` -> `PERMISSION_DENIED`.
6. Student attempts `update` resetting `violationCount: 0` when existing is `2` -> `PERMISSION_DENIED`.
7. Unverified email user attempts to create an exam -> `PERMISSION_DENIED`.
8. Non-owner attempts to list `/exams` belonging to another instructor -> `PERMISSION_DENIED`.
9. Client attempts `list` on `/roomCodes` -> `PERMISSION_DENIED`.
10. Client injects 2KB ID string into `{examId}` -> `PERMISSION_DENIED`.
11. Client supplies forged `createdAt` timestamp instead of `request.time` -> `PERMISSION_DENIED`.
12. Student attempts to read another student's attempt at `/exams/{examId}/attempts/peerUid` -> `PERMISSION_DENIED`.
