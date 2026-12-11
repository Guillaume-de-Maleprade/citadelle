import { DiffCollapse } from './collapse';

describe('DiffCollapse', () => {
  it('starts a file collapsed only above 500 changed lines', () => {
    const collapse = new DiffCollapse();
    expect(collapse.isCollapsed({ path: 'a.rs', added: 300, removed: 200 })).toBe(false);
    expect(collapse.isCollapsed({ path: 'a.rs', added: 300, removed: 201 })).toBe(true);
  });

  it('keeps the choice per path, whatever the diff size', () => {
    const collapse = new DiffCollapse();
    collapse.setCollapsed('big.lock', false);
    collapse.setCollapsed('small.rs', true);

    expect(collapse.isCollapsed({ path: 'big.lock', added: 9000, removed: 0 })).toBe(false);
    expect(collapse.isCollapsed({ path: 'small.rs', added: 1, removed: 0 })).toBe(true);
    expect(collapse.isCollapsed({ path: 'other.lock', added: 9000, removed: 0 })).toBe(true);
  });
});

describe('DiffCollapse, per zone', () => {
  const small = { path: 'a.rs', added: 3, removed: 1, binary: null };
  const large = { path: 'b.lock', added: 900, removed: 0, binary: null };

  it('starts Staged files collapsed, whatever their size', () => {
    const collapse = new DiffCollapse();
    expect(collapse.isCollapsed(small, 'staged')).toBe(true);
    expect(collapse.isCollapsed(large, 'staged')).toBe(true);
  });

  it('keeps the 500-line rule in Unstaged', () => {
    const collapse = new DiffCollapse();
    expect(collapse.isCollapsed(small, 'unstaged')).toBe(false);
    expect(collapse.isCollapsed(large, 'unstaged')).toBe(true);
  });

  it("lets the user's choice win over the Staged default", () => {
    const collapse = new DiffCollapse();
    collapse.setCollapsed('a.rs', false, 'staged');
    expect(collapse.isCollapsed(small, 'staged')).toBe(false);
  });

  it('keeps one state per zone for a split file', () => {
    const collapse = new DiffCollapse();
    collapse.setCollapsed('a.rs', true, 'unstaged');
    collapse.setCollapsed('a.rs', false, 'staged');
    expect(collapse.isCollapsed(small, 'unstaged')).toBe(true);
    expect(collapse.isCollapsed(small, 'staged')).toBe(false);
    expect(collapse.isCollapsed(small)).toBe(false);
  });

  it('sets every file of a zone at once, leaving the other zone alone', () => {
    const collapse = new DiffCollapse();
    collapse.setAll([small], false, 'staged');
    expect(collapse.isCollapsed(small, 'staged')).toBe(false);
    collapse.setAll([small], true, 'unstaged');
    expect(collapse.isCollapsed(small, 'staged')).toBe(false);
    expect(collapse.allCollapsed([small], 'unstaged')).toBe(true);
  });
});

describe('DiffCollapse, all files at once', () => {
  const small = { path: 'a.rs', added: 3, removed: 1, binary: null };
  const large = { path: 'b.lock', added: 900, removed: 0, binary: null };
  const binary = { path: 'c.png', added: 0, removed: 0, binary: { oldSize: 1, newSize: 2 } };

  it('offers Collapse all while any file is expanded, else Expand all', () => {
    const collapse = new DiffCollapse();
    expect(collapse.allCollapsed([small, large])).toBe(false);
    collapse.setCollapsed('a.rs', true);
    expect(collapse.allCollapsed([small, large])).toBe(true);
  });

  it('leaves binary files out, since they have no diff to collapse', () => {
    const collapse = new DiffCollapse();
    expect(collapse.allCollapsed([large, binary])).toBe(true);
  });

  it('expands files over 500 changed lines too', () => {
    const collapse = new DiffCollapse();
    collapse.setAll([small, large], false);
    expect(collapse.isCollapsed(large)).toBe(false);
    collapse.toggleAll([small, large]);
    expect(collapse.isCollapsed(small)).toBe(true);
    expect(collapse.isCollapsed(large)).toBe(true);
  });

  it('is one-shot: a file listed later follows the usual default', () => {
    const collapse = new DiffCollapse();
    collapse.setAll([small], true);
    expect(collapse.isCollapsed({ path: 'new.rs', added: 2, removed: 0 })).toBe(false);
    collapse.setAll([small], false);
    expect(collapse.isCollapsed({ path: 'new.lock', added: 600, removed: 0 })).toBe(true);
  });
});
