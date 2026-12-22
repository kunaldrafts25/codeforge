/** A missing or unfamiliar server outcome is not evidence of an incorrect answer. */
export function quizOutcomeLabel(outcome: unknown): string {
  switch (outcome) {
    case 'CORRECT': return 'Correct'
    case 'INCORRECT': return 'Incorrect'
    case 'UNANSWERED': return 'Unanswered'
    default: return 'Result detail unavailable'
  }
}
