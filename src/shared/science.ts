import type { Lang } from './i18n';
import type { InsectKind, SpiderSpeciesId } from './types';

/**
 * Field-guide facts for every animal in the app, checked against the cited sources
 * (2026-12-07). Species names match the 3D models actually shipped (see CREDITS.md).
 * Where sources disagree the range is given; where none was found the fact is left out.
 * Every text exists in all UI languages (uz default, en, ru).
 */
export interface SourceLink {
  title: string;
  url: string;
}

/** Text in every UI language. */
export type Localized = Readonly<Record<Lang, string>>;

/** How a species really uses silk; drives in-app behaviour too (see spiderAI / webSites). */
export type WebStyle =
  /** Irregular 3D tangle ("cobweb") with sticky gumfoot lines, built in sheltered corners. */
  | 'cobweb'
  /** No capture web: only a silk retreat ("pup tent") for sleeping and moulting, plus safety draglines. */
  | 'retreat'
  /** No web at all: an active ground hunter. */
  | 'none';

export interface SpeciesScience {
  commonName: Localized;
  scientificName: string;
  family: Localized;
  size: Localized;
  range: Localized;
  hunting: Localized;
  webStyle: WebStyle;
  /** When it hunts in the wild; shifts its in-app hunting drive by local time. */
  activeAt: 'day' | 'night';
  silk: Localized;
  venom: Localized;
  /** Omitted when no reliable figure was found. */
  lifespan?: Localized;
  facts: Readonly<Record<Lang, readonly string[]>>;
  sources: readonly SourceLink[];
}

export const SPIDER_SCIENCE: Record<SpiderSpeciesId, SpeciesScience> = {
  jumping: {
    commonName: { uz: 'Sakrovchi o‘rgimchak', en: 'Jumping spider', ru: 'Паук-скакун' },
    scientificName: 'Habronattus coecatus',
    family: {
      uz: 'Salticidae (sakrovchi o‘rgimchaklar)',
      en: 'Salticidae (jumping spiders)',
      ru: 'Salticidae (пауки-скакуны)',
    },
    size: { uz: 'Kichik: bir necha millimetr', en: 'Small: a few millimetres', ru: 'Маленький: несколько миллиметров' },
    range: {
      uz: 'Shimoliy Amerika, Meksika va Bermud orollari',
      en: 'North America, Mexico and Bermuda',
      ru: 'Северная Америка, Мексика и Бермуды',
    },
    hunting: {
      uz: 'Kunduzi ko‘rib ovlaydi: o‘ljani poylab, masofani aniq hisoblab sakraydi.',
      en: 'Hunts by sight in daylight: stalks prey, judges the distance and pounces.',
      ru: 'Охотится днём с помощью зрения: подкрадывается, оценивает расстояние и прыгает.',
    },
    webStyle: 'retreat',
    activeAt: 'day',
    silk: {
      uz: 'Ov to‘ri to‘qimaydi. Sakrashdan oldin ipni joyga mahkamlab, uni xavfsizlik arqoni sifatida ishlatadi. Kechasi ipakdan „chodir“ yasab, ichida uxlaydi va po‘st tashlaydi.',
      en: 'Builds no capture web. Before a jump it fixes a dragline as a safety line. At night it sleeps and molts inside a silk “tent”.',
      ru: 'Ловчую сеть не плетёт. Перед прыжком закрепляет страховочную нить. Ночью спит и линяет в шёлковой «палатке».',
    },
    venom: { uz: 'Odam uchun xavfsiz.', en: 'Harmless to people.', ru: 'Безопасен для человека.' },
    facts: {
      uz: [
        'Sakkizta ko‘zi bor. Old tomondagi ikki katta ko‘zi masofani va o‘ljaning turini aniq baholaydi.',
        'Yon ko‘zlari harakatni sezadi va katta ko‘zlarga „qayoqqa qarash“ni aytib turadi.',
        'Sakrash xato ketsa, o‘rgimchak mahkamlab qo‘ygan ipi bo‘ylab joyiga qaytib chiqadi.',
        'Habronattus erkaklari urg‘ochi oldida maxsus uchinchi juft oyoqlarini ko‘rsatib, ko‘rinish va tebranish signallarini uyg‘unlashtirgan murakkab raqs ijro etadi.',
      ],
      en: [
        'It has eight eyes. The two large front eyes judge distance and what kind of prey is ahead.',
        'The side eyes detect movement and tell the big front eyes where to look.',
        'If a jump goes wrong, the spider climbs back up the line it fixed before leaping.',
        'Habronattus males court females with an elaborate dance, showing off their special third legs and syncing visual and vibration signals.',
      ],
      ru: [
        'У него восемь глаз. Два больших передних глаза оценивают расстояние и вид добычи.',
        'Боковые глаза замечают движение и подсказывают большим глазам, куда смотреть.',
        'Если прыжок не удался, паук забирается обратно по закреплённой нити.',
        'Самцы Habronattus ухаживают за самкой сложным танцем: показывают особую третью пару ног и согласуют зрительные и вибрационные сигналы.',
      ],
    },
    sources: [
      { title: 'Wikipedia: Jumping spider', url: 'https://en.wikipedia.org/wiki/Jumping_spider' },
      { title: 'Missouri Conservationist: Life on a Thread', url: 'https://mdc.mo.gov/magazines/missouri-conservationist/2024-10/life-thread' },
      { title: 'BugsWithMike: Habronattus coecatus', url: 'https://bugswithmike.com/guide/arthropoda/chelicerata/arachnida/araneae/araneomorphae/salticidae/habronattus/coecatus' },
      { title: 'Science News: jumping spider senses', url: 'https://www.sciencenews.org/article/jumping-spider-vision-eyes-color-senses-hearing-mating-courtship' },
    ],
  },
  wolf: {
    commonName: { uz: 'Bo‘ri o‘rgimchak', en: 'Wolf spider', ru: 'Паук-волк' },
    scientificName: 'Rabidosa rabida',
    family: {
      uz: 'Lycosidae (bo‘ri o‘rgimchaklar)',
      en: 'Lycosidae (wolf spiders)',
      ru: 'Lycosidae (пауки-волки)',
    },
    size: {
      uz: 'Urg‘ochisi 16–21 mm, erkagi 11–12 mm',
      en: 'Female 16–21 mm, male 11–12 mm',
      ru: 'Самка 16–21 мм, самец 11–12 мм',
    },
    range: { uz: 'Shimoliy Amerika', en: 'North America', ru: 'Северная Америка' },
    hunting: {
      uz: 'To‘r to‘qimaydi: tun va shom paytida yugurib, poylab ovlaydi.',
      en: 'Builds no web: hunts actively at dusk and by night, stalking and chasing prey.',
      ru: 'Паутину не плетёт: охотится в сумерках и ночью, выслеживая и догоняя добычу.',
    },
    webStyle: 'none',
    activeAt: 'night',
    silk: {
      uz: 'Ipakni faqat tuxum xaltasi uchun ishlatadi. Ona xaltani o‘rgimchak to‘qish bezlariga (spinneret) yopishtirib olib yuradi.',
      en: 'Uses silk only for the egg sac, which the mother carries attached to her spinnerets.',
      ru: 'Шёлк нужен только для кокона: самка носит его, прикрепив к паутинным бородавкам.',
    },
    venom: { uz: 'Odam uchun xavfli emas.', en: 'Not dangerous to people.', ru: 'Не опасен для человека.' },
    lifespan: {
      uz: 'Ko‘pchiligi taxminan 2 yil yashaydi',
      en: 'Most live about 2 years',
      ru: 'Большинство живёт около 2 лет',
    },
    facts: {
      uz: [
        'Tuxum xaltasi 7–10 mm keladi va ichida 168–365 ta tuxum bo‘ladi.',
        'Tuxumdan chiqqan bolalar onasining orqasiga chiqib, mustaqil bo‘lguncha u bilan yuradi.',
        'Ko‘zining ortida yorug‘likni qaytaruvchi qatlam (tapetum) bor, shuning uchun fonar tutilsa ko‘zlari yaltiraydi.',
        'Oyoqlaridagi sezgir tuklar eng kichik tebranishni ham sezadi.',
      ],
      en: [
        'Its egg sac is 7–10 mm across and holds 168–365 eggs.',
        'Hatchlings climb onto their mother’s back and ride along until they can live on their own.',
        'A reflective layer behind its eyes (tapetum) makes them shine in a torch beam.',
        'Sensitive hairs on its legs pick up even the faintest vibration.',
      ],
      ru: [
        'Кокон диаметром 7–10 мм содержит 168–365 яиц.',
        'Вылупившиеся паучата забираются матери на спину и путешествуют с ней, пока не станут самостоятельными.',
        'За сетчаткой есть отражающий слой (тапетум), поэтому глаза светятся в луче фонарика.',
        'Чувствительные волоски на ногах улавливают малейшую вибрацию.',
      ],
    },
    sources: [
      { title: 'BugGuide: Rabidosa rabida', url: 'https://bugguide.net/node/view/26084' },
      { title: 'Animal Diversity Web: Rabidosa rabida', url: 'https://animaldiversity.org/accounts/Rabidosa_rabida' },
      { title: 'Missouri Dept. of Conservation: Rabid Wolf Spider', url: 'https://mdc.mo.gov/discover-nature/field-guide/rabid-wolf-spider' },
      { title: 'Australian Museum: How spiders see the world', url: 'https://australian.museum/learn/animals/spiders/how-spiders-see-the-world/' },
    ],
  },
  black_widow: {
    commonName: { uz: 'Qora beva', en: 'Black widow', ru: 'Чёрная вдова' },
    scientificName: 'Latrodectus mactans',
    family: {
      uz: 'Theridiidae (chigal to‘rli o‘rgimchaklar)',
      en: 'Theridiidae (cobweb spiders)',
      ru: 'Theridiidae (пауки-тенетники)',
    },
    size: {
      uz: 'Urg‘ochisining tanasi 3–10 mm (ba’zan 13 mm), oyoqlari bilan 25–38 mm; erkagi ancha kichik',
      en: 'Female body 3–10 mm (up to 13 mm), 25–38 mm with legs; the male is much smaller',
      ru: 'Тело самки 3–10 мм (до 13 мм), с ногами 25–38 мм; самец намного меньше',
    },
    range: {
      uz: 'Shimoliy Amerika janubi-sharqi',
      en: 'South-eastern North America',
      ru: 'Юго-восток Северной Америки',
    },
    hunting: {
      uz: 'To‘rida poylab turadi: o‘lja yopishqoq ipga ilinsa, uni ipak bilan o‘rab oladi.',
      en: 'Waits in its web: when prey sticks to a thread, it wraps it in silk.',
      ru: 'Поджидает в сети: когда добыча прилипает к нити, паук опутывает её шёлком.',
    },
    webStyle: 'cobweb',
    activeAt: 'night',
    silk: {
      uz: 'Qorong‘i, tinch burchaklarda mustahkam ipakdan tartibsiz, uch o‘lchamli chigal to‘r (cobweb) quradi.',
      en: 'Builds an irregular, three-dimensional tangle (cobweb) of strong silk in dark, quiet corners.',
      ru: 'Строит в тёмных тихих углах беспорядочную трёхмерную сеть из прочного шёлка.',
    },
    venom: {
      uz: 'Zahari asabga ta’sir qiladi (alfa-latrotoksin). Tishlashi og‘riqli, lekin sog‘lom odam uchun kamdan-kam o‘limga olib keladi.',
      en: 'Neurotoxic venom (alpha-latrotoxin). The bite is painful but rarely fatal to healthy people.',
      ru: 'Яд нейротоксичен (альфа-латротоксин). Укус болезненный, но здоровым людям смертельно опасен редко.',
    },
    lifespan: {
      uz: 'Urg‘ochisi 3 yilgacha, erkagi bir necha oy',
      en: 'Females up to 3 years, males a few months',
      ru: 'Самки до 3 лет, самцы несколько месяцев',
    },
    facts: {
      uz: [
        'Urg‘ochisi yaltiroq qora, qorin ostida qizil „qum soat“ belgisi bor; erkagida bu belgi bo‘lmaydi.',
        'To‘ri doira shaklida emas: iplar har tomonga, chigal holda tortilgan.',
        'Odamga tajovuz qilmaydi: bezovta qilinsa, avval qochishga harakat qiladi.',
      ],
      en: [
        'The female is glossy black with a red hourglass underneath; the male has no hourglass.',
        'Its web is not round: the threads run in every direction in a tangle.',
        'It is not aggressive: when disturbed it first tries to get away.',
      ],
      ru: [
        'Самка блестяще-чёрная, снизу у неё красные «песочные часы»; у самца их нет.',
        'Её сеть не круглая: нити натянуты во все стороны, спутанно.',
        'Она не агрессивна: если её потревожить, сначала пытается убежать.',
      ],
    },
    sources: [
      { title: 'Wikipedia: Latrodectus mactans', url: 'https://en.wikipedia.org/wiki/Latrodectus_mactans' },
      { title: 'Wikipedia: Latrodectus', url: 'https://en.wikipedia.org/wiki/Latrodectus' },
      { title: 'National Geographic: Black widow spiders', url: 'https://www.nationalgeographic.com/animals/invertebrates/facts/black-widow-spiders' },
    ],
  },
};

export interface InsectScience {
  commonName: Localized;
  scientificName: string;
  facts: Readonly<Record<Lang, readonly string[]>>;
  sources: readonly SourceLink[];
}

export const INSECT_SCIENCE: Record<InsectKind, InsectScience> = {
  fruit_fly: {
    commonName: { uz: 'Uy pashshasi', en: 'House fly', ru: 'Комнатная муха' },
    scientificName: 'Musca domestica',
    facts: {
      uz: [
        'Har bir murakkab ko‘zi taxminan 4 000 ta qirradan iborat.',
        'Ta’mni oyoqlaridagi sezgilar bilan biladi, shuning uchun ovqat ustida yuradi.',
        'Tabiatda odatda 15–25 kun yashaydi.',
      ],
      en: [
        'Each compound eye has about 4,000 facets.',
        'It tastes with receptors on its feet, which is why it walks over food.',
        'In the wild it usually lives 15–25 days.',
      ],
      ru: [
        'Каждый фасеточный глаз состоит примерно из 4 000 фасеток.',
        'Вкус она чувствует рецепторами на лапках, поэтому ходит по еде.',
        'В природе обычно живёт 15–25 дней.',
      ],
    },
    sources: [
      { title: 'Britannica: Housefly', url: 'https://www.britannica.com/animal/housefly' },
      { title: 'BioKIDS: Musca domestica', url: 'https://www.biokids.umich.edu/critters/Musca_domestica' },
    ],
  },
  mosquito: {
    commonName: { uz: 'Chivin', en: 'Mosquito', ru: 'Комар' },
    scientificName: 'Culicidae',
    facts: {
      uz: [
        'Faqat urg‘ochi chivin qon so‘radi: qon unga tuxum qo‘yish uchun kerak.',
        'Odamni nafasdagi karbonat angidrid gazi va tana issiqligidan topadi.',
      ],
      en: [
        'Only female mosquitoes drink blood: they need it to produce eggs.',
        'They find people by the carbon dioxide in our breath and our body heat.',
      ],
      ru: [
        'Кровь пьют только самки: она нужна им для откладки яиц.',
        'Человека они находят по углекислому газу в дыхании и теплу тела.',
      ],
    },
    sources: [{ title: 'Wikipedia: Mosquito', url: 'https://en.wikipedia.org/wiki/Mosquito' }],
  },
  moth: {
    commonName: { uz: 'Katta tovus ko‘zli kapalak', en: 'Giant peacock moth', ru: 'Большой ночной павлиний глаз' },
    scientificName: 'Saturnia pyri',
    facts: {
      uz: [
        'Yevropadagi eng katta kapalak: qanotlari 15–20 sm gacha yetadi.',
        'Bu oilaning voyaga yetgan kapalaklarida og‘iz a’zolari rivojlanmagan, ko‘pi umuman ovqatlanmaydi.',
      ],
      en: [
        'Europe’s largest moth: its wingspan reaches 15–20 cm.',
        'Adults of this family have reduced mouthparts, and many never feed at all.',
      ],
      ru: [
        'Крупнейшая бабочка Европы: размах крыльев до 15–20 см.',
        'У взрослых бабочек этого семейства ротовой аппарат недоразвит, многие вообще не питаются.',
      ],
    },
    sources: [
      { title: 'Wikipedia: Saturnia pyri', url: 'https://en.wikipedia.org/wiki/Saturnia_pyri' },
      { title: 'Britannica: Saturniid moth', url: 'https://www.britannica.com/animal/saturniid-moth' },
    ],
  },
  firefly: {
    commonName: { uz: 'Yaltiroq qo‘ng‘iz', en: 'Firefly', ru: 'Светлячок' },
    scientificName: 'Lampyridae',
    facts: {
      uz: [
        'Aslida pashsha emas, qo‘ng‘iz.',
        'Nur lyutsiferin moddasi lyutsiferaza fermenti, kislorod va ATF ishtirokida oksidlanganda paydo bo‘ladi.',
        'Bu „sovuq yorug‘lik“: deyarli issiqlik chiqmaydi.',
      ],
      en: [
        'It is not a fly at all but a beetle.',
        'The light appears when luciferin is oxidised by the enzyme luciferase, using oxygen and ATP.',
        'It is “cold light”: almost no heat is given off.',
      ],
      ru: [
        'На самом деле это не муха, а жук.',
        'Свет возникает, когда фермент люцифераза окисляет люциферин при участии кислорода и АТФ.',
        'Это «холодный свет»: тепла почти не выделяется.',
      ],
    },
    sources: [
      { title: 'Britannica: How do fireflies light up?', url: 'https://www.britannica.com/science/How-Do-Fireflies-Light-Up' },
      { title: 'Wikipedia: Firefly luciferase', url: 'https://en.wikipedia.org/wiki/Firefly_luciferase' },
    ],
  },
};

/** Every "did you know" line in the app in `lang`, spiders first. */
export function allFacts(lang: Lang): Array<{ about: string; text: string }> {
  const entries = [...Object.values(SPIDER_SCIENCE), ...Object.values(INSECT_SCIENCE)];
  return entries.flatMap((s) => s.facts[lang].map((text) => ({ about: s.commonName[lang], text })));
}
