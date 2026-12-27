# ProctorSheet

A monochrome, Inter-typed online MCQ examination platform built for
classroom cohorts (15--20+ students), backed by Firebase Authentication
(Google Sign-In) and Cloud Firestore for real-time proctoring and
persistent storage.

## Features

### Instructor Console

-   **Password-protected access:** First-time setup stores a salted
    SHA-256 passcode hash in Firestore at `/instructorConfig/{uid}`.
    Includes **Lock Console** and **Change Password** actions, with
    session-scoped unlock state.
-   **Exam room management:** Create, edit, open, close, save as draft,
    or permanently delete exam rooms. Configure duration (1--240
    minutes) and room capacity (1--100 students).
-   **MCQ paper editor:** Add, edit, reorder, duplicate, or shuffle the
    master question order. Assign point values and optional
    instructor-only marking notes. Load 10 sample MCQs with one click.
-   **Isolated answer keys:** Correct answer indices and explanations
    are stored in a separate instructor-only subcollection:
    `/exams/{examId}/answerKeys/{questionId}`.
-   **Shareable access links:**
    -   Six-character room code using `?join=CODE`, with one-click copy
        and regeneration.
    -   Simple room name/custom redirect using `?room=your-room-name`.
        Room names must contain 3--40 lowercase letters, numbers, or
        hyphens.
-   **Per-student randomization:** Optionally shuffle question order and
    answer options (A/B/C/D) deterministically for each student.
    Refreshing preserves each student's assigned order.
-   **Live cohort monitor:** Real-time `onSnapshot` table showing joined
    students, status, progress bars, live scores, and tab-switch strike
    counts. Includes search/filter tabs, submission inspection, attempt
    reset, score release, and CSV export.
-   **Submission inspection:** Compare each response against the answer
    key and review timestamped integrity events.
-   **Cohort analytics:** View average, median, score range, total
    violations, per-question accuracy, and answer-option distribution
    percentages.
-   **Preview paper:** Test the student experience locally---including
    timer, progress, shuffle, and tab-switch overlay---without creating
    a database attempt.

### Student Exam Experience

-   **Standalone join mode:** A `?room=` or `?join=` link opens a
    focused Join Exam page without navigation to the main dashboard or
    Instructor tab.
-   **Pre-exam briefing:** Students sign in with Google, enter their
    required full name and optional Student ID / Roll No., review exam
    rules and strike limits, and confirm before starting.
-   **Pinned exam header:** Displays exam title, student name, countdown
    timer (`MM:SS`), warning counter (`0/N`), fullscreen toggle, and a
    full-width progress bar showing completed, remaining, and percentage
    counts.
-   **Question navigator:** Filter questions by All, Left, or Flag.
    Visual states distinguish answered, unanswered, current, and flagged
    questions.
-   **Keyboard shortcuts:**
    -   `1–6` or `A–F`: Select an answer option.
    -   `ArrowLeft` / `ArrowRight` or `P` / `N`: Navigate between
        questions.
    -   `F`: Flag the current question.
-   **Auto-save and refresh resilience:** Progress is saved to Firestore
    automatically (debounced). Refreshing preserves question order,
    answers, flagged items, timer, and recorded violations.
-   **Submission receipt:** Confirms final status---Submitted,
    Auto-submitted · Time up, or Auto-submitted · Violation
    limit---along with answered count and integrity event log. The
    receipt updates when the instructor publishes scores.

### Anti-Cheating Controls

-   **Tab-switching and focus detection:** Tracks `visibilitychange`
    events (tab switches or minimized browser) and debounced
    `window.blur` events (switching apps or windows).
-   **Fullscreen enforcement:** Optional fullscreen request at exam
    start. Exiting fullscreen can generate a strike.
-   **Input restrictions:** Disables right-click context menus, text
    selection, copy/cut/paste, and selected shortcuts
    (`Ctrl/Cmd+C/V/X/U/P/A/S`, `F12`, and `PrintScreen`).
-   **Violation strikes and auto-submit:** Displays an immediate
    full-screen warning with a timestamped strike count. Optionally
    locks and auto-submits the paper when the configured maximum strike
    limit (1--10) is reached.

> **Important:** Browser-based controls can detect and discourage
> certain behaviors, but they cannot guarantee that a student will not
> use another device, browser, or operating-system feature. Use active
> invigilation and a controlled exam environment where appropriate.

## Tech Stack

  -----------------------------------------------------------------------
  Area                                Technologies
  ----------------------------------- -----------------------------------
  Frontend                            React 19, TypeScript, Vite

  Styling                             Tailwind CSS v4

  Icons                               Lucide React

  Typography                          Inter (UI and prose), JetBrains
                                      Mono (join codes, timers, and
                                      tabular figures)

  Backend and database                Firebase Authentication (Google
                                      Sign-In), Cloud Firestore

  Real-time updates                   Firestore real-time listeners
                                      (`onSnapshot`)

  Data operations                     Atomic batched writes and Firestore
                                      security rules
  -----------------------------------------------------------------------

The visual design uses a monochrome palette with rounded buttons and
controls.

## Firestore Data Structure

  -------------------------------------------------------------------------------------------
  Firestore path                              Purpose                 Access
  ------------------------------------------- ----------------------- -----------------------
  `/instructorConfig/{userId}`                Salted SHA-256 console  Owner only; listing
                                              passcode hash           disabled

  `/roomCodes/{joinCode}`                     Exact-match room-code   Authenticated exact
                                              lookup                  `get` only; listing
                                                                      disabled; owner writes

  `/roomSlugs/{slug}`                         Exact-match room-name   Authenticated exact
                                              lookup                  `get` only; listing
                                                                      disabled; owner writes

  `/exams/{examId}`                           Exam settings and       Owner lists/writes;
                                              metadata; contains no   students get
                                              answer keys             open/closed exams

  `/exams/{examId}/questions/{questionId}`    MCQ prompts, options,   Owner reads/writes;
                                              points, and order       students read while the
                                                                      exam is open

  `/exams/{examId}/answerKeys/{questionId}`   Correct option index    Owner only
                                              and marking note        

  `/exams/{examId}/attempts/{studentUid}`     Single attempt per      Student reads/updates
                                              student: order,         their own active
                                              answers, violations,    attempt; owner reads,
                                              and grade               grades, and deletes
  -------------------------------------------------------------------------------------------

Access descriptions above summarize the intended rules. The deployed
`firestore.rules` file is authoritative and must be reviewed and tested
before release.

## Quick Start Guide

### For Instructors

1.  Open the app and select **Instructor**.
2.  Sign in with Google.
3.  Set the Instructor Password when prompted during first-time setup.
4.  Select **New Exam Room** and configure the title, instructions,
    duration, and expected cohort size.
5.  Open **Questions** and add MCQs, marking the correct option for each
    question. Alternatively, select **Add 10 Sample MCQs**.
6.  Open **Settings & Link** and, if required, define a Simple Room Name
    (for example, `biology-midterm`).
7.  Review question/option shuffling and tab-switch strike settings.
8.  Set the room status to **Open**, then copy the access link or
    six-character code and share it with students.
9.  During the exam, use **Live Monitor** to observe student progress
    and violations in real time.
10. After the exam, select **Grade & Release Scores**. Export the
    results as CSV if required.

### For Students

1.  Open the shared `?room=...` or `?join=...` link, or enter the room
    code on the Join Exam page.
2.  Sign in with Google.
3.  Enter a Full Name and, optionally, a Student ID / Roll No.
4.  Read the exam rules and confirm the pre-exam briefing.
5.  Select **Start Exam Now**.
6.  Keep the exam tab focused until selecting **Submit Paper** or until
    the timer expires.

## Local Development

### Prerequisites

-   Node.js and npm
-   A Firebase project
-   Firebase Authentication configured with Google Sign-In
-   Cloud Firestore enabled
-   Firebase web-app configuration available to the application

### Install Dependencies

``` bash
npm install
```

### Start the Development Server

``` bash
npm run dev
```

Vite starts the development server on port `3000`.

### Run the TypeScript Check

``` bash
npm run lint
```

This runs the TypeScript check (`tsc --noEmit`).

### Build for Production

``` bash
npm run build
```

The production build is generated in the `dist/` directory.

## Project Security

-   Firestore security rules are maintained in `firestore.rules`.
-   The schema reference is maintained in `firebase-blueprint.json`.
-   Security rules are validated with ESLint using
    `@firebase/eslint-plugin-security-rules`.
-   Review and test `firestore.rules` before deploying the platform or
    using it for high-stakes assessments.
-   Confirm that answer keys and instructor-only marking notes cannot be
    read by student accounts.
-   Verify that students can access only their own active attempts and
    cannot modify locked or submitted attempts.
-   Test ownership checks, room-code/slug lookup permissions,
    strike-count integrity, and grading permissions using the Firebase
    Emulator Suite or a dedicated test project.

## Security Note

ProctorSheet runs as a client-side application using Google Sign-In. The
instructor passcode protects access to the instructor interface within
the browser session; it is **not** a substitute for server-enforced
authorization.

Firestore security rules are the enforcement boundary for data access
and integrity. They must enforce ownership, answer-key isolation, single
attempts, monotonic violation counts, and locked post-submission state.
Never rely on hidden UI elements or client-side checks to protect
sensitive data.

Before a broad rollout, test the complete student and instructor flows
with separate test accounts and verify the deployed Firestore rules. For
high-stakes assessments, consider additional server-side validation and
supervised exam arrangements.
