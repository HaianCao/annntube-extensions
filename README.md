<div align="center">

# AnnnTube Extensions Registry

**Official community extensions catalog for [AnnnTube](https://github.com/HaianCao/AnnnTube)**  
*Declarative · Safe by Design · Auto-validated via CI*

![Extensions](https://img.shields.io/badge/Extensions-11-ff2e63?style=flat-square)
![Schema](https://img.shields.io/badge/Schema-v1-7c3aed?style=flat-square)
![License](https://img.shields.io/badge/License-GPL--3.0-22c55e?style=flat-square)

</div>

---

## Included Extensions

| Extension | Kind | Search | Account Link | Description |
|---|---|:---:|:---:|---|
| **YouTube** (`youtube`) | `source` | Yes | Optional | Search, stream up to 1080p, watch Shorts, and download videos. |
| **Bilibili** (`bilibili`) | `source` | Yes | Optional | Search, stream, and download videos and anime from Bilibili. |
| **SoundCloud** (`soundcloud`) | `source` | Yes | — | Search, stream audio tracks with cover art, and download. |
| **Niconico** (`niconico`) | `source` | Yes | Optional | Search, stream, and download videos from Niconico. |
| **TikTok** (`tiktok`) | `source` | URL | Optional | Stream vertical Shorts and download clips via TikTok links. |
| **Facebook Watch** (`facebook`) | `source` | URL | Optional | Stream and download videos and Reels from Facebook. |
| **Twitch** (`twitch`) | `source` | URL | Optional | Stream and download VODs and clips via Twitch links. |
| **Vimeo** (`vimeo`) | `source` | URL | — | Stream high-bitrate videos and download via Vimeo links. |
| **Dailymotion** (`dailymotion`) | `source` | URL | — | Stream and download videos via Dailymotion links. |
| **Dracula Studio** (`dracula`) | `theme` | — | — | High-contrast purple & cyan dark palette inspired by Dracula. |
| **Japanese (日本語)** (`lang-ja`) | `language` | — | — | Community Japanese interface translation pack. |

---

## Package Structure

Every extension lives in its own directory under `extensions/<id>/`:

```text
extensions/
  youtube/
    manifest.json   # Required metadata, kind, domains, search_prefix, login_url, contributes
    icon.svg        # Vector icon (<= 8KB, sanitized — no scripts/foreignObject)
    README.md       # Displayed in AnnnTube Marketplace Details tab
    CHANGELOG.md    # Displayed in AnnnTube Marketplace Changelog tab
  dracula/
    manifest.json   # kind: "theme"
    theme.json      # Safe CSS variable overrides (--bg, --panel, --accent, ...)
    icon.svg
    README.md
    CHANGELOG.md
  lang-ja/
    manifest.json   # kind: "language"
    locale.json     # { "code": "ja", "name": "日本語", "dict": { ... } }
    icon.svg
    README.md
    CHANGELOG.md
```

---

## Contributing an Extension

1. Create a directory `extensions/<your-id>/` matching your extension's `id` (`a-z`, `0-9`, `-`, `_`, 2–32 chars).
2. Add `manifest.json`, `icon.svg`, `README.md`, and `CHANGELOG.md` (plus `theme.json` for `theme` or `locale.json` for `language`).
3. Rebuild `registry.json` and run all checks locally:
   ```bash
   npm run build
   npm test
   ```
4. Open a Pull Request — GitHub Actions validates schema compliance, domain uniqueness, SVG/CSS safety, and `yt-dlp` extractor compatibility automatically.

## License

[GNU General Public License v3.0](LICENSE)
