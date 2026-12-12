# Translating WorldShift

WorldShift is written in English. A translation is one file, `src/locales/<code>.json`, that pairs each English text of the interface with its translation. You do not need to read the code to translate, only that file.

## How a language file looks

```json
{
  "Compare": "Comparar",
  "{n} of {total} countries": "{n} de {total} países",
  "{n} station": { "one": "{n} estação", "other": "{n} estações" },
  "Untranslated text": ""
}
```

- The left side is the English text exactly as the site shows it. Never change it.
- The right side is your translation. An empty `""` means "not translated yet": the site shows the English there.
- Keep every `{placeholder}` (in curly braces) in your translation, spelled the same. You may move it: word order is yours to choose. The site fills it in, for example with a number or a country name.
- An entry with `one` and `other` is a count. Write each plural form your language uses (for example `zero`, `one`, `two`, `few`, `many`, `other`); the file already lists the forms of your language. `{n}` is the number, already written the way your language writes numbers.
- An entry whose English starts with a word and a `|`, such as `"menu|Map"`, is the same English word used in two places that some languages translate differently. Translate only the part after the `|`.
- Names of countries, languages and currencies are not in the file. They come from the browser, in your language.
- Some English texts come with the data: names of indicators, their descriptions and units, categories, continents and regions. They are in the same file and are translated the same way.

## Starting or updating a language

```bash
npm ci
npm run i18n -- --sync pt-BR      # creates or updates src/locales/pt-BR.json
```

`--sync` writes every text of the site into the file, in the order the code uses them. Translations already written stay. New texts come in empty. Texts the site no longer uses move to `"_unused"` at the end, so that a translation can be reused when only the English wording changed; delete them once you are done.

The language must be one of the menu (`LANGUAGES` in `src/js/i18n.js`). Use its code exactly, such as `pt-BR`, `zh-Hans` or `nb`.

## Checking and previewing

```bash
npm run i18n          # checks every language file and says how much of each is translated
npm run dev           # then open http://localhost:5173/?lang=pt-BR
```

`npm run i18n` reports a placeholder that is missing or misspelled, a count without its plural forms, and entries the site no longer uses. A pull request with errors here cannot be merged.

Adding `?lang=<code>` to any address shows that translation however little of it is written, for the rest of the browser tab. `?lang=en` goes back to English.

## When a language is offered

A language appears in the menu, and visitors whose browser is set to it get it automatically, once 90% of its texts are translated (`READY` in `src/js/i18n.js`). Until then the menu marks it "soon" and the site stays in English. Partly translated files are welcome: they are published and grow until they pass the mark.

## Quality

- Translate the meaning, not word by word. The site speaks plainly and briefly; keep that tone.
- Use the words people in your country use for everyday things (plugs, tipping, driving side), not technical ones.
- Do not add or remove information, and do not translate names of sources, datasets or licences.
- Machine translation is welcome only after a fluent speaker has read every line. Say so in the pull request.

## For developers: writing translatable text

Write the English in the code inside one of these calls (from `src/js/i18n.js`):

```js
tr('Random station')                              // a text
tr('{n} of {total} countries', { n, total })      // with placeholders; never build sentences by joining pieces
trn(count, '{n} station', '{n} stations')          // a count; plural forms come from Intl.PluralRules
trc('menu', 'Map')                                 // the same English that needs two translations
```

- The text must be written in the call itself, as a plain string. `tr(variable)` cannot be found by the extractor; the only exception is text of the data, marked with `// i18n-data` at the end of the line (`tr(e.continent) // i18n-data`). Do not choose between two texts inside the call (`tr(n > 1 ? 'a' : 'b')`): write `n > 1 ? tr('a') : tr('b')`. Do not build a sentence from pieces (`tr('Drive on the') + side`): the word order is the translator's; use a placeholder.
- `npm run i18n` checks every `tr('… {a} …', { a })` call: the placeholders of the text and the values given must be the same.
- **Never compare, look up or build an address from a translated text.** The English text is the identity of a thing (the data compares with it, an address contains it); only what the reader sees is translated. Where a text is both, keep the English one and translate it where it is shown:
  - `tx('Operating')` marks an English text to be translated later; it is just `'Operating'`. Show it with `td(value)`.
  - `td(value)` translates a text that comes from the data and has the same English as a text of the code (`td(r.kind)` is the legend's `tr('Fold')`). It is not collected.
  - `source(tr('Map'))` gives back the English of a translated text (`'Map'`), for the address of a topic or the icon chosen by its title.
- Mark a line with `// i18n-ignore` when its strings are not interface text (keys, CSS, identifiers, text shared in English) and the extractor mistakes them for English.
- Numbers, dates and lists already follow the language through `src/js/format.js` (`number`, `compact`, `list`, month and weekday names). Country names: `regionName(code, english)`; language names: `languageName(code, english)`.
- Changing an English text makes its translations empty in every file (they move to `"_unused"` at the next `--sync`). Change English wording only when it is worth it.
- `npm run i18n -- --todo [file]` lists English still written outside `tr()`, by file and line. It is empty today; new English text written in the code shows up here until it is wrapped.
- Text of the data that is not in the processed tables (the names inside a map layer, such as the kind of a fault or the operator of a power plant) is shown in English unless the same words are also written in the code.

### How it works

- `scripts/i18n.mjs` reads the code with a small JavaScript lexer and collects the English of every `tr()`, `trn()` and `trc()`, plus the data texts listed in `DATA_TEXTS` and `DATA_NAMES` (`src/js/i18n.js`).
- The build publishes each language as `/assets/locales/<code>.<hash>.json` with only its translated entries.
- `src/js/boot.js` runs first on every page: it picks the language (the one chosen in the menu, else the browser's, else English), fetches its file from this site and only then starts the app, so `tr()` works anywhere, in module-level constants too. English starts at once with no request; a file that does not arrive within 5 seconds is given up and the site starts in English.
- Choosing another language in the menu reloads the page.
- Addresses stay in English in every language (`/countries/japan`), so links keep working whatever the reader's language.
