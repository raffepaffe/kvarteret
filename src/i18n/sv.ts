import type { Locale } from './locale.ts';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "a", "a och b", "a, b och c" */
function list(items: string[], last: string): string {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`;
}

export const sv: Locale = {
  lang: 'sv',
  speech: 'sv-SE',

  dirName: {
    n: 'norr', ne: 'nordost', e: 'öster', se: 'sydost',
    s: 'söder', sw: 'sydväst', w: 'väster', nw: 'nordväst',
  },

  vocab: {
    dirs: {
      n: ['norr', 'norrut', 'nord', 'n'],
      ne: ['nordost', 'nordöst', 'nordostut', 'nö'],
      e: ['öster', 'österut', 'öst', 'ö'],
      se: ['sydost', 'sydöst', 'sö'],
      s: ['söder', 'söderut', 'syd', 's'],
      sw: ['sydväst', 'sv'],
      w: ['väster', 'västerut', 'väst', 'v'],
      nw: ['nordväst', 'nv'],
    },
    goVerbs: ['gå', 'spring', 'åk', 'promenera', 'vandra', 'cykla', 'ta mig'],
    goPreps: ['till', 'mot', 'åt', 'bort till', 'upp till', 'ner till'],
    leadIns: ['jag vill', 'jag ska', 'jag', 'snälla', 'kan du', 'försök', 'okej', 'ok', 'och', 'sedan', 'sen'],
    verbs: {
      look: ['titta', 'se dig omkring', 'se', 'kolla', 'var är jag', 'beskriv'],
      inventory: ['saker', 'invent', 'ryggsäck', 'vad har jag', 'vad bär jag på', 'i'],
      score: ['poäng'],
      help: ['hjälp', 'info', 'kommandon'],
      restart: ['börja om', 'starta om'],
      take: ['ta', 'plocka upp', 'plocka', 'hämta', 'grabba'],
      drop: ['släpp', 'lägg ner', 'lägg ifrån dig', 'lämna'],
      examine: ['undersök', 'titta på', 'kolla på', 'se på', 'granska', 'läs'],
      talk: ['prata med', 'tala med', 'snacka med', 'hälsa på', 'fråga', 'prata'],
      use: ['använd', 'ge', 'mata', 'ät', 'drick', 'kasta', 'stoppa', 'lägg'],
    },
    controls: {
      repeat: ['upprepa', 'igen', 'en gång till', 'säg igen', 'säg det igen', 'vad sa du', 'ursäkta', 'va'],
      voice: ['röstläge', 'röst', 'röst på', 'slå på rösten', 'läs upp'],
      text: ['textläge', 'text', 'röst av', 'slå av rösten', 'tyst', 'var tyst'],
    },
  },

  m: {
    unknown: 'Det förstår jag inte. Säg hjälp om du kör fast.',
    empty: 'Säg något, till exempel titta.',
    noExit: 'Du kan inte gå åt det hållet.',
    tooFar: 'Dit kommer du inte direkt härifrån.',
    where: 'Vart vill du gå?',
    noNoun: {
      take: 'Vad vill du ta?',
      drop: 'Vad vill du släppa?',
      examine: 'Vad vill du undersöka?',
      talk: 'Vem vill du prata med?',
      use: 'Vad vill du använda?',
    },
    notHere: 'Det ser du inte här.',
    taken: (the) => `Du tar ${the}.`,
    alreadyHave: (the) => `Du bär redan på ${the}.`,
    cantTake: (the) => `Du kan inte ta ${the}.`,
    dropped: (the) => `Du släpper ${the}.`,
    notCarrying: (the) => `Du bär inte på ${the}.`,
    mustTake: (the) => `Du måste ta ${the} först.`,
    nothingSpecial: (the) => `Du ser inget särskilt med ${the}.`,
    noAnswer: (the) => `${cap(the)} svarar inte.`,
    nothingHappens: 'Det händer ingenting.',
    inventory: (items) =>
      items.length ? `Du bär på ${list(items, 'och')}.` : 'Du bär inte på någonting.',
    thingHere: (a) => `Här finns ${a}.`,
    exits: (exits) =>
      exits.length
        ? `Du kan gå ${list(exits.map((e) => `${e.dir} till ${e.name}`), 'eller')}.`
        : 'Härifrån leder inga vägar.',
    score: (score, max) => `Du har ${score} av ${max} poäng.`,
    help:
      'Gå med väderstreck, till exempel norr, eller säg gå till och ett platsnamn. ' +
      'Du kan också titta, ta, släppa, undersöka, använda, ge och prata med. ' +
      'Säg saker för att höra vad du bär på, poäng för poängen och börja om för att starta om. ' +
      'Säg upprepa för att höra det senaste igen, och röstläge eller textläge för att byta läge.',
    won: (title, moves, score, max) =>
      `Du klarade ${title} på ${moves} drag och fick ${score} av ${max} poäng. Säg börja om för att spela igen.`,
    lost: 'Det gick inte den här gången. Säg börja om för att försöka igen.',
    over: 'Äventyret är slut. Säg börja om för att spela igen.',
    resumed: 'Välkommen tillbaka.',
    voiceOn: 'Röstläge.',
    voiceOff: 'Textläge.',
    voiceUnavailable: 'Den här webbläsaren kan inte läsa upp text, så vi fortsätter i textläge.',
    nothingToRepeat: 'Det finns inget att upprepa än.',
    option: {
      go: (dir, name) => `gå ${dir} till ${name}`,
      take: (the) => `ta ${the}`,
      drop: (the) => `släpp ${the}`,
      examine: (the) => `undersök ${the}`,
      talk: (the) => `prata med ${the}`,
      use: (the) => `använd ${the}`,
      useOn: (the, target) => `använd ${the} på ${target}`,
    },
  },

  ui: {
    prompt: 'Vad gör du?',
    send: 'Skicka',
    look: 'Titta',
    inventory: 'Saker',
    help: 'Hjälp',
    restart: 'Börja om',
    level: (n) => `Nivå ${n}`,
    points: (score, max) => `${score}/${max} p`,
    loadFailed: 'Äventyret kunde inte laddas. Ladda om sidan för att försöka igen.',
    voice: 'Röst',
    mic: 'Tala',
    micStop: 'Sluta lyssna',
    listening: 'Lyssnar…',
    repeat: 'Upprepa',
    micHint: 'Tryck på mikrofonen och säg vad du gör.',
    noMicHint: 'Den här webbläsaren kan inte lyssna, så skriv det du vill göra. Svaren läses upp.',
    tapToHear: 'Tryck var som helst för att höra.',
    hearing: {
      nothing: 'Jag hörde inget. Tryck på mikrofonen och försök igen.',
      denied: 'Jag får inte använda mikrofonen. Tillåt den i webbläsaren, eller skriv i stället.',
      unavailable: 'Det går inte att lyssna på den här enheten. Skriv i stället.',
      failed: 'Den här webbläsaren kunde inte tolka tal just nu. Skriv i stället, eller prova Chrome eller Safari.',
    },
  },
};
