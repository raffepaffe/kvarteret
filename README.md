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
npm run map -- ...  # make a map from OpenStreetMap, see "Make a map"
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
  stroll.ts              walks any map without a story
  save.ts                decides whether a saved game may be continued
src/i18n/                everything the engine says, and the words it listens for
src/map/                 from OpenStreetMap to a map pack; no network in here
  osm.ts                 which features can be places, and which are chosen
  links.ts               who is next to whom, and in which compass direction
  build.ts               puts it together and checks the result
src/voice/               speaking and listening
  voice.ts               turn-taking between the two; knows no browser
  browser.ts             the browser's speech features as a Speaker and an Ear
src/ui/                  the page
tools/                   dev server, build and the map command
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

## Make a map

A map pack is `content/maps/<id>.json`: places with a name, and links with `from`, `to` and
`dir` (`n ne e se s sw w nw`). A link works both ways unless `oneWay` is set. Other names
people say for a place go in `aliases`. It can be written by hand, as `goteborg-haga.json`
was, or made from OpenStreetMap:

```sh
npm run map -- --id goteborg-haga-osm --name "Haga, Göteborg" --at 57.6985,11.9545
```

| Option | Meaning | Default |
|---|---|---|
| `--id` | File name and id of the map. Lower-case letters, digits, hyphens | needed |
| `--name` | What the area is called | needed |
| `--at` | Latitude and longitude of the centre | needed |
| `--radius` | Metres from the centre, 100 to 5000 | 700 |
| `--places` | How many places to aim for, 2 to 40 | 8 |
| `--dry-run` | Show the map without saving it | |
| `--force` | Replace a map that already exists | |
| `--from` | Use a saved Overpass answer instead of the network | |

To find the coordinates, right-click a spot on openstreetmap.org and choose "Show address".

Then walk it, by text or voice, before it has any story:

```
http://localhost:5173/?karta=goteborg-haga-osm
```

How the map is made:

- **Which features count.** Landmarks and public places with a name: squares, parks,
  churches, museums, markets, towers, bridges, public art and the like. The list is the
  `KINDS` table in `src/map/osm.ts`. Restaurants, shops and hotels are left out on purpose,
  so the absurd stories are never about somebody's real business.
- **Which names work.** The player goes to a place by saying its name, so a place needs a
  name the game can read and tell from a command. A park called "Norr" or a statue called
  "Titta" is skipped and listed by the command. Names in other alphabets are used only if
  the feature also has an English name. Another name for a place is dropped if it could mean
  a second place on the same map.
- **Which are chosen.** The most notable first. A feature tagged as a sight, or known to
  Wikidata or Wikipedia, ranks higher. Two places are never closer than 15% of the radius,
  and at most a quarter of the map is one kind of place while other kinds are on offer.
- **How they are linked.** Two places are neighbours when no third place lies between them.
  A place has at most one exit in each of the eight directions, because "go north" can only
  lead to one place. Every map is checked before it is saved: one name per place, and from
  anywhere a way on and a way back. Links follow straight lines, not streets, so the game may let you walk
  through a block that a real walker goes around.
- **A bigger map for a harder level** is the same command with a higher `--places`.

The command calls the public Overpass server, which is often busy; it retries a few times.
The game itself never calls OpenStreetMap. Map data is © OpenStreetMap contributors under
the ODbL; the credit is stored in the map file and shown under the input field.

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

1. A model-written adventure generator, checked by `validate` and `solve`, with harder levels.
   It takes a map made by `npm run map` and writes the story for it.
2. An interpreter for free speech, then characters you can talk to.
