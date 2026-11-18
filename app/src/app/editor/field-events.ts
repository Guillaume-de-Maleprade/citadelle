/** The text of the input, textarea or select an event came from. */
export function eventValue(event: Event): string {
  return (event.target as HTMLInputElement).value;
}

/** Whether the checkbox an event came from is ticked. */
export function eventChecked(event: Event): boolean {
  return (event.target as HTMLInputElement).checked;
}
