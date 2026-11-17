import { Operation, OperationKind } from '../commands/commands';

/** A piece of a line: plain text, or a branch or commit in a code chip. */
export interface Segment {
  text: string;
  code?: boolean;
}

const text = (t: string): Segment => ({ text: t });
const code = (t: string): Segment => ({ text: t, code: true });

/** How the operation reads in "Continue …" and "Finish or abort the … first". */
const NOUNS: Record<OperationKind, string> = {
  merge: 'merge',
  rebase: 'rebase',
  cherryPick: 'cherry-pick',
  revert: 'revert',
  am: 'git am',
};

/** "merging", "rebasing"…, after the branch in the switcher. */
const DOING: Record<OperationKind, string> = {
  merge: 'merging',
  rebase: 'rebasing',
  cherryPick: 'cherry-picking',
  revert: 'reverting',
  am: 'applying patches',
};

/** The banner's status (spec §24.1): what runs, with branches and commits in chips. */
export function bannerStatus(op: Operation): Segment[] {
  const step = op.step;
  switch (op.kind) {
    case 'merge':
      return [
        text('Merging'),
        ...(op.branch ? [text(' '), code(op.branch)] : []),
        ...(op.onto ? [text(' into '), code(op.onto)] : []),
      ];
    case 'rebase':
      return [
        text('Rebasing'),
        ...(op.branch ? [text(' '), code(op.branch)] : []),
        ...(op.onto ? [text(' onto '), code(op.onto)] : []),
        ...(step ? [text(` · step ${step.current} of ${step.total}`)] : []),
      ];
    case 'cherryPick':
    case 'revert':
      return [
        text(op.kind === 'cherryPick' ? 'Cherry-picking' : 'Reverting'),
        ...(op.commit ? [text(' '), code(op.commit)] : []),
        ...(step ? [text(` · ${step.current} of ${step.total}`)] : []),
      ];
    case 'am':
      return [
        text('Applying patches'),
        ...(step ? [text(` · step ${step.current} of ${step.total}`)] : []),
      ];
  }
}

function files(count: number): string {
  return `${count} conflicted ${count === 1 ? 'file' : 'files'}`;
}

/** After the status: the conflicts left in gold, or none in green (spec §24.1). */
export function conflictStatus(conflicted: number): { text: string; resolved: boolean } {
  return conflicted === 0
    ? { text: '· no conflicts left', resolved: true }
    : { text: `· ${files(conflicted)}`, resolved: false };
}

export function continueLabel(kind: OperationKind): string {
  return `Continue ${NOUNS[kind]}`;
}

/** Continue's tooltip while conflicts remain (spec §24.2). */
export function continueTooltip(conflicted: number): string {
  return `Resolve ${files(conflicted)} first`;
}

/** The run labels of the banner's buttons, as the backend names its runs. */
export function stepLabel(kind: OperationKind, step: 'continue' | 'abort' | 'skip'): string {
  if (step === 'continue') return continueLabel(kind);
  if (step === 'abort') return `Abort ${NOUNS[kind]}`;
  return 'Skip commit';
}

/**
 * The branch switcher during an operation (spec §24.2): "Rebasing `feature`"
 * in a rebase, "`main` · merging" otherwise. The rail's vertical label reads
 * the same.
 */
export function switcherLabel(op: Operation, head: string | null): Segment[] {
  if (op.kind === 'rebase') {
    const branch = op.branch ?? head;
    return [text('Rebasing'), ...(branch ? [text(' '), code(branch)] : [])];
  }
  return [...(head ? [code(head), text(' · ')] : []), text(DOING[op.kind])];
}

/** The gold line over the greyed-out branch list (spec §24.2). */
export function lockLine(kind: OperationKind): string {
  return `Finish or abort the ${NOUNS[kind]} first`;
}

/** The commit box hint while its text is the untouched pre-fill (spec §24.3). */
export function prefillHint(op: Operation): Segment[] {
  if (op.kind === 'rebase' && op.stoppedAt) {
    return [text('Stopped at '), code(op.stoppedAt.sha), text(` ${op.stoppedAt.subject}`)];
  }
  return [text('Pre-filled from MERGE_MSG. Edit freely.')];
}
