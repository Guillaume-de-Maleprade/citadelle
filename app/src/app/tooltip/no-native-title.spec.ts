/**
 * Every tooltip is the window's styled one (`appTooltip`), never the native
 * `title` (#135): this fails on any `title` attribute or `[title]` /
 * `[attr.title]` binding in a component template, so new ones can't come back.
 */

/** The bits of Node's `fs` this reads; the specs are typed without Node's types. */
interface Fs {
  readdirSync(path: string, options: { recursive: true }): string[];
  readFileSync(path: string, encoding: 'utf8'): string;
}

/** The inline `template:` of a component file, or a whole `.html` template. */
function templates(path: string, source: string): string[] {
  if (path.endsWith('.html')) return [source];
  return [...source.matchAll(/\btemplate:\s*`([\s\S]*?)`,?\r?\n/g)].map((match) => match[1]);
}

/** A `title` attribute or binding on an element, by its line. */
const NATIVE_TITLE = /\s(?:title|\[title\]|\[attr\.title\])\s*=/;

describe('tooltips', () => {
  it('uses appTooltip in every template, never a native title', async () => {
    const fsName = 'node:fs';
    const fs: Fs = await import(/* @vite-ignore */ fsName);
    const root = (globalThis as unknown as { process: { cwd(): string } }).process.cwd();
    const app = `${root}/src/app`;
    const files = fs
      .readdirSync(app, { recursive: true })
      .map((file) => file.replace(/\\/g, '/'))
      .filter((file) => /\.(ts|html)$/.test(file) && !file.endsWith('.spec.ts'));
    expect(files.length).toBeGreaterThan(50);

    const found = files.flatMap((file) =>
      templates(file, fs.readFileSync(`${app}/${file}`, 'utf8')).flatMap((template) =>
        // One element at a time: from each `<` to its closing `>`, quoted values skipped.
        [...template.matchAll(/<[a-z](?:[^<>"']|"[^"]*"|'[^']*')*>/gi)]
          .filter((tag) => NATIVE_TITLE.test(tag[0]))
          .map((tag) => `${file}: ${tag[0].replace(/\s+/g, ' ').slice(0, 80)}`),
      ),
    );

    expect(found).toEqual([]);
  });
});
