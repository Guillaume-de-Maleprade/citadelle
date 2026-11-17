import { signal } from '@angular/core';

/** An armed two-click confirm reverts after this long (spec §16.4). */
export const ARMED_MS = 3000;

/**
 * A two-click confirm (spec §16.4): the first click arms it, the second
 * confirms. It disarms on its own after {@link ARMED_MS}, or when the pointer
 * leaves or Esc is pressed.
 */
export class TwoClick {
  readonly armed = signal(false);
  private timer: ReturnType<typeof setTimeout> | null = null;

  /** A click: arms, or returns true when already armed. */
  click(): boolean {
    if (this.armed()) {
      this.disarm();
      return true;
    }
    this.armed.set(true);
    this.timer = setTimeout(() => this.disarm(), ARMED_MS);
    return false;
  }

  disarm(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.armed.set(false);
  }
}
