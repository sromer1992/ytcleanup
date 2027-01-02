// English hints only. Match complete words and phrases independently in the
// title and channel. Exact channel aliases help with vague titles like "Why?".
const rules = [
  ['Technology',
    'tech|technology|technologies|gadgets?|electronics|smartphones?|tablets?|iphones?|ipads?|macbooks?|android|ios|laptops?|computers?|desktops?' +
    '|cpus?|gpus?|rtx|radeon|motherboards?|ssds?|pc build|computer chips|semiconductors|headphones?|earbuds?|airpods|usb c|wi fi|wifi' +
    '|software|coding|programming|javascript|python tutorial|linux|windows (?:10|11)|cybersecurity|encryption|ai|artificial intelligence|machine learning|chatgpt|robotics',
    'mkbhd|marques brownlee|linus tech tips|gamers nexus|gamersnexus|hardware unboxed|techlinked|shortcircuit|the verge|snazzy labs|canoopsy|dave2d|mrwhosetheboss'],
  ['Gaming',
    'gaming|gamers?|gameplay|(?:best|upcoming|new|recent|indie|retro) games|walkthrough|speedruns?|video games?|game (?:review|trailer|awards|dev|development)|pc games?|esports|playstation|ps[1-5]|xbox|nintendo|steam deck' +
    '|unreal engine|minecraft|fortnite|roblox|elden ring|gta|grand theft auto|arc raiders|call of duty|pokemon|tomb raider',
    'ign|gameranx|gamespot|digital foundry|steam|jackfrags|the game awards'],
  ['Photography & Videography',
    'photos?|photographs?|photography|photographing|photographers?|videography|videographers?|cinematography|cinematic|cinematically|filmmakers?|filmmaking|cameras?|lens(?:es)?' +
    '|mirrorless|dslr|astrophotography|lightroom|photoshop|davinci resolve|premiere pro|final cut pro|video editing|photo editing|colour grading|color grading|shooting (?:photos|video)',
    'petapixel|peter mckinnon|gerald undone|dpreview tv|the art of photography|the camera store tv'],
  ['Travel',
    'travel(?:s|ling|ing|lers?|ers?)?|backpacking|backpackers?|road trips?|day trips?|hiking|trekking|camping|holiday destinations?|vacations?|itinerar(?:y|ies)|tourism|tourists?' +
    '|journey (?:across|through|around)|walking tour|city guide|hotel review|flight review|expedition|visiting|places to visit|things to do in|around the world',
    'kara and nate|rick steves europe|drew binsky|lost leblanc|abroad in japan'],
  ['Cars & Motorsport',
    'cars?|automotive|supercars?|hypercars?|motorcycles?|motorsports?|formula (?:1|one)|f1|nascar|motogp|rallying|drag rac(?:e|ing)|test drive|electric vehicles?|dash ?cams?' +
    '|porsche|tesla model|lamborghini|bmw|ferrari|mazda|toyota|hyundai|audi',
    'carwow|top gear|mighty car mods|donut media|doug demuro|throttle house|chrisfix'],
  ['Movies & TV',
    'movies?|cinema|imax|box office|hollywood|oscars|streaming services?|netflix|hbo|disney plus|anime|tv (?:series|shows?)|series finale|season (?:finale|[0-9]+)' +
    '|film (?:review|analysis|festival|trailer|theory)|movie trailers?|official teaser trailer|ending explained|screenwriting',
    'warner bros pictures|paramount pictures|sony pictures entertainment|universal pictures|rottentomatoes trailers|rotten tomatoes trailers|marvel entertainment|pixar'],
  ['News & Politics',
    'news|politics|political|elections?|parliament|senate|congress|president|prime minister|government|democracy|geopolitics|foreign policy|diplomacy|deportation|tariffs?',
    'reuters|associated press|al jazeera english|the guardian|cnn|msnbc|the new york times'],
  ['Science & Education',
    'science|scientific|education|educational|physics|chemistry|biology|mathematics|maths?|geometry|calculus|algebra|astronomy|astrophysics|quantum|evolutionary|dinosaurs?' +
    '|black holes?|solar system|saturn|planets?|galaxies|space telescope|nasa|space exploration|archaeology|prehistoric|ice age|world history|ancient history|university lecture',
    'veritasium|kurzgesagt in a nutshell|smartereveryday|vsauce|3blue1brown|khan academy|ted ed|crashcourse|numberphile|minutephysics'],
  ['DIY & Home Improvement',
    'diy|do it yourself|home improvement|home repairs?|renovat(?:e|ing|ions?)|remodel(?:s|ing|ling)?|woodwork(?:ing)?|carpentry|plumbing|drywall|tiling|welding|gardening|landscaping' +
    '|power tools?|workbench|cabinet making|furniture restoration|home makeover|kitchen makeover|3d printing',
    'this old house|home renovision diy|i like to make stuff|bunnings warehouse'],
  ['Food & Cooking',
    'foods?|cooking|recipes?|baking|baked|kitchen tips|meal prep|restaurants?|chef|bbq|barbecue|espresso|coffee|seafood|pizza|sourdough|pasta|steak|ramen|burgers?|desserts?|chocolate',
    'gordon ramsay|joshua weissman|babish culinary universe|bon appetit|james hoffmann|epicurious|tasty'],
  ['Music',
    'music|musical|concerts?|guitars?|piano|drums?|drumming|synthesizers?|synthesisers?|orchestra|songs?|albums?|vinyl|official (?:audio|lyrics?)|lyric video|soundtrack',
    'npr music|tiny desk|rick beato|rolling stone'],
  ['Sport & Fitness',
    'sports?|fitness|workouts?|weightlifting|bodybuilding|strength training|yoga|pilates|marathon|football|soccer|basketball|cricket|tennis|baseball|golf|cycling|rugby|afl|nrl|nba|nfl|ufc|olympics',
    'espn|fox sports australia|beinsports|sky sports|athlean x'],
  ['Business & Finance',
    'business|financ(?:e|ial)|invest(?:ing|ments?)|stock market|stocks|dividends?|econom(?:y|ics|ic)|recession|inflation|interest rates?|mortgages?|real estate|property market' +
    '|marketing|entrepreneurs?|startups?|start ups?|personal budget|retirement|superannuation|cryptocurrency|bitcoin',
    'the wall street journal|bloomberg originals|cnbc|the economist|patrick boyle|ben felix']
].map(([name, terms, channels]) => ({
  name,
  pattern:new RegExp('(?:^| )(?:' + terms + ')(?: |$)'),
  channels:new Set(channels.split('|'))
}));

const unknown = 'Uncategorised';
export const subjectNames = Object.freeze([...rules.map(rule => rule.name), unknown]);

function normalise(text) {
  return typeof text === 'string' ? text.normalize('NFKD').toLowerCase().replace(/\p{M}+/gu,'')
    // Lens apertures such as F1.8 should not also trigger Formula 1.
    .replace(/\bf1\.(?=\d)/g,'f1').replace(/&/g,' and ').replace(/[^\p{L}\p{N}]+/gu,' ').trim() : '';
}

function matching(text) {
  return rules.filter(rule => rule.pattern.test(text)).map(rule => rule.name);
}

export function detectSubjects(title, channel) {
  const subjects = matching(normalise(title));
  // A channel's usual topic should not override a specific video title.
  if (subjects.length) return subjects;
  const byline = normalise(channel);
  const known = rules.find(rule => rule.channels.has(byline));
  if (known) return [known.name];
  const hints = matching(byline);
  return hints.length ? hints : [unknown];
}
