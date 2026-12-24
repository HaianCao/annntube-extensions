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

### Subtitles

A `subtitles.json` says how subtitles look (AnnnTube 0.4.0 and newer). A theme may have it next to its `theme.json`, as [`extensions/dracula`](../extensions/dracula) does, or have only that, as [`extensions/subtitles-paper`](../extensions/subtitles-paper) does. Users choose the two apart: subtitles that come with a theme show along with it unless another style was chosen, and can be used with any other theme.

```json
{ "font": "serif", "weight": 700, "color": "#ffe6a8", "outline": "#5c0f0b", "outline_width": 14 }
```

| Field | What it is |
| --- | --- |
| `color` | The letters; the only field that must be there |
| `font` | `sans`, `soft` (rounder), `serif` or `mono`: fonts of the user's system |
| `weight`, `italic`, `spacing` | 400–900; `true` or `false`; 0–20 between letters |
| `background`, `border`, `radius` | The box behind the text, the line around it, and how round it is, 0–100 |
| `outline`, `outline_width` | The line around each letter, and how thick, 0–20 |
| `shadow`, `shadow_y`, `shadow_blur` | A shadow behind the letters, 0–20 down and 0–80 soft; not moved down it is a glow |

Colours are `#rrggbb`, or `#rrggbbaa` with how solid they are. Lengths are percent of the size of the text, which follows the window. Give the letters a box or an outline: a video may be bright or dark behind them. A package with only subtitles sets `"min_app_version": "0.4.0"`.

### Pictures and movement

A theme may also have a `decor.json`, with its pictures as `art/<name>.svg`
(AnnnTube newer than 0.3.0; older ones show the colours only).
[`extensions/snowy-noel`](../extensions/snowy-noel) uses all of it:

```json
{
  "particles": [{ "art": ["snow"], "count": 60, "size": [4, 11], "speed": [14, 42], "sway": 22, "opacity": [30, 85] }],
  "pieces": [{ "art": "friends", "place": "sidebar", "size": 172, "motion": "bob", "tap": true }],
  "passers": [{ "art": "sleigh", "size": 74, "seconds": [16, 24], "every": [60, 180], "top": [10, 45] }]
}
```

| Part | What it does | Fields |
| --- | --- | --- |
| `particles` (up to 4) | Small pictures that fall, or rise with a negative `speed` | `art` (one or more), `count` 1–80, `size` 2–64 px, `speed` −200–200 px a second, `sway` 0–100 px, `spin` 0–360° a second, `opacity` 0–100, `front`: over the page instead of behind it |
| `pieces` (up to 12) | A picture at a place | `art`, `place`, `size` (height), `motion`: `none`, `sway`, `bob`, `glow` (brighter and fainter) or `turn` (on the ground: a disc of twice its size whose upper half shows and that turns slowly), `tap`: it hops when clicked, `opacity`; on the ground `x` 0–100 and `repeat`; in the sidebar `spread` up to 400: a light that lies behind the page and out over it, that many percent of the height of the sidebar's pictures, with its middle `y` percent down them; at a corner of the window `x` and `y` 0–100: the point of the picture that lies on the corner |
| `passers` (up to 3) | A picture that crosses from left to right now and then | `art`, `size` 8–160 px, `seconds` to cross, `every`: the pause in seconds, `top` 0–90 % |

Places: `logo` (a hat on it), `topbar` (a strip under the bar, repeated), `sidebar` (stands above the library note), `ground` (along the bottom, behind the page), and `window-top-left`, `window-top-right`, `window-bottom-left` and `window-bottom-right` (at a corner of the window, one picture each, reaching out over the desktop; Windows only). The first two are up to 32 px high, the others up to 240.

`sway` bends a picture as wind does a branch, from its `root`: `[x, y]`, 0–100 of the picture, or else the middle of its foot. A picture may also move by itself, with CSS `@keyframes` in a `<style>` inside the SVG. Keep such a picture small and of few parts, for it is drawn anew many times a second, and begin with a good pose: users who ask for less movement see only that.

Pieces at the same place lie on each other in the order given, so a light can `glow` behind a lamp that stands still. Leave the buttons at the top right of the window free.

- Whole numbers only; ranges go from low to high. Up to 16 pictures, 128 KB each and 320 KB together, without scripts or anything loaded from elsewhere.
- A picture may move by itself with CSS in its own `<style>`; stop that under `@media (prefers-reduced-motion: reduce)`.
- Text of the page passes over the ground: keep it quiet in colour.

## A language

A `language` extension's `locale.json` maps the app's string keys to text: `{ "code": "ja", "name": "日本語", "dict": { "nav.home": "ホーム", ... } }`. [`locale-reference.json`](../locale-reference.json) holds every key with its English text, the one to translate from; a key left out shows in English.

- Keep each `{placeholder}` of the English as it is (`"{n} views"` → `"{n} 回視聴"`); the app fills them in.
- [`extensions/lang-ja`](../extensions/lang-ja) is a complete pack.
- `npm run check-locales` shows each pack's coverage and lists what is not translated yet. `npm test` fails on a key the app does not have and on placeholders that differ from the English.
- When the app gains strings, its maintainers refresh the reference from the AnnnTube repo: `node scripts/export-locale-reference.mjs` (it writes `../annntube-extensions/locale-reference.json`).

When it looks right, see [CONTRIBUTING](../CONTRIBUTING.md).
