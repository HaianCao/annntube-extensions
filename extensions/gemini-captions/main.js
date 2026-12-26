// Subtitles made while a video plays, with Gemini Live Translate:
// https://ai.google.dev/gemini-api/docs/live-api/live-translate
//
// The app takes the sound, keeps the connection and shows the lines. This
// script says where to connect and what the messages mean.

const MODEL = "models/gemini-4-live-translate";
const SERVICE =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

// The app's codes that the model calls otherwise.
const CODES = { zh: "zh-Hans", "zh-cn": "zh-Hans", "zh-tw": "zh-Hant" };

// Words a long line is best cut before, in the language of the translation;
// what is translated is mostly English.
const JOINING = {
  vi: ["và", "nhưng", "vì", "nên", "mà", "để", "khi", "nếu", "thì", "hoặc", "rằng"],
  en: ["and", "but", "because", "so", "that", "which", "when", "if", "or"],
  es: ["y", "pero", "porque", "que", "cuando", "si", "o"],
  fr: ["et", "mais", "parce", "que", "qui", "quand", "si", "ou"],
  de: ["und", "aber", "weil", "dass", "wenn", "oder"],
  pt: ["e", "mas", "porque", "que", "quando", "se", "ou"],
  it: ["e", "ma", "perché", "che", "quando", "se", "o"],
};

function captions({ lang }) {
  const key = (annn.settings.get("api_key") || "").trim();
  // A message of the app, shown in its language.
  if (!key) throw new Error(JSON.stringify({ err: "captions.noKey", p: { name: "Gemini" } }));
  const chosen = annn.settings.get("target");
  const wanted = chosen && chosen !== "app" ? chosen : lang || "en";
  const target = CODES[wanted.toLowerCase()] || wanted;
  return {
    url: `${SERVICE}?key=${encodeURIComponent(key)}`,
    start: [
      JSON.stringify({
        setup: {
          model: MODEL,
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          generationConfig: {
            responseModalities: ["AUDIO"],
            // Speech already in that language gets subtitles too.
            translationConfig: { targetLanguageCode: target, echoTargetLanguage: true },
          },
        },
      }),
    ],
    audio: JSON.stringify({
      realtimeInput: { audio: { data: "{audio}", mimeType: "audio/pcm;rate=16000" } },
    }),
    end: JSON.stringify({ realtimeInput: { audioStreamEnd: true } }),
    lang: target,
    voiceRate: 24000,
    // Measured: it understands speech sent twice as fast, and answers after
    // this many seconds of sound whatever the speed.
    speed: 2,
    lag: { text: 2.3, source: 1.6, voice: 2.4 },
    joining: [...new Set([...(JOINING[target.split("-")[0]] || []), ...JOINING.en])],
  };
}

function captionsRead(message) {
  const m = JSON.parse(message);
  const content = m.serverContent || {};
  return {
    ready: "setupComplete" in m,
    source: content.inputTranscription?.text,
    text: content.outputTranscription?.text,
    voice: content.modelTurn?.parts?.flatMap((p) => p.inlineData?.data ?? []),
    closing: "goAway" in m,
    error: m.error?.message,
  };
}
