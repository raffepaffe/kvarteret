# Kvarteret

Text adventures played on real-world maps, by typing or by voice. Swedish first, with English
to come. "Kvarteret" is a working title.

## Run it

Needs Node 24 or later. There is nothing to install.

```sh
npm run dev         # http://localhost:5173
npm run dev:phone   # also reachable from a phone on the same Wi-Fi; prints the address
npm test            # engine, parser, voice and content tests
npm run check       # type check (needs a global `tsc`)
npm run build       # static copy in dist/, for any web host
```

There is no `node_modules`. Node runs the TypeScript directly, and `tools/strip.ts` turns it
into JavaScript for the browser. To move to a bundler later, that file is the only seam.

## Hosting

The game is published at https://raffepaffe.github.io/kvarteret/. Every push to `main` runs the
tests, builds `dist/` and deploys it with GitHub Pages (`.github/workflows/pages.yml`). A failing
test stops the deploy.

## How it is put together

```
content/                 data only, no code
  index.json             which adventures exist
  maps/*.json            a map pack: real places and the links between them
  adventures/*.json      a story laid on one map pack: things, rules, texts, level
src/engine/              the game rules; no language, no browser
  types.ts               the shapes of a map pack and an adventure
  engine.ts              state, movement, things, rules, scoring
  parser.ts              typed or spoken text to an action, from word lists
  session.ts             text in, lines out; the mode, repeat, and where text and voice meet
  interpreter.ts         the optional hook for a language model
  validate.ts            checks content, and proves an adventure can be won
  content.ts             loads and validates content
src/i18n/                everything the engine says, and the words it listens for
src/voice/               speaking and listening
  voice.ts               turn-taking between the two; knows no browser
  browser.ts             the browser's speech features as a Speaker and an Ear
src/ui/                  the page
tools/                   dev server and build
test/                    tests, including a full playthrough
```

Three rules keep it easy to extend:

- **A map knows nothing about any story.** It has places, coordinates and links with compass
  directions. Several adventures can share one map.
- **An adventure is data.** It names a map, puts things in places and lists rules of the form
  "when the player does this, and these conditions hold, then that". No code per adventure.
- **The engine has no wording of its own.** Every sentence comes from `src/i18n` or from the
  adventure, and every text in the content is an object keyed by language.

## Add an adventure

1. Copy `content/adventures/kanonens-hicka.json` and give it a new `id` and file name.
2. List the id in `content/index.json`.
3. Run `npm test`. It loads every listed adventure, checks that it fits its map, and searches
   for a way to win. An adventure that cannot be won fails the test.

The page currently starts the first adventure in the index. A menu comes when there are more.

Texts are read aloud in voice mode, so keep a place description to two sentences.

## Add a map

Write `content/maps/<id>.json`: places with a name, and links with `from`, `to` and `dir`
(`n ne e se s sw w nw`). A link works both ways unless `oneWay` is set. Put likely
speech-recognition spellings of a name in `aliases`. The current map is drawn by hand and is
a stand-in for one generated from OpenStreetMap.

## Voice

The game has two modes and the player can change between them at any time: with the switch in
the header, or by typing or saying `röstläge` or `textläge`. The choice is remembered.

- **Text mode** shows the answers.
- **Voice mode** also reads them aloud. `upprepa` says the last answer again. A new command,
  the microphone or Escape cuts the speaker off.

The microphone works in both modes: a tap listens for one command, and a second tap means "I am
done talking". The mode only decides whether the answer is read aloud.

Typed and spoken commands take the same path through `Session`, so the modes cannot drift apart.
A recogniser offers several guesses at what was said. `Session.pick` keeps its best guess,
unless that cannot be done where the player stands and a later guess is nearly the same words
and can ("nord ost" becomes "nordost"). It never picks a guess just because it happens to be a
command, and never a restart.

`src/voice/voice.ts` only knows two small interfaces, `Speaker` and `Ear`. `browser.ts`
implements them with the browser's own speech features. Another engine, such as a recogniser
that runs on the device, is a new implementation of `Ear` and nothing else changes.

What works where, as far as is known:

| | Read aloud | Listen |
|---|---|---|
| Chrome (computer, Android), Safari (Mac, iPhone, iPad) | Yes | Yes. Safari needs Siri or dictation turned on |
| Firefox | Yes | On a computer only, and Swedish is unconfirmed |
| Brave | Yes | No. The game says so and the player types instead |

Things to know:

- The microphone needs HTTPS (or localhost). The published page has it.
- A browser will not speak until the player has tapped or pressed something. A game reopened in
  voice mode therefore asks for a tap before it reads the opening lines.
- Chrome sends the audio to a speech service to recognise it. Nothing in this code stores or
  sends audio.
- Listening is tap-to-talk. Hands-free listening is not built.
- The speech adapters are tested against stand-ins for the browser objects, and the spoken
  answers were checked in a desktop browser. Listening with a real voice, and everything on a
  real phone, is still untested.

## Add English

1. Write `src/i18n/en.ts` next to `sv.ts` and list it in `src/i18n/index.ts`. It carries its
   own speech language tag (`speech: 'en-GB'`) and its own words for the voice controls.
2. Add `"en"` beside `"sv"` in the content texts and nouns. Anything missing falls back to Swedish.
3. Let the player choose: `src/ui/main.ts` has one `lang` constant today.

## Hooking in a language model

The game does not need one. `src/engine/interpreter.ts` is the single hook:

```ts
interface Interpreter {
  interpret(request: { text; lang; place; options }): Promise<{ action } | { say } | null>;
}
```

When the parser cannot place what the player said, the session hands the text and the list of
currently possible actions to the interpreter. It may pick one of those actions, answer with
a line of its own, or return null. It cannot invent an action or touch the game state, and
the session stops waiting after three seconds. Pass one to `new Session(game, interpreter)`.
`chain(a, b)` tries several in order.

Ways to back it, none of them built yet:

| Where the model runs | Good | Catch |
|---|---|---|
| In the browser, built in | No server, no cost, private | Only some browsers and devices have one |
| In the browser, downloaded | Works wherever WebGPU does | A download of hundreds of megabytes on first use |
| Behind a small server | Works everywhere, best quality | Needs hosting and an API key kept off the page |

Writing new adventures with a model is a separate job. It runs on a computer ahead of time
and produces an adventure JSON file, so the phone never needs a model for that.

## What comes next

1. A map builder that makes map packs from OpenStreetMap.
2. A model-written adventure generator, checked by `validate` and `solve`, with harder levels.
3. An interpreter for free speech, then characters you can talk to.
