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
    alreadyHere: 'Du är redan där.',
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
  stroll: {
    title: (area) => `Promenad: ${area}`,
    intro: 'Här finns ingen gåta att lösa, bara en riktig stad att gå runt i. Säg ett väderstreck eller namnet på en plats.',
    kinds: {
      sight: 'En sevärdhet. Folk kommer hit för att ha varit här.',
      street: 'En gata som folk går på för nöjes skull. Det är ovanligt för gator.',
      square: 'Ett torg. Folk korsar det åt alla håll och ser ut att veta vart de ska.',
      park: 'En park. Träden står kvar, vilket de brukar.',
      playground: 'En lekplats. Gungorna rör sig lite, fast ingen sitter i dem.',
      church: 'En kyrka. Tornet pekar uppåt, för säkerhets skull.',
      market: 'En saluhall. Det luktar som om något gott just har hänt.',
      museum: 'Ett museum. Härinne är allt gammalt med flit.',
      theatre: 'En teater. Dramat pågår mest inomhus.',
      cinema: 'En biograf. Mörkret därinne är avsiktligt.',
      library: 'Ett bibliotek. Här viskar till och med dörrarna.',
      bath: 'Ett badhus. Det är varmt och fuktigt, helt enligt plan.',
      townhall: 'Ett stadshus. Härinne bestäms saker, i lugn takt.',
      fountain: 'En fontän. Vattnet går runt, runt och verkar nöjt med det.',
      artwork: 'Ett konstverk. Det har stått stilla längre än någon annan här.',
      monument: 'Ett monument. Någon ville att du skulle minnas något.',
      tower: 'Ett torn. Härifrån ser man längre än man behöver.',
      fort: 'En fästning. Den väntar fortfarande på ett anfall.',
      castle: 'Ett slott. Det är för stort för att städa, så ingen försöker.',
      gate: 'En stadsport. Den är öppen, och har varit det ett tag.',
      wall: 'En gammal stadsmur. Den håller ingen ute längre, men den står kvar.',
      ruin: 'En ruin. Den var klar en gång och har ångrat sig.',
      ship: 'Ett gammalt skepp. Det ligger still och minns bättre vindar.',
      mill: 'En väderkvarn. Vingarna väntar på rätt sorts vind.',
      bridge: 'En bro. Den leder till andra sidan, som broar gör.',
      station: 'En station. Alla är på väg någon annanstans.',
      harbour: 'En hamn. Båtarna guppar och väntar på bättre tider.',
      stadium: 'En arena. Just nu hejar ingen, och det ekar.',
      zoo: 'En djurpark. Djuren tittar på dig lika mycket som du på dem.',
      funfair: 'Ett nöjesfält. Någon skriker av glädje, eller av något annat.',
      viewpoint: 'En utsiktsplats. Staden ligger kvar därnere.',
      hill: 'En kulle. Det var värt besväret, nästan.',
      beach: 'En strand. Sanden följer med dig härifrån, vare sig du vill eller inte.',
      water: 'Vatten. Det ligger alldeles stilla och låtsas som ingenting.',
      stairs: 'En trappa. Den går både upp och ner, beroende på vem man frågar.',
    },
    other: 'En plats som finns på riktigt. Det är det märkligaste med den.',
  },
};
