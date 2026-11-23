import { Commit } from '../commands/commands';
import {
  OpenMerges,
  SideChain,
  closeMerge,
  openMerge,
  shownInside,
  visibleHistory,
} from './merge-collapse';

const commit = (sha: string, parents: string[] = [], head = false): Commit => ({
  sha,
  subject: sha,
  authorName: 'A',
  authorTime: 0,
  parents,
  refs: [],
  head,
  files: 0,
});

/** The rows' SHAs. */
const shas = (pages: Commit[], open: OpenMerges = new Map()) =>
  visibleHistory(pages, open).commits.map((c) => c.sha);

/** Each row as `sha>graph parents`, with `+` on an expanded merge and `-` on a collapsed one. */
const lanes = (pages: Commit[], open: OpenMerges = new Map()) =>
  visibleHistory(pages, open).lanes.map(
    (l) =>
      `${l.sha}${l.collapse === 'expanded' ? '+' : l.collapse === 'collapsed' ? '-' : ''}>${l.parents.join(',')}`,
  );

const side = (commits: Commit[], meets: string | null): SideChain => ({ commits, meets });

/*
 * main: A, B, MF (merges f), C.   f: F1 (from A), MS (merges s), F2.   s: S1 (from F1).
 * A collapsed page reads C, MF, B, A: git's first-parent order.
 */
const A = commit('A');
const B = commit('B', ['A']);
const F1 = commit('F1', ['A']);
const S1 = commit('S1', ['F1']);
const MS = commit('MS', ['F1', 'S1']);
const F2 = commit('F2', ['MS']);
const MF = commit('MF', ['B', 'F2']);
const C = commit('C', ['MF'], true);
const PAGES = [C, MF, B, A];
const MF_SIDES = [side([F2, MS, F1], 'A')];
const MS_SIDES = [side([S1], 'F1')];

describe('merge collapse', () => {
  it('shows a collapsed merge on its first parent alone, hiding its side', () => {
    expect(shas(PAGES)).toEqual(['C', 'MF', 'B', 'A']);
    expect(lanes(PAGES)).toEqual(['C>MF', 'MF->B', 'B>A', 'A>']);
  });

  it('expands one level: the side’s first-parent chain under the merge, inner merges collapsed', () => {
    const open = openMerge(new Map(), 'MF', MF_SIDES);

    expect(shas(PAGES, open)).toEqual(['C', 'MF', 'F2', 'MS', 'F1', 'B', 'A']);
    expect(lanes(PAGES, open)).toEqual([
      'C>MF',
      'MF+>B,F2',
      'F2>MS',
      'MS->F1',
      'F1>A',
      'B>A',
      'A>',
    ]);
  });

  it('expands an inner merge on its own, and collapsing the outer one hides everything inside', () => {
    const outer = openMerge(new Map(), 'MF', MF_SIDES);
    const both = openMerge(outer, 'MS', MS_SIDES);

    expect(shas(PAGES, both)).toEqual(['C', 'MF', 'F2', 'MS', 'S1', 'F1', 'B', 'A']);
    expect(lanes(PAGES, both)[3]).toBe('MS+>F1,S1');
    expect(shownInside(PAGES, both, 'MF')).toEqual(new Set(['F2', 'MS', 'S1', 'F1']));

    const closed = closeMerge(PAGES, both, 'MF');
    expect(shas(PAGES, closed)).toEqual(['C', 'MF', 'B', 'A']);
    expect([...closed.keys()]).toEqual([]);
    // Expanding it again opens one level: the inner merge is collapsed again.
    expect(shas(PAGES, openMerge(closed, 'MF', MF_SIDES))).toEqual(shas(PAGES, outer));
  });

  it('joins a side whose fork point is hidden to where it meets the merge’s first-parent chain', () => {
    // MF's side forked from a commit X hidden behind an older merge: drawn joining A.
    const F = commit('F', ['X']);
    const M = commit('M', ['A', 'F']);
    const open = openMerge(new Map(), 'M', [side([F], 'A')]);

    expect(lanes([M, A], open)).toEqual(['M+>A,F', 'F>A', 'A>']);
  });

  it('joins an inner side whose meeting point is hidden to where the outer side meets', () => {
    // O merges o (O1, N, O2); N merges n (N1) forked from X, hidden behind an older merge.
    const O2 = commit('O2', ['A']);
    const N1 = commit('N1', ['X']);
    const N = commit('N', ['O2', 'N1']);
    const O1 = commit('O1', ['N']);
    const O = commit('O', ['A', 'O1']);
    const open = openMerge(openMerge(new Map(), 'O', [side([O1, N, O2], 'A')]), 'N', [
      side([N1], 'Y'),
    ]);

    expect(lanes([O, A], open)).toEqual(['O+>A,O1', 'O1>N', 'N+>O2,N1', 'N1>A', 'O2>A', 'A>']);
  });

  it('leaves a branch continued after its merge where its own tip shows it', () => {
    // All branches: b's tip B3 shows B2 and B1, so expanding M brings nothing new.
    const B1 = commit('B1', ['A']);
    const B2 = commit('B2', ['B1']);
    const B3 = commit('B3', ['B2']);
    const M = commit('M', ['A', 'B2'], true);
    const pages = [B3, M, B2, B1, A];
    const open = openMerge(new Map(), 'M', [side([B2, B1], 'A')]);

    expect(shas(pages)).toEqual(['B3', 'M', 'B2', 'B1', 'A']);
    expect(shas(pages, open)).toEqual(['B3', 'M', 'B2', 'B1', 'A']);
    expect(lanes(pages, open)[1]).toBe('M+>A,B2');
  });

  it('hides every side of an octopus merge and expands them one after the other', () => {
    const X = commit('X', ['A']);
    const Y = commit('Y', ['A']);
    const O = commit('O', ['A', 'X', 'Y']);
    const open = openMerge(new Map(), 'O', [side([X], 'A'), side([Y], 'A')]);

    expect(shas([O, A])).toEqual(['O', 'A']);
    expect(lanes([O, A])).toEqual(['O->A', 'A>']);
    expect(lanes([O, A], open)).toEqual(['O+>A,X,Y', 'X>A', 'Y>A', 'A>']);
  });

  it('shows each commit once when two sides of an octopus share commits', () => {
    const X = commit('X', ['A']);
    const Y = commit('Y', ['X']);
    const O = commit('O', ['A', 'X', 'Y']);
    const open = openMerge(new Map(), 'O', [side([X], 'A'), side([Y, X], 'A')]);

    expect(shas([O, A], open)).toEqual(['O', 'X', 'Y', 'A']);
  });

  describe('across a page boundary', () => {
    // The first page ends on MF; the next one starts with B.
    const first = [C, MF];

    it('inserts an expanded side under the last row of a page, and the next page follows it', () => {
      const open = openMerge(new Map(), 'MF', MF_SIDES);

      expect(shas(first, open)).toEqual(['C', 'MF', 'F2', 'MS', 'F1']);
      expect(shas([...first, B, A], open)).toEqual(['C', 'MF', 'F2', 'MS', 'F1', 'B', 'A']);
      // The side's end joins A before A's page is read.
      expect(lanes(first, open).at(-1)).toBe('F1>A');
    });

    it('removes the side on collapse, the next page’s rows following the merge again', () => {
      const open = closeMerge(first, openMerge(new Map(), 'MF', MF_SIDES), 'MF');

      expect(shas([...first, B, A], open)).toEqual(['C', 'MF', 'B', 'A']);
    });

    it('moves a side commit to its own place once a later page lists it', () => {
      // All branches, B3's chain read on the next page: B2 shows under M until then.
      const B1 = commit('B1', ['A']);
      const B2 = commit('B2', ['B1']);
      const B3 = commit('B3', ['B2']);
      const M = commit('M', ['A', 'B2']);
      const open = openMerge(new Map(), 'M', [side([B2, B1], 'A')]);

      expect(shas([M], open)).toEqual(['M', 'B2', 'B1']);
      expect(shas([M, B3, B2, B1, A], open)).toEqual(['M', 'B3', 'B2', 'B1', 'A']);
    });
  });

  it('reuses each loaded commit as its own graph row when it is not a merge', () => {
    const { lanes: rows } = visibleHistory(PAGES, new Map());

    expect(rows[0]).toBe(C);
    expect(rows[2]).toBe(B);
  });
});
