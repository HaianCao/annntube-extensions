# Writing a captions extension

A captions extension (`"kind": "captions"`, AnnnTube 0.5.0 and newer) lets a
service make subtitles from the sound of what plays. The app takes the sound,
keeps the connection, puts the words into lines, shows them and keeps them; your
`main.js` says where to connect and what the messages mean.
[`extensions/gemini-captions`](../extensions/gemini-captions) is a complete one.

The manifest needs `hosts` and the `network` permission, and has no `domains`:
those are for links to videos. Ask for a key with a `secret` field in
[`settings`](sources.md#settings).

```js
function captions({ lang }) {
  // lang: the language of the app, e.g. "vi". No request can be made to the
  // service from here; the app connects.
  return {
    url: "wss://api.example.com/live",  // one of your hosts, always wss
    start: ["…"],                       // text messages sent first (optional)
    audio: '{"sound":"{audio}"}',       // one per 0.1 s of sound; {audio} is
                                        // 16 kHz mono 16-bit PCM as base64
    end: "…",                           // sent after the last sound (optional)
    lang: "vi",                         // the language the text will be in
    // What the service is like, all optional:
    voiceRate: 24000,                   // samples per second of its voice
    speed: 2,                           // takes sound this many times faster than speech (1–4, else 1)
    lag: { text: 2.3, source: 1.6, voice: 2.4 }, // seconds of sound after which its words,
                                        // the words as spoken and its voice come (0–10, else 2)
    joining: ["and", "but"],            // words a long line is best cut before, up to 200
  };
}

function captionsRead(message) {
  // Called for each message of the service. All fields are optional:
  // ready    the service takes sound now; nothing is sent before
  // text     the next words, translated
  // source   the next words, as spoken
  // voice    a list of pieces of the spoken translation: 16-bit mono PCM as base64
  // closing  it is about to end the connection; the app opens a new one
  // error    why it cannot go on
  return { ready: true };
}
```

- Text comes in pieces with their own spaces; the app joins them into lines.
- Measure `lag` with a real video. It need not be exact: the app moves a sentence to
  where somebody starts to speak in the sound.
- Sound is sent at `speed`, up to a minute ahead of the player.
- With `voiceRate`, the user can have the translation read over the video. Sound is then sent as fast as it plays, since nobody speaks faster than that.
- A live stream is played some seconds later than it could be, so that its lines come in time. Where that cannot be done, it is sent as it is heard and its lines come late.
- Without a key, throw `new Error(JSON.stringify({ err: "captions.noKey", p: { name: "…" } }))`:
  the app tells the user where to add it.
- Your secrets are taken out of whatever the service says before it is shown.
