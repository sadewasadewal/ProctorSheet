import type { AnswerKeyDoc, AttemptDoc, QuestionDoc } from '../../types';
import { computeAttemptScore, optionLetter } from '../../utils/exam';

interface AnalyticsTabProps {
  attempts: AttemptDoc[];
  questions: QuestionDoc[];
  answerKeys: Record<string, AnswerKeyDoc>;
}

export function AnalyticsTab({ attempts, questions, answerKeys }: AnalyticsTabProps) {
  const completed = attempts.filter((a) => a.status !== 'in_progress');
  const scored = completed.map((a) => computeAttemptScore(a, questions, answerKeys));
  const percentages = scored.map((s) =>
    s.maxScore > 0 ? Math.round((s.score / s.maxScore) * 100) : 0,
  );
  const avgPct =
    percentages.length > 0
      ? Math.round(percentages.reduce((sum, p) => sum + p, 0) / percentages.length)
      : 0;
  const sorted = [...percentages].sort((a, b) => a - b);
  const medianPct =
    sorted.length === 0
      ? 0
      : sorted.length % 2 === 1
        ? sorted[Math.floor(sorted.length / 2)]
        : Math.round((sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2);
  const highPct = sorted.length > 0 ? sorted[sorted.length - 1] : 0;
  const lowPct = sorted.length > 0 ? sorted[0] : 0;
  const totalViolations = attempts.reduce((sum, a) => sum + a.violationCount, 0);

  if (attempts.length === 0) {
    return (
      <div className="border border-neutral-200 rounded-xl bg-neutral-50 p-12 text-center">
        <h3 className="text-base font-semibold text-neutral-950 mb-2">No analytics data yet</h3>
        <p className="text-sm text-neutral-600">
          Share the room link or join code with students. Score distributions and per-question
          accuracy will appear automatically once students answer.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-10">
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-6 py-6 border-y border-neutral-200 tabular-nums">
        <div>
          <p className="text-xs text-neutral-500 mb-1">Submissions</p>
          <p className="text-2xl font-semibold text-neutral-950">
            {completed.length}
            <span className="text-sm font-normal text-neutral-400"> / {attempts.length}</span>
          </p>
        </div>
        <div>
          <p className="text-xs text-neutral-500 mb-1">Average Score</p>
          <p className="text-2xl font-semibold text-neutral-950">{avgPct}%</p>
        </div>
        <div>
          <p className="text-xs text-neutral-500 mb-1">Median Score</p>
          <p className="text-2xl font-semibold text-neutral-950">{medianPct}%</p>
        </div>
        <div>
          <p className="text-xs text-neutral-500 mb-1">Range</p>
          <p className="text-2xl font-semibold text-neutral-950">
            {lowPct}–{highPct}%
          </p>
        </div>
        <div>
          <p className="text-xs text-neutral-500 mb-1">Total Violations</p>
          <p className="text-2xl font-semibold text-neutral-950">{totalViolations}</p>
        </div>
      </div>

      <section>
        <h3 className="text-base font-semibold text-neutral-950 mb-5">
          Per-Question Accuracy
        </h3>
        <div className="divide-y divide-neutral-200 border-y border-neutral-200">
          {questions.map((q, idx) => {
            const key = answerKeys[q.id];
            const responses = attempts.filter((a) => a.answers[q.id] !== undefined);
            const correctCount =
              key === undefined
                ? 0
                : responses.filter((a) => a.answers[q.id] === key.correctIndex).length;
            const accuracy =
              responses.length > 0 ? Math.round((correctCount / responses.length) * 100) : 0;

            return (
              <div key={q.id} className="py-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
                  <p className="text-sm font-medium text-neutral-950">
                    <span className="font-mono text-neutral-500 mr-2 tabular-nums">Q{idx + 1}</span>
                    {q.prompt}
                  </p>
                  <span className="text-xs font-mono text-neutral-600 tabular-nums whitespace-nowrap shrink-0">
                    {accuracy}% correct ({correctCount}/{responses.length})
                  </span>
                </div>

                <div className="w-full h-2 bg-neutral-100">
                  <div
                    className="h-full bg-neutral-950 transition-all duration-200"
                    style={{ width: `${accuracy}%` }}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
                  {q.options.map((opt, optIdx) => {
                    const count = responses.filter((a) => a.answers[q.id] === optIdx).length;
                    const share =
                      responses.length > 0 ? Math.round((count / responses.length) * 100) : 0;
                    const isKey = key?.correctIndex === optIdx;
                    return (
                      <div key={optIdx} className="flex items-center justify-between gap-3 py-1">
                        <span
                          className={`truncate ${
                            isKey ? 'font-semibold text-neutral-950' : 'text-neutral-600'
                          }`}
                        >
                          {optionLetter(optIdx)}. {opt} {isKey ? '(Key)' : ''}
                        </span>
                        <span className="font-mono text-neutral-500 tabular-nums shrink-0">
                          {count} ({share}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
