import { BinarySizes } from '../commands/commands';

const KB = 1024;
const MB = 1024 * KB;

/** A size for people: "820 B", "12 KB", "3.4 MB". */
export function formatSize(bytes: number): string {
  if (bytes < KB) return `${bytes} B`;
  if (bytes < MB) return `${Math.round(bytes / KB)} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}

/**
 * A binary file's header text (spec §15): "Binary, 12 KB → 14 KB";
 * "Binary, 14 KB, added" or "Binary, 12 KB, deleted" when one side is missing.
 */
export function binaryLabel({ oldSize, newSize }: BinarySizes): string {
  if (oldSize !== null && newSize !== null)
    return `Binary, ${formatSize(oldSize)} → ${formatSize(newSize)}`;
  if (newSize !== null) return `Binary, ${formatSize(newSize)}, added`;
  if (oldSize !== null) return `Binary, ${formatSize(oldSize)}, deleted`;
  return 'Binary';
}
