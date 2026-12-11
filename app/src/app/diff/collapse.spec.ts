import { DiffCollapse } from './collapse';

describe('DiffCollapse', () => {
  it('starts a file collapsed only above 500 changed lines', () => {
    const collapse = new DiffCollapse();
    expect(collapse.in(null).isCollapsed({ path: 'a.rs', added: 300, removed: 200 })).toBe(false);
    expect(collapse.in(null).isCollapsed({ path: 'a.rs', added: 300, removed: 201 })).toBe(true);
  });

  it('keeps the choice per path, whatever the diff size', () => {
    const collapse = new DiffCollapse();
    collapse.in(null).setCollapsed('big.lock', false);
    collapse.in(null).setCollapsed('small.rs', true);

    expect(collapse.in(null).isCollapsed({ path: 'big.lock', added: 9000, removed: 0 })).toBe(
      false,
    );
    expect(collapse.in(null).isCollapsed({ path: 'small.rs', added: 1, removed: 0 })).toBe(true);
    expect(collapse.in(null).isCollapsed({ path: 'other.lock', added: 9000, removed: 0 })).toBe(
      true,
    );
  });
});

describe('DiffCollapse, per zone', () => {
  const small = { path: 'a.rs', added: 3, removed: 1, binary: null };
  const large = { path: 'b.lock', added: 900, removed: 0, binary: null };

  it('starts Staged files collapsed, whatever their size', () => {
    const collapse = new DiffCollapse();
    expect(collapse.in('staged').isCollapsed(small)).toBe(true);
    expect(collapse.in('staged').isCollapsed(large)).toBe(true);
  });

  it('keeps the 500-line rule in Unstaged', () => {
    const collapse = new DiffCollapse();
    expect(collapse.in('unstaged').isCollapsed(small)).toBe(false);
    expect(collapse.in('unstaged').isCollapsed(large)).toBe(true);
  });

  it("lets the user's choice win over the Staged default", () => {
    const collapse = new DiffCollapse();
    collapse.in('staged').setCollapsed('a.rs', false);
    expect(collapse.in('staged').isCollapsed(small)).toBe(false);
  });

  it('keeps one state per zone for a split file', () => {
    const collapse = new DiffCollapse();
    collapse.in('unstaged').setCollapsed('a.rs', true);
    collapse.in('staged').setCollapsed('a.rs', false);
    expect(collapse.in('unstaged').isCollapsed(small)).toBe(true);
    expect(collapse.in('staged').isCollapsed(small)).toBe(false);
    expect(collapse.in(null).isCollapsed(small)).toBe(false);
  });

  it('sets every file of a zone at once, leaving the other zone alone', () => {
    const collapse = new DiffCollapse();
    collapse.in('staged').setAll([small], false);
    expect(collapse.in('staged').isCollapsed(small)).toBe(false);
    collapse.in('unstaged').setAll([small], true);
    expect(collapse.in('staged').isCollapsed(small)).toBe(false);
    expect(collapse.in('unstaged').allCollapsed([small])).toBe(true);
  });
});

describe('DiffCollapse, all files at once', () => {
  const small = { path: 'a.rs', added: 3, removed: 1, binary: null };
  const large = { path: 'b.lock', added: 900, removed: 0, binary: null };
  const binary = { path: 'c.png', added: 0, removed: 0, binary: { oldSize: 1, newSize: 2 } };

  it('offers Collapse all while any file is expanded, else Expand all', () => {
    const collapse = new DiffCollapse();
    expect(collapse.in(null).allCollapsed([small, large])).toBe(false);
    collapse.in(null).setCollapsed('a.rs', true);
    expect(collapse.in(null).allCollapsed([small, large])).toBe(true);
  });

  it('leaves binary files out, since they have no diff to collapse', () => {
    const collapse = new DiffCollapse();
    expect(collapse.in(null).allCollapsed([large, binary])).toBe(true);
  });

  it('expands files over 500 changed lines too', () => {
    const collapse = new DiffCollapse();
    collapse.in(null).setAll([small, large], false);
    expect(collapse.in(null).isCollapsed(large)).toBe(false);
    collapse.in(null).toggleAll([small, large]);
    expect(collapse.in(null).isCollapsed(small)).toBe(true);
    expect(collapse.in(null).isCollapsed(large)).toBe(true);
  });

  it('is one-shot: a file listed later follows the usual default', () => {
    const collapse = new DiffCollapse();
    collapse.in(null).setAll([small], true);
    expect(collapse.in(null).isCollapsed({ path: 'new.rs', added: 2, removed: 0 })).toBe(false);
    collapse.in(null).setAll([small], false);
    expect(collapse.in(null).isCollapsed({ path: 'new.lock', added: 600, removed: 0 })).toBe(true);
  });
});
