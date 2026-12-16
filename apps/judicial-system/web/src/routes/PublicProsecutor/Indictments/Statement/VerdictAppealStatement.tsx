import Statement from '@judicial/judicial-system-web/src/routes/Shared/AppealToCourtOfAppeals/Statement'

/**
 * The public prosecution office's greinargerð for a verdict appeal (áfrýjun).
 * Reuses the shared Statement upload/send flow with the prosecution's
 * verdict-appeal file categories and the case's verdictAppealCase as the
 * event-log target.
 */
const VerdictAppealStatement = () => <Statement isVerdictAppeal />

export default VerdictAppealStatement
