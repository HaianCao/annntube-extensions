# Contributing an extension

New sources, themes, languages and fixes are welcome. Describe your
extension in whatever language you like; one is enough.

1. **Make the folder** `extensions/<id>/`. The `id` is 2 to 32 characters of
   `a-z`, `0-9`, `-` and `_`. Inside go `manifest.json`, `icon.svg`, `README.md`
   and `CHANGELOG.md`, plus `main.js` for a script, `theme.json` (and `decor.json`) or `subtitles.json` for a theme or
   `locale.json` for a language. The guides:
   [sources](docs/sources.md), [captions](docs/captions.md), [themes and languages](docs/themes-and-languages.md).
2. **Try it in the app**, as [described here](docs/sources.md#writing-one-step-by-step).
3. **Run the checks**:

   ```bash
   npm run build
   npm test
   ```

4. **Open a pull request.** GitHub checks the manifest, that no other extension
   has your domains, that the icon and colours are safe, and that yt-dlp knows
   the site.

Changing a published extension? Raise its `version` and add a line to its
`CHANGELOG.md`: the app shows it to whoever has it installed.

## What gets accepted

- It asks for no more domains and permissions than it uses.
- It does not get around payment or copy protection.
- It says in its README what works and what does not.
- The icon and texts are yours to share.

## Signing (maintainers)

AnnnTube installs from this registry only when `registry.json.sig` is the
release key's signature of `registry.json`. Pull requests are not signed; after
merging one, rebuild and sign. The check on `main` fails until then.

```bash
npm run build
npm run sign              # needs the release key (~/.annntube/update-signing-key.pem)
npm test
npm run check-signature
```

Commit `registry.json` and `registry.json.sig` together: a push to `main` is
live at once.
