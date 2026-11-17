import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ThemeStore } from './theme';

describe('ThemeStore', () => {
  let root: HTMLElement;

  beforeEach(() => {
    root = TestBed.inject(DOCUMENT).documentElement;
    delete root.dataset['theme'];
  });

  it('starts on the app default, dark, and puts it on the document', () => {
    const theme = TestBed.inject(ThemeStore);
    TestBed.tick();

    expect(theme.theme()).toBe('dark');
    expect(root.dataset['theme']).toBe('dark');
  });

  it('switches the document to light and back', () => {
    const theme = TestBed.inject(ThemeStore);

    theme.set('light');
    TestBed.tick();
    expect(root.dataset['theme']).toBe('light');

    theme.toggle();
    TestBed.tick();
    expect(theme.theme()).toBe('dark');
    expect(root.dataset['theme']).toBe('dark');
  });
});
