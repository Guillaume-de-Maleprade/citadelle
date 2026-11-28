import {
  TabRow,
  addToGroup,
  addToNewGroup,
  closeTab,
  moveGroup,
  moveTab,
  normalize,
  removeFromGroup,
  setCollapsed,
  stepTab,
  tabAt,
  ungroup,
} from './tab-row';

const ids = (row: TabRow) => row.tabs.map((tab) => `${tab.id}${tab.group ? `:${tab.group}` : ''}`);

/** a, [b, c] in group 1, d; shown a. */
function row(collapsed = false): TabRow {
  return {
    tabs: [
      { id: 1, path: 'C:/a', group: null },
      { id: 2, path: 'C:/b', group: 1 },
      { id: 3, path: 'C:/c', group: 1 },
      { id: 4, path: 'C:/d', group: null },
    ],
    groups: [{ id: 1, name: 'Work', color: 'blue', collapsed }],
    shown: 1,
  };
}

describe('stepTab', () => {
  it('goes to the next and previous tab in row order, wrapping', () => {
    expect(stepTab(row(), 1)).toBe(2);
    expect(stepTab(row(), -1)).toBe(4);
  });

  it('skips the tabs of collapsed groups', () => {
    expect(stepTab(row(true), 1)).toBe(4);
  });
});

describe('tabAt', () => {
  it('counts the visible tabs from 1, and 9 is the last one', () => {
    expect(tabAt(row(), 2)).toBe(2);
    expect(tabAt(row(true), 2)).toBe(4);
    expect(tabAt(row(), 9)).toBe(4);
  });

  it('is null past the last tab', () => {
    expect(tabAt(row(), 6)).toBeNull();
  });
});

describe('closeTab', () => {
  it('shows the next visible tab when the shown one closes, else the previous', () => {
    expect(closeTab(row(), 1, 9).shown).toBe(2);
    expect(closeTab({ ...row(true), shown: 4 }, 4, 9).shown).toBe(1);
  });

  it('keeps the shown tab when another one closes', () => {
    const closed = closeTab(row(), 4, 9);
    expect(closed.shown).toBe(1);
    expect(closed.tabs.map((tab) => tab.id)).toEqual([1, 2, 3]);
  });

  it('drops a group left with no tabs', () => {
    const closed = closeTab(closeTab(row(), 2, 9), 3, 9);
    expect(closed.groups).toEqual([]);
  });

  it('leaves one empty tab after the last one closes', () => {
    const one: TabRow = { tabs: [{ id: 1, path: 'C:/a', group: null }], groups: [], shown: 1 };
    expect(closeTab(one, 1, 9)).toEqual({
      tabs: [{ id: 9, path: null, group: null }],
      groups: [],
      shown: 9,
    });
  });

  it('opens an empty tab when every tab left is in a collapsed group', () => {
    const closed = closeTab(closeTab(row(true), 4, 8), 1, 9);
    expect(closed.tabs.map((tab) => tab.id)).toEqual([2, 3, 9]);
    expect(closed.shown).toBe(9);
  });
});

describe('setCollapsed', () => {
  it('moves focus out of the group it collapses, to the nearest tab after it first', () => {
    expect(setCollapsed({ ...row(), shown: 2 }, 1, true, 9).shown).toBe(4);
    const noAfter: TabRow = { ...row(), tabs: row().tabs.slice(0, 3), shown: 3 };
    expect(setCollapsed(noAfter, 1, true, 9).shown).toBe(1);
  });

  it('opens an empty tab after the group when no tab sits outside it', () => {
    const only: TabRow = { ...row(), tabs: row().tabs.slice(1, 3), shown: 2 };
    const collapsed = setCollapsed(only, 1, true, 9);
    expect(ids(collapsed)).toEqual(['2:1', '3:1', '9']);
    expect(collapsed.shown).toBe(9);
  });

  it('expands it again, the shown tab kept', () => {
    const expanded = setCollapsed(row(true), 1, false, 9);
    expect(expanded.groups[0].collapsed).toBe(false);
    expect(expanded.shown).toBe(1);
  });
});

describe('groups', () => {
  it('makes a new group for a tab with the next unused color', () => {
    const grouped = addToNewGroup(row(), 4);
    expect(ids(grouped)).toEqual(['1', '2:1', '3:1', '4:2']);
    expect(grouped.groups[1]).toEqual({ id: 2, name: '', color: 'purple', collapsed: false });
  });

  it('gives each new group an id no other group has', () => {
    const twice = addToNewGroup(addToNewGroup(row(), 1), 4);
    expect(twice.groups.map((group) => group.id)).toEqual([1, 2, 3]);
  });

  it('moves a tab out of its old group, past its end, so groups stay together', () => {
    expect(ids(addToNewGroup(row(), 2))).toEqual(['1', '3:1', '2:2', '4']);
    expect(ids(removeFromGroup(row(), 2))).toEqual(['1', '3:1', '2', '4']);
  });

  it('adds a tab at the end of a group', () => {
    expect(ids(addToGroup(row(), 1, 1))).toEqual(['2:1', '3:1', '1:1', '4']);
  });

  it('never puts an empty tab in a group', () => {
    const withEmpty: TabRow = {
      ...row(),
      tabs: [...row().tabs, { id: 5, path: null, group: null }],
    };
    expect(addToGroup(withEmpty, 5, 1)).toBe(withEmpty);
    expect(addToNewGroup(withEmpty, 5)).toBe(withEmpty);
  });

  it('ungroups, keeping the tabs where they are', () => {
    const ungrouped = ungroup(row(true), 1);
    expect(ids(ungrouped)).toEqual(['1', '2', '3', '4']);
    expect(ungrouped.groups).toEqual([]);
  });
});

describe('moveTab', () => {
  it('joins the group it is dropped inside', () => {
    expect(ids(moveTab(row(), 1, 1))).toEqual(['2:1', '1:1', '3:1', '4']);
  });

  it('leaves its group when dropped outside it', () => {
    expect(ids(moveTab(row(), 3, 3))).toEqual(['1', '2:1', '4', '3']);
    expect(ids(moveTab(row(), 4, 1))).toEqual(['1', '4', '2:1', '3:1']);
  });

  it('stays in its group at the edge of it', () => {
    expect(ids(moveTab(row(), 2, 2))).toEqual(['1', '3:1', '2:1', '4']);
  });

  it('never drops an empty tab inside a group', () => {
    const withEmpty: TabRow = {
      ...row(),
      tabs: [...row().tabs, { id: 5, path: null, group: null }],
    };
    expect(moveTab(withEmpty, 5, 2)).toBe(withEmpty);
  });
});

describe('moveGroup', () => {
  it('moves the whole group to an index of the row without it', () => {
    expect(ids(moveGroup(row(), 1, 0))).toEqual(['2:1', '3:1', '1', '4']);
    expect(ids(moveGroup(row(), 1, 2))).toEqual(['1', '4', '2:1', '3:1']);
  });

  it('never lands inside another group', () => {
    const two: TabRow = {
      tabs: [
        { id: 1, path: 'C:/a', group: 1 },
        { id: 2, path: 'C:/b', group: 1 },
        { id: 3, path: 'C:/c', group: 2 },
        { id: 4, path: 'C:/d', group: 2 },
      ],
      groups: [
        { id: 1, name: '', color: 'blue', collapsed: false },
        { id: 2, name: '', color: 'green', collapsed: false },
      ],
      shown: 1,
    };
    expect(ids(moveGroup(two, 1, 1))).toEqual(['3:2', '4:2', '1:1', '2:1']);
  });
});

describe('normalize', () => {
  it('opens one empty tab when none was saved', () => {
    expect(normalize({ tabs: [], groups: [], shown: 0 }, 9)).toEqual({
      tabs: [{ id: 9, path: null, group: null }],
      groups: [],
      shown: 9,
    });
  });

  it('keeps groups together and drops what points nowhere', () => {
    const saved: TabRow = {
      tabs: [
        { id: 1, path: 'C:/a', group: 1 },
        { id: 2, path: 'C:/b', group: null },
        { id: 3, path: 'C:/c', group: 1 },
        { id: 4, path: 'C:/d', group: 7 },
        { id: 5, path: null, group: 1 },
      ],
      groups: [
        { id: 1, name: '', color: 'blue', collapsed: false },
        { id: 2, name: '', color: 'green', collapsed: false },
      ],
      shown: 5,
    };
    const clean = normalize(saved, 9);
    expect(ids(clean)).toEqual(['1:1', '3:1', '2', '4', '5']);
    expect(clean.groups.map((group) => group.id)).toEqual([1]);
    expect(clean.shown).toBe(5);
  });

  it('expands the group of a shown tab, and shows the first tab when the shown one is gone', () => {
    expect(normalize({ ...row(true), shown: 2 }, 9).groups[0].collapsed).toBe(false);
    expect(normalize({ ...row(), shown: 42 }, 9).shown).toBe(1);
  });
});

describe('moveTab with a group', () => {
  it('joins a group at its start when dropped just after its chip', () => {
    expect(ids(moveTab(row(), 4, 1, 1))).toEqual(['1', '4:1', '2:1', '3:1']);
  });

  it('never puts an empty tab in the group it names', () => {
    const withEmpty: TabRow = {
      ...row(),
      tabs: [...row().tabs, { id: 5, path: null, group: null }],
    };
    expect(moveTab(withEmpty, 5, 1, 1)).toBe(withEmpty);
  });
});

describe('moveTab out of every group', () => {
  it('leaves its group even at the edge of it when told to', () => {
    expect(ids(moveTab(row(), 3, 3, null))).toEqual(['1', '2:1', '4', '3']);
    expect(ids(moveTab(row(), 3, 2, null))).toEqual(['1', '2:1', '3', '4']);
  });
});
