/** Quiz roster scoring, ranking, and per-question answer formatting. */

function toAnswerMap(correctAnswersMap) {
  if (correctAnswersMap instanceof Map) return correctAnswersMap;
  if (!correctAnswersMap || typeof correctAnswersMap !== 'object') return new Map();
  return new Map(Object.entries(correctAnswersMap));
}

export function computeRosterScores({
  participants = [],
  questions = [],
  votes = [],
  correctAnswersMap = new Map()
} = {}) {
  const answerMap = toAnswerMap(correctAnswersMap);
  const sortedQuestions = [...questions].sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
  const isGraded = (q) => q.mode === 'mcq' && (Boolean(q.config?.isGraded) || answerMap.has(q.id));
  const gradedQuestionsCount = sortedQuestions.filter(isGraded).length;

  const voteLookup = new Map();
  for (const v of votes) {
    voteLookup.set(`${v.participant_id}:${v.question_id}`, v);
  }

  const rows = participants.map((p) => {
    let answeredCount = 0;
    let correctCount = 0;
    const perQuestion = sortedQuestions.map((q) => {
      const vote = voteLookup.get(`${p.id}:${q.id}`);
      if (!vote || !vote.payload) return '';
      answeredCount += 1;
      if (q.mode === '2d') {
        const x = Number(vote.payload.x ?? 0);
        const y = Number(vote.payload.y ?? 0);
        return `(X: ${x}, Y: ${y})`;
      }
      const label = vote.payload.choiceLabel ?? '';
      const correctIdx = answerMap.get(q.id);
      if (isGraded(q) && Number.isInteger(correctIdx)) {
        const isCorrect = vote.payload.choiceIndex === correctIdx;
        if (isCorrect) correctCount += 1;
        return `${isCorrect ? '✓' : '✗'} ${label}`;
      }
      return label;
    });
    return {
      participant: p,
      answeredCount,
      totalQuestions: sortedQuestions.length,
      correctCount,
      gradedQuestionsCount,
      perQuestion
    };
  });

  rows.sort((a, b) => (
    b.correctCount - a.correctCount
    || b.answeredCount - a.answeredCount
    || (a.participant.name || '').localeCompare(b.participant.name || '')
  ));

  return rows.map((row, idx) => ({ rank: idx + 1, ...row }));
}
