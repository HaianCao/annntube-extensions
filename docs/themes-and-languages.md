# Themes and languages

Neither needs any code.

## A theme

A folder under `extensions/` with a `manifest.json` (`"kind": "theme"`, and
`"color_scheme": "dark"` or `"light"`) and a `theme.json` that gives new values
to the app's colours. [`extensions/dracula`](../extensions/dracula) is a whole one:

```json
{
  "--bg": "#1e1f29",
  "--panel": "#282a36",
  "--text": "#f8f8f2",
  "--accent": "#ff79c6",
  "--accent-2": "#8be9fd"
}
```

Colours left out stay those of the app. Check that text is readable on every
panel, and that a pressed or picked button stands out.

## A language

A `language` extension's `locale.json` maps the app's string keys to text: `{ "code": "ja", "name": "日本語", "dict": { "nav.home": "ホーム", ... } }`. [`locale-reference.json`](../locale-reference.json) holds every key with its English text, the one to translate from; a key left out shows in English.

- Keep each `{placeholder}` of the English as it is (`"{n} views"` → `"{n} 回視聴"`); the app fills them in.
- [`extensions/lang-ja`](../extensions/lang-ja) is a complete pack.
- `npm run check-locales` shows each pack's coverage and lists what is not translated yet. `npm test` fails on a key the app does not have and on placeholders that differ from the English.
- When the app gains strings, its maintainers refresh the reference from the AnnnTube repo: `node scripts/export-locale-reference.mjs` (it writes `../annntube-extensions/locale-reference.json`).

When it looks right, see [CONTRIBUTING](../CONTRIBUTING.md).
