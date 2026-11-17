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
