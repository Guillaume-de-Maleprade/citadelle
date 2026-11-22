# CSS snippets (#67)

Based on `feat/67-css-snippets` at `538e05d` (#68–#73), spec
[user-css.md](../spec/user-css.md), public names in
[css-surface.md](../css-surface.md).

`Snippets` (Rust, `crates/citadelle-app/src/snippets.rs`) discovers the
top-level `.css` files of `%APPDATA%\Citadelle\snippets`, keeps their
activation, order and suspension in app state (`cssSnippets`), runs each
enabled file through the resource policy (`snippets/policy.rs`) and sends the
whole view on every change. `SnippetsStore` turns `applied` into `<style>`
elements kept last in `<head>`, and applies nothing while suspended or
bypassed, whatever the view holds.

## Recovery rules

- The startup bypass (`--no-snippets`) applies nothing and the launch itself
  writes nothing, not even newcomers to a manual order. Explicit Settings
  actions in that session (toggle, drag, Reset order, Suspend all) save, on
  purpose: suspending from a recovery launch is the way out.
- A second launch while the app runs forwards only its repo path; its
  `--no-snippets` is ignored.
- The policy drops any item holding `@import`, wherever it sits (CDO/CDC and
  stray tokens before it included), and any declaration or rule naming a
  resource (`url()`, `src()`, `image-set()`, ...), nested or escaped. Check
  enabled snippets reports each one as ignored.

## Smoke checklist

Real WebView2, dev build with remote debugging on 9222, a temp `APPDATA`,
screenshots under `target/` (not committed). One snippet per concern in the
snippets folder:

1. **Overrides:** a colour variable, typography/density and a layout or
   visibility rule on a `data-ui` part all show once enabled.
2. **Dark/light:** a `:root[data-theme='light']` rule applies in light only;
   switching modes never changes the saved theme.
3. **Toggling:** new files appear disabled; enabling and disabling adds and
   removes the styling without reload.
4. **Live edit:** a saved edit (also a replace-save from an editor) applies
   within a second.
5. **Rename/delete:** a renamed file is a new disabled snippet; renaming back
   restores its choice; deleting removes its styling and its row.
6. **Read error:** a file held open without sharing shows its error in
   Settings, keeps its last version, and other snippets still apply.
7. **Order:** dragging two conflicting snippets changes which wins and
   survives a restart; Reset order returns to alphabetical.
8. **Suspend/resume:** Suspend all removes every snippet's styling, survives a
   restart, and resuming restores the choices in the remembered order.
9. **Bypass launch:** `--no-snippets` shows the notice and applies nothing;
   the next ordinary launch has the saved choices intact.
10. **Check enabled snippets:** syntax problems and ignored constructs show
    with file, line and column; nothing else changes.
11. **No network:** with a snippet holding `@import`, `url()`, `image-set()`
    and `<!-- @import "https://example.com/x.css";`, `list_network_requests`
    shows no request to any of them, and Check reports each as ignored.
