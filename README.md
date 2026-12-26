<div align="center">

<img src="https://raw.githubusercontent.com/HaianCao/AnnnTube/main/src-tauri/icons/128x128%402x.png" width="80" alt="">

# AnnnTube Extensions

### New places to watch, new colours, new languages

What you can add to [AnnnTube](https://github.com/HaianCao/AnnnTube), your own place to watch.

[![Checks](https://img.shields.io/github/actions/workflow/status/HaianCao/annntube-extensions/validate.yml?branch=main&style=flat-square&label=checks)](https://github.com/HaianCao/annntube-extensions/actions/workflows/validate.yml)
[![License](https://img.shields.io/badge/license-GPL--3.0-22c55e?style=flat-square)](LICENSE)

**[Get AnnnTube](https://haiancao.github.io/AnnnTube/)** ·
**[Write your own](#write-your-own)** ·
**[Ask for one](https://github.com/HaianCao/annntube-extensions/issues)**

<img src="https://raw.githubusercontent.com/HaianCao/AnnnTube/main/site/img/theme-extra-en.webp" width="760" alt="AnnnTube wearing the Dracula Studio theme from this registry">

</div>

## Use them

Open **Extensions** in AnnnTube, pick one and press **Install**. There is nothing to download by hand, and updates come by
themselves unless one asks for a new permission.

### Sources

| | Search | Sign in | Good for |
|---|:---:|:---:|---|
| **YouTube** | ✓ | optional | Videos and Shorts, up to 1080p |
| **Bilibili** | ✓ | optional | Videos and anime |
| **SoundCloud** | ✓ | | Music, with cover art |
| **Niconico** | ✓ | optional | Videos from Japan |
| **Internet Archive** | ✓ | | Films and documentaries in the public domain |
| **TikTok** | by link | optional | Vertical clips |
| **Facebook Watch** | by link | optional | Videos and Reels |
| **Twitch** | by link | optional | Past streams and clips |
| **Vimeo** | by link | optional | Films by their makers |
| **Dailymotion** | ✓ | | Videos |
| **Podcasts** | ✓ | | Shows and episodes to listen to |
| **TED** | ✓ | | Talks, with subtitles |
| **PeerTube** | ✓ | | Making, learning and open source |
| **NASA** | ✓ | | Space, rockets and the Earth |
| **Radio** | ✓ | | Live stations of every country |
| **Audius** | ✓ | | Music by independent artists |

"By link" means you paste a video's address into the search box.

### Themes, subtitles and languages

| | |
|---|---|
| **Dracula Studio** | A dark theme in purple and cyan |
| **Snowy Noel** | A Christmas theme: a warm street lamp in a snowy night |
| **Tết** | The Vietnamese New Year: Lạc birds, the bronze drum, peach blossom and a village with its New Year's poles |
| **Neon Subtitles**, **Comic Subtitles**, **Paper Subtitles** | Looks for subtitles, to go with any theme |
| **Gemini Captions** | Subtitles made while you watch, in your language, with your own Gemini key |
| **日本語** | The whole interface in Japanese |
| **한국어** | The whole interface in Korean |
| **简体中文** | The whole interface in Simplified Chinese |
| **Español** | The whole interface in Spanish |

## Safe to add

- The list is **signed**. AnnnTube refuses it when anything in it was changed on the way.
- A script runs in a **sandbox**: no files, no programs, and only the sites it names.
- You **see what it asks for** before installing, and again when an update wants more.
- It **never sees your password**, nor the cookies of the account you sign in to.

---

## Write your own

| You want | You write | Start from |
|---|---|---|
| A site [yt-dlp knows](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md) | One manifest, no code | [`extensions/vimeo`](extensions/vimeo) |
| Any other site | A script with `search` and `resolve` | [`extensions/peertube`](extensions/peertube) |
| New colours | A list of colours | [`extensions/dracula`](extensions/dracula) |
| A look for subtitles | A few colours and numbers | [`extensions/subtitles-paper`](extensions/subtitles-paper) |
| Your language | The app's texts, translated | [`extensions/lang-ja`](extensions/lang-ja) |

A whole script source can be this short:

```js
async function search(query, { limit, offset }) {
  const url = `https://videos.example/api/search?q=${encodeURIComponent(query)}&count=${limit}&start=${offset}`;
  return annn.http.getJson(url).results.map((v) => ({
    title: v.name,
    url: `https://videos.example/watch/${v.id}`,
    thumbnail: v.preview,
    duration: v.seconds,
  }));
}

async function resolve(url) {
  const v = annn.http.getJson(`https://videos.example/api/video/${url.split("/").pop()}`);
  return { title: v.name, streamUrl: v.file };
}
```

The app adds the rest: resuming, history, recommendations, the small window, subtitles, downloads.

| Read | For |
|---|---|
| [Writing a source](docs/sources.md) | Every manifest option and script function, settings, accounts, trying it out |
| [Captions](docs/captions.md) | Subtitles a service makes from the sound |
| [Themes and languages](docs/themes-and-languages.md) | Colours and translations |
| [Contributing](CONTRIBUTING.md) | From a folder to a pull request, and how the list is signed |

```bash
npm run build     # rebuilds registry.json
npm test          # checks every extension and example
```

## License

[GPL-3.0](LICENSE). The sites named here belong to their owners, who have no part in this project.
