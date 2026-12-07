import type { InsectKind, SpiderSpeciesId } from './types';

/**
 * Field-guide facts for every animal in the app, checked against the cited sources
 * (2026-12-07). Species names match the 3D models actually shipped (see CREDITS.md).
 * Where sources disagree the range is given; where none was found the fact is left out.
 */
export interface SourceLink {
  title: string;
  url: string;
}

/** How a species really uses silk; drives in-app behaviour too (see spiderAI / webSites). */
export type WebStyle =
  /** Irregular 3D tangle ("cobweb") with sticky gumfoot lines, built in sheltered corners. */
  | 'cobweb'
  /** No capture web: only a silk retreat ("pup tent") for sleeping and moulting, plus safety draglines. */
  | 'retreat'
  /** No web at all: an active ground hunter. */
  | 'none';

export interface SpeciesScience {
  commonName: string;
  scientificName: string;
  family: string;
  size: string;
  range: string;
  hunting: string;
  webStyle: WebStyle;
  /** When it hunts in the wild; shifts its in-app hunting drive by local time. */
  activeAt: 'day' | 'night';
  silk: string;
  venom: string;
  /** Omitted when no reliable figure was found. */
  lifespan?: string;
  facts: readonly string[];
  sources: readonly SourceLink[];
}

export const SPIDER_SCIENCE: Record<SpiderSpeciesId, SpeciesScience> = {
  jumping: {
    commonName: 'Sakrovchi o‘rgimchak',
    scientificName: 'Habronattus coecatus',
    family: 'Salticidae (sakrovchi o‘rgimchaklar)',
    size: 'Kichik: bir necha millimetr',
    range: 'Shimoliy Amerika, Meksika va Bermud orollari',
    hunting: 'Kunduzi ko‘rib ovlaydi: o‘ljani poylab, masofani aniq hisoblab sakraydi.',
    webStyle: 'retreat',
    activeAt: 'day',
    silk:
      'Ov to‘ri to‘qimaydi. Sakrashdan oldin ipni joyga mahkamlab, uni xavfsizlik arqoni sifatida ishlatadi. Kechasi ipakdan „chodir“ yasab, ichida uxlaydi va po‘st tashlaydi.',
    venom: 'Odam uchun xavfsiz.',
    facts: [
      'Sakkizta ko‘zi bor. Old tomondagi ikki katta ko‘zi masofani va o‘ljaning turini aniq baholaydi.',
      'Yon ko‘zlari harakatni sezadi va katta ko‘zlarga „qayoqqa qarash“ni aytib turadi.',
      'Sakrash xato ketsa, o‘rgimchak mahkamlab qo‘ygan ipi bo‘ylab joyiga qaytib chiqadi.',
      'Habronattus erkaklari urg‘ochi oldida maxsus uchinchi juft oyoqlarini ko‘rsatib, ko‘rinish va tebranish signallarini uyg‘unlashtirgan murakkab raqs ijro etadi.',
    ],
    sources: [
      { title: 'Wikipedia: Jumping spider', url: 'https://en.wikipedia.org/wiki/Jumping_spider' },
      { title: 'Missouri Conservationist: Life on a Thread', url: 'https://mdc.mo.gov/magazines/missouri-conservationist/2024-10/life-thread' },
      { title: 'BugsWithMike: Habronattus coecatus', url: 'https://bugswithmike.com/guide/arthropoda/chelicerata/arachnida/araneae/araneomorphae/salticidae/habronattus/coecatus' },
      { title: 'Science News: jumping spider senses', url: 'https://www.sciencenews.org/article/jumping-spider-vision-eyes-color-senses-hearing-mating-courtship' },
    ],
  },
  wolf: {
    commonName: 'Bo‘ri o‘rgimchak',
    scientificName: 'Rabidosa rabida',
    family: 'Lycosidae (bo‘ri o‘rgimchaklar)',
    size: 'Urg‘ochisi 16–21 mm, erkagi 11–12 mm',
    range: 'Shimoliy Amerika',
    hunting: 'To‘r to‘qimaydi: tun va shom paytida yugurib, poylab ovlaydi.',
    webStyle: 'none',
    activeAt: 'night',
    silk: 'Ipakni faqat tuxum xaltasi uchun ishlatadi. Ona xaltani o‘rgimchak to‘qish bezlariga (spinneret) yopishtirib olib yuradi.',
    venom: 'Odam uchun xavfli emas.',
    lifespan: 'Ko‘pchiligi taxminan 2 yil yashaydi',
    facts: [
      'Tuxum xaltasi 7–10 mm keladi va ichida 168–365 ta tuxum bo‘ladi.',
      'Tuxumdan chiqqan bolalar onasining orqasiga chiqib, mustaqil bo‘lguncha u bilan yuradi.',
      'Ko‘zining ortida yorug‘likni qaytaruvchi qatlam (tapetum) bor, shuning uchun fonar tutilsa ko‘zlari yaltiraydi.',
      'Oyoqlaridagi sezgir tuklar eng kichik tebranishni ham sezadi.',
    ],
    sources: [
      { title: 'BugGuide: Rabidosa rabida', url: 'https://bugguide.net/node/view/26084' },
      { title: 'Animal Diversity Web: Rabidosa rabida', url: 'https://animaldiversity.org/accounts/Rabidosa_rabida' },
      { title: 'Missouri Dept. of Conservation: Rabid Wolf Spider', url: 'https://mdc.mo.gov/discover-nature/field-guide/rabid-wolf-spider' },
      { title: 'Australian Museum: How spiders see the world', url: 'https://australian.museum/learn/animals/spiders/how-spiders-see-the-world/' },
    ],
  },
  black_widow: {
    commonName: 'Qora beva',
    scientificName: 'Latrodectus mactans',
    family: 'Theridiidae (chigal to‘rli o‘rgimchaklar)',
    size: 'Urg‘ochisining tanasi 3–10 mm (ba’zan 13 mm), oyoqlari bilan 25–38 mm; erkagi ancha kichik',
    range: 'Shimoliy Amerika janubi-sharqi',
    hunting: 'To‘rida poylab turadi: o‘lja yopishqoq ipga ilinsa, uni ipak bilan o‘rab oladi.',
    webStyle: 'cobweb',
    activeAt: 'night',
    silk: 'Qorong‘i, tinch burchaklarda mustahkam ipakdan tartibsiz, uch o‘lchamli chigal to‘r (cobweb) quradi.',
    venom: 'Zahari asabga ta’sir qiladi (alfa-latrotoksin). Tishlashi og‘riqli, lekin sog‘lom odam uchun kamdan-kam o‘limga olib keladi.',
    lifespan: 'Urg‘ochisi 3 yilgacha, erkagi bir necha oy',
    facts: [
      'Urg‘ochisi yaltiroq qora, qorin ostida qizil „qum soat“ belgisi bor; erkagida bu belgi bo‘lmaydi.',
      'To‘ri doira shaklida emas: iplar har tomonga, chigal holda tortilgan.',
      'Odamga tajovuz qilmaydi: bezovta qilinsa, avval qochishga harakat qiladi.',
    ],
    sources: [
      { title: 'Wikipedia: Latrodectus mactans', url: 'https://en.wikipedia.org/wiki/Latrodectus_mactans' },
      { title: 'Wikipedia: Latrodectus', url: 'https://en.wikipedia.org/wiki/Latrodectus' },
      { title: 'National Geographic: Black widow spiders', url: 'https://www.nationalgeographic.com/animals/invertebrates/facts/black-widow-spiders' },
    ],
  },
};

export interface InsectScience {
  commonName: string;
  scientificName: string;
  facts: readonly string[];
  sources: readonly SourceLink[];
}

export const INSECT_SCIENCE: Record<InsectKind, InsectScience> = {
  fruit_fly: {
    commonName: 'Uy pashshasi',
    scientificName: 'Musca domestica',
    facts: [
      'Har bir murakkab ko‘zi taxminan 4 000 ta qirradan iborat.',
      'Ta’mni oyoqlaridagi sezgilar bilan biladi, shuning uchun ovqat ustida yuradi.',
      'Tabiatda odatda 15–25 kun yashaydi.',
    ],
    sources: [
      { title: 'Britannica: Housefly', url: 'https://www.britannica.com/animal/housefly' },
      { title: 'BioKIDS: Musca domestica', url: 'https://www.biokids.umich.edu/critters/Musca_domestica' },
    ],
  },
  mosquito: {
    commonName: 'Chivin',
    scientificName: 'Culicidae',
    facts: [
      'Faqat urg‘ochi chivin qon so‘radi: qon unga tuxum qo‘yish uchun kerak.',
      'Odamni nafasdagi karbonat angidrid gazi va tana issiqligidan topadi.',
    ],
    sources: [{ title: 'Wikipedia: Mosquito', url: 'https://en.wikipedia.org/wiki/Mosquito' }],
  },
  moth: {
    commonName: 'Katta tovus ko‘zli kapalak',
    scientificName: 'Saturnia pyri',
    facts: [
      'Yevropadagi eng katta kapalak: qanotlari 15–20 sm gacha yetadi.',
      'Bu oilaning voyaga yetgan kapalaklarida og‘iz a’zolari rivojlanmagan, ko‘pi umuman ovqatlanmaydi.',
    ],
    sources: [
      { title: 'Wikipedia: Saturnia pyri', url: 'https://en.wikipedia.org/wiki/Saturnia_pyri' },
      { title: 'Britannica: Saturniid moth', url: 'https://www.britannica.com/animal/saturniid-moth' },
    ],
  },
  firefly: {
    commonName: 'Yaltiroq qo‘ng‘iz',
    scientificName: 'Lampyridae',
    facts: [
      'Aslida pashsha emas, qo‘ng‘iz.',
      'Nur lyutsiferin moddasi lyutsiferaza fermenti, kislorod va ATF ishtirokida oksidlanganda paydo bo‘ladi.',
      'Bu „sovuq yorug‘lik“: deyarli issiqlik chiqmaydi.',
    ],
    sources: [
      { title: 'Britannica: How do fireflies light up?', url: 'https://www.britannica.com/science/How-Do-Fireflies-Light-Up' },
      { title: 'Wikipedia: Firefly luciferase', url: 'https://en.wikipedia.org/wiki/Firefly_luciferase' },
    ],
  },
};

/** Every "did you know" line in the app, spiders first. */
export function allFacts(): Array<{ about: string; text: string }> {
  return [
    ...Object.values(SPIDER_SCIENCE).flatMap((s) => s.facts.map((text) => ({ about: s.commonName, text }))),
    ...Object.values(INSECT_SCIENCE).flatMap((s) => s.facts.map((text) => ({ about: s.commonName, text }))),
  ];
}
