# Changelog

## v0.4.0
- Search, recommendations and lists follow your language: YouTube is asked in the language AnnnTube uses (or your system's), so local videos come up first. Titles that have a translation in that language show it.

## v0.3.0
- Channel pages (youtube.com/@name, /channel/…) and playlists (/playlist?list=…) open in AnnnTube as a list of videos, with more loading as you go.
- A video's channel name opens its videos in the app.
- Related videos under the player come from a search for the video's title.
- Finds playlists: a row of them on Home (from your topics) and in search results.

## v0.2.0
- Declares how YouTube marks Shorts (/shorts/ links, #shorts titles) and how to search for them.
- Finds Shorts on YouTube's hashtag Shorts pages (e.g. youtube.com/hashtag/lofi/shorts), falling back to a "#shorts" search when a topic has no such page. A topic is tried as a whole, then as two-word and single-word hashtags (up to 4 pages), since a few words of a title are rarely a hashtag together.
- Retries links YouTube refuses (403), alternating yt-dlp with and without a JavaScript runtime.
- Smaller 320x180 card thumbnails, less memory while scrolling.
- These used to be built into the app; they now come from this extension.

## v0.1.0
- Initial release of the YouTube extension package for AnnnTube.
