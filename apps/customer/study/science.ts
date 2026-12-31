import { rotate } from "./lessons.ts";
import type { Lesson, Question, Reply } from "./types.ts";

// Bounded, authored science lessons. Keep the reason, hint and practice answer
// together so a fluent but incorrect model continuation cannot replace them.
const pot =
  /\b(?:(?:earthen(?:ware)?|clay|mud|terracotta|terra cotta)(?: (?:clay|water))? (?:pots?|jars?|pitchers?|vessels?|bottles?)|matkas?|ghad[ae]s?|surahis?|pots? made (?:of|from) clay)\b|घड़[ाेो]|मटक[ाेो]|सुराही|मिट्टी (?:का|की|के) (?:बर्तन|पात्र|बोतल)/iu;
const cooling =
  /cool|cold|chill|porous|pores?|seep|evaporat|sweat|damp|wet outside|ठंड|ठण्ड|शीतल|छिद्र|छेद|रिस|वाष्प|पसीन|नम क्यों|भाप/iu;
const air =
  /humid|breeze|dry air|windy|ventilat|\bfan\b|monsoon|उमस|आर्द्र|नमी|सूखी हवा|हवादार|पंख[ाे]|बरसात/iu;
const sealed =
  /glaz|seal(?:ed)?|paint|plastic|glass|steel|metal|block|प्लास्टिक|स्टील|काँच|कांच|धातु|लेप|बंद कर|बन्द कर|रंग दे/iu;
const mars = /\bmars\b|martian|red planet|मंगल(?!वार)|लाल ग्रह/iu;
const colour = /\bred\b|colou?r|rust|iron oxide|लाल|रंग|जंग|ऑक्साइड/iu;
const again =
  /^(?:(?:can you )?(?:explain (?:it )?(?:more )?simply|simplify|go deeper|tell me more|give (?:me )?(?:another|an) example|quiz me|why)|आसान भाषा में(?: समझाओ)?|विस्तार से समझाओ|और बताओ|एक और उदाहरण|अभ्यास|क्यों)[?!.। ]*$/iu;

function normalize(s: string) {
  return s
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/[\s-]+/g, " ")
    .trim();
}

function subject(text: string) {
  if (
    pot.test(text) &&
    (cooling.test(text) ||
      air.test(text) ||
      /how .*work|काम कैसे|कैसे काम/iu.test(text))
  )
    return "pot";
  if (mars.test(text) && colour.test(text)) return "mars";
}

function continuation(topic: ReturnType<typeof subject>, text: string) {
  if (!topic || pot.test(text) || mars.test(text)) return;
  if (again.test(text)) return topic;
  const refersBack =
    /\b(it|this|that|its|there|instead|what if|what about|how about|the wall)\b|इस|उस|ऐसा|अगर|तो क्या|फिर|क्यों|की जगह/iu.test(
      text,
    );
  if (topic === "pot") {
    const mechanism =
      /\bpores?\b|seep|evapora|latent heat|heat (?:come|taken|absorbed)|where.*heat|छिद्र|छेद|रिस|वाष्प|गुप्त ऊष्मा|ऊष्मा कहाँ|गर्मी कहाँ|भाप/iu.test(
        text,
      );
    if (
      /plant|leaves|skin|ocean|cloud|rain form|water cycle|photosynth|पौध|पत्त|त्वचा|समुद्र|बादल|जल चक्र/iu.test(
        text,
      )
    )
      return;
    if (
      mechanism ||
      ((air.test(text) || sealed.test(text)) &&
        (refersBack || cooling.test(text) || /affect|असर|प्रभाव/iu.test(text)))
    )
      return topic;
  }
  if (
    topic === "mars" &&
    colour.test(text) &&
    /\b(its|it|there|that planet)\b|उसक|उस ग्रह|वहाँ|वह /iu.test(text)
  )
    return topic;
}

export function science(q: Question): Reply | undefined {
  const text = normalize(q.question);
  const direct = subject(text);
  const topic =
    direct ?? continuation(subject(normalize(q.previous ?? "")), text);
  if (!topic) return;
  const simple = /simply|simplify|आसान भाषा/iu.test(text);
  const young = simple || (q.grade <= 3 && !/go deeper|विस्तार/iu.test(text));
  const hi = q.lang === "hi";
  const about = direct ? undefined : q.previous;
  const lesson =
    topic === "mars"
      ? redPlanet(hi, young)
      : clayPot(hi, young, text, q.grade, !!about);
  return {
    source: "reference",
    reference: topic === "mars" ? "mars" : air.test(text) ? "air" : "pot",
    lesson: rotate({ ...lesson, skill: topic }, q.grade),
    about,
  };
}

function clayPot(
  hi: boolean,
  young: boolean,
  text: string,
  grade: number,
  followUp: boolean,
): Lesson {
  const heatQuestion =
    followUp &&
    /pores?|heat|energy|evapora|छिद्र|छेद|ऊष्मा|गर्मी|वाष्प|भाप/iu.test(text);
  const core = young
    ? hi
      ? "घड़े की दीवार में बहुत छोटे छेद होते हैं। थोड़ा पानी उनसे बाहर आता है। यह पानी भाप बनकर हवा में जाता है। इसके लिए वह घड़े और अंदर के पानी से गर्मी लेता है। इसलिए पानी ठंडा हो जाता है।"
      : "A clay pot has tiny holes in its wall. A little water comes through. As it turns into water vapour outside, it takes heat from the pot and the water inside. That cools the water."
    : heatQuestion
      ? hi
        ? "घड़े की दीवार के छिद्र पानी को बाहरी सतह तक पहुँचने देते हैं। वहाँ वाष्पीकरण के लिए ऊर्जा चाहिए। बाहर रिसा पानी यह ऊर्जा घड़े और अंदर के पानी से ऊष्मा के रूप में लेता है। ऊष्मा खोने से अंदर का पानी ठंडा होता है।"
        : "The pores in the clay wall let water reach the outside surface. Evaporation there needs energy. The escaping water takes heat from the pot and the water inside, so the water left in the pot cools."
      : hi
        ? "मिट्टी के घड़े की दीवार में बारीक छिद्र होते हैं। उनसे थोड़ा पानी रिसकर बाहरी सतह पर पहुँचता है। वहाँ वाष्पीकरण के लिए यह पानी घड़े और अंदर के पानी से ऊष्मा लेता है। इससे अंदर का पानी ठंडा होता है।"
        : "A little water seeps through tiny pores in the clay wall to the outside of the pot. As this water evaporates, it absorbs heat from the pot and the water inside. The remaining water cools.";
  const weather = hi
    ? "उमस में वाष्पीकरण धीमा होता है, इसलिए पानी कम ठंडा होता है। सूखी, चलती हवा में वाष्पीकरण तेज़ होता है।"
    : "Humid air slows evaporation, so the water cools less. Dry, moving air speeds up evaporation.";
  const barrier = hi
    ? "अगर दीवार के छिद्र बंद हों, तो पानी बाहर नहीं रिस सकता। इसलिए दीवार से होने वाली यह ठंडक घट जाती है।"
    : "If the wall is sealed, water cannot seep through it. This reduces cooling by evaporation from the wall.";
  const detail = air.test(text)
    ? weather
    : sealed.test(text)
      ? barrier
      : !young && (grade >= 10 || /latent|go deeper|गुप्त|विस्तार/iu.test(text))
        ? hi
          ? "बिना तापमान बढ़ाए द्रव को वाष्प में बदलने के लिए ज़रूरी ऊर्जा को वाष्पीकरण की गुप्त ऊष्मा कहते हैं।"
          : "The energy needed for a liquid to become vapour without a rise in temperature is called the latent heat of vaporisation."
        : "";
  return {
    explanation: [core, detail].filter(Boolean).join(" "),
    hint: hi
      ? "घड़े की बाहरी सतह हल्की नम रहती है। सोचो, हाथ पर पानी सूखते समय कैसा लगता है?"
      : "The outside of the pot feels damp. How does your hand feel when a drop of water dries on it?",
    example: hi
      ? "काँच के गिलास की दीवार से पानी बाहर नहीं रिसता। इसलिए उसकी दीवार इस तरह पानी को ठंडा नहीं करती।"
      : "Water cannot seep through the wall of a glass tumbler, so the wall cannot cool the water this way.",
    check: hi
      ? "घड़े की बाहरी सतह से पानी भाप बनता है। उसे ऊष्मा कहाँ से मिलती है?"
      : "Water evaporates outside the pot. What supplies heat for this change?",
    choices: hi
      ? ["घड़े और अंदर के पानी से", "पानी में बने छेदों से", "केवल धूप से"]
      : [
          "The pot and the water inside",
          "Holes in the water",
          "Only direct sunlight",
        ],
    correct: 0,
    reason: hi
      ? "छिद्र घड़े की दीवार में होते हैं। बाहर रिसा पानी वाष्पित होते समय ऊष्मा लेता है।"
      : "The pores are in the clay wall. Water that seeps out takes in heat as it evaporates.",
  };
}

function redPlanet(hi: boolean, young: boolean): Lesson {
  return {
    explanation: hi
      ? "मंगल को लाल ग्रह कहते हैं। उसकी धूल में लोहे वाले खनिजों पर जंग लगने से धूल लाल दिखती है।" +
        (young ? "" : " इस लाल रंग का कारण आयरन ऑक्साइड है।")
      : "Mars is called the Red Planet. Iron minerals in its dust rust, giving the dust a reddish colour." +
        (young ? "" : " The reddish material is iron oxide."),
    hint: hi
      ? "सोचो, लोहे पर जंग लगने से उसका रंग कैसा हो जाता है?"
      : "Think about the colour of an iron nail when it rusts.",
    example: hi
      ? "जंग लगी कील और मंगल की धूल दोनों में लोहे के ऑक्साइड होते हैं।"
      : "A rusty nail and Martian dust both contain iron oxides.",
    check: hi
      ? "मंगल की धूल का लाल रंग किससे आता है?"
      : "What gives Martian dust its reddish colour?",
    choices: hi
      ? ["बर्फ", "लोहे की जंग", "लाल धूप"]
      : ["Ice", "Rust", "Red sunlight"],
    correct: 1,
    reason: hi
      ? "लोहे वाले खनिजों के ऑक्सीकरण से लाल रंग मिलता है।"
      : "Iron minerals react with oxygen to form reddish oxides.",
  };
}
