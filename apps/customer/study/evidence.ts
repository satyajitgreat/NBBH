import type { FactCheck, Language, Reference } from "./types.ts";

// Local paraphrases of specific findings. Each entry is one independently
// checkable statement. Source IDs resolve only through the fixed URL registry.
export const facts = {
  contact: {
    reference: "usgs",
    en: "Floating ice touches the liquid water directly.",
    hi: "तैरती हुई बर्फ नीचे के पानी के सीधे संपर्क में रहती है।",
  },
  submerged: {
    reference: "usgs",
    en: "Most of a floating ice cube is below the waterline.",
    hi: "तैरते हुए बर्फ के टुकड़े का ज़्यादातर हिस्सा पानी के अंदर होता है।",
  },
  fraction: {
    reference: "usgs",
    en: "In fresh water, roughly nine tenths of an ordinary floating ice cube are underwater.",
    hi: "मीठे पानी में तैरते साधारण बर्फ के टुकड़े का लगभग नौ-दसवाँ हिस्सा पानी में डूबा रहता है।",
  },
  density: {
    reference: "usgs",
    en: "Ice is less dense than liquid water, so it floats.",
    hi: "बर्फ का घनत्व पानी से कम होता है, इसलिए वह तैरती है।",
  },
  mass: {
    reference: "usgs",
    en: "Ice floats because a piece of ice weighs less than the same volume of water.",
    hi: "बराबर जगह घेरने वाली बर्फ और पानी में बर्फ हल्की होती है, इसलिए वह तैरती है।",
  },
  lattice: {
    reference: "usgs",
    en: "When water freezes, its molecules form a crystal with more space between them than in liquid water.",
    hi: "पानी जमने पर बर्फ के क्रिस्टल बनते हैं जिनमें अणुओं के बीच तरल पानी की तुलना में ज़्यादा जगह होती है।",
  },
  cover: {
    reference: "lake",
    en: "An ice cover slows the loss of heat from the water to the cold air above, so the water below can stay liquid.",
    hi: "बर्फ की परत नीचे के पानी से ऊपर की ठंडी हवा में ऊष्मा जाने की गति धीमी करती है, इसलिए नीचे का पानी तरल रह सकता है।",
  },
  winter: {
    reference: "lake",
    en: "Fish can live in the liquid water beneath a frozen lake surface.",
    hi: "झील की जमी हुई सतह के नीचे तरल पानी में मछलियाँ रह सकती हैं।",
  },
  sink: {
    reference: "lake",
    en: "If the ice sank, newly exposed water could freeze again and more of the lake might freeze, leaving less room for fish.",
    hi: "अगर बर्फ डूब जाती तो सतह पर आया पानी फिर जम सकता था और मछलियों के लिए कम पानी बचता।",
  },
  pull: {
    reference: "nasa",
    en: "Earth’s gravity keeps pulling an orbiting satellite toward Earth.",
    hi: "पृथ्वी का गुरुत्वाकर्षण कक्षा में घूमते उपग्रह को लगातार पृथ्वी की ओर खींचता है।",
  },
  curve: {
    reference: "nasa",
    en: "Gravity bends the satellite’s path while it moves forward, so it falls around Earth instead of hitting the ground.",
    hi: "उपग्रह आगे बढ़ता है और गुरुत्वाकर्षण उसका रास्ता मोड़ता है, इसलिए वह ज़मीन से टकराने के बजाय पृथ्वी के चारों ओर घूमता रहता है।",
  },
  speed: {
    reference: "speed",
    en: "Of two satellites in circular orbits around Earth, the one in the lower orbit moves faster.",
    hi: "पृथ्वी के चारों ओर दो वृत्ताकार कक्षाओं में घूमते उपग्रहों में से निचली कक्षा वाले उपग्रह की चाल ज़्यादा होती है।",
  },
  light: {
    reference: "daylight",
    en: "The Moon reflects sunlight and can be bright enough to see against a blue daytime sky.",
    hi: "चाँद सूरज की रोशनी को परावर्तित करता है और दिन में भी नीले आकाश में दिख सकता है।",
  },
  rise: {
    reference: "moon",
    en: "The Moon rises and sets at different times as it orbits Earth, so on some mornings it is below the horizon.",
    hi: "चाँद पृथ्वी की परिक्रमा करता है और उसके उगने और डूबने का समय बदलता रहता है, इसलिए कुछ सुबह वह क्षितिज के नीचे होता है।",
  },
  phase: {
    reference: "moon",
    en: "As the Moon orbits Earth, we see different amounts of its sunlit half.",
    hi: "चाँद की परिक्रमा के दौरान हमें उसके रोशन आधे भाग का अलग-अलग हिस्सा दिखता है।",
  },
  newMoon: {
    reference: "moon",
    en: "At new Moon the lit side faces away from us, so we usually cannot see the Moon even in clear skies.",
    hi: "अमावस्या पर चाँद का रोशन भाग हमसे दूसरी ओर होता है, इसलिए आसमान साफ़ होने पर भी आम तौर पर चाँद नहीं दिखता।",
  },
  echo: {
    reference: "nps",
    en: "Many bats send out high-frequency calls and listen for echoes bouncing back from insects.",
    hi: "कई चमगादड़ ऊँची आवृत्ति की ध्वनि निकालते हैं और कीड़ों से टकराकर लौटी प्रतिध्वनि सुनते हैं।",
  },
  distance: {
    reference: "delay",
    en: "The shorter the delay between the call and its echo, the closer the insect is.",
    hi: "आवाज़ निकलने और प्रतिध्वनि लौटने के बीच जितना कम समय लगता है, कीड़ा उतना ही पास होता है।",
  },
} as const satisfies Record<
  string,
  { reference: Reference; en: string; hi: string }
>;
export type Fact = keyof typeof facts;

// Equivalents are whole statements, never keywords or substrings. Do not
// discard numbers, negation, qualifiers or additional clauses to get a match.
const equivalents: [Fact, Language, string][] = [
  ["density", "en", "Ice floats because it is less dense than water."],
  ["density", "en", "Ice is less dense than water."],
  ["density", "en", "Ice is less dense than liquid water."],
  ["density", "hi", "बर्फ पानी से कम घनी होती है।"],
  ["density", "hi", "बर्फ का घनत्व पानी से कम होता है।"],
  ["density", "hi", "बर्फ का घनत्व पानी के घनत्व से कम होता है।"],
  ["contact", "hi", "तैरती बर्फ पानी को छूती है।"],
  ["contact", "en", "Floating ice touches the water below."],
  ["light", "en", "The Moon reflects sunlight."],
  ["light", "hi", "चाँद सूर्य के प्रकाश को परावर्तित करता है।"],
  ["curve", "en", "Gravity bends the satellite's path."],
  ["curve", "en", "Gravity curves the satellite's path."],
  ["echo", "en", "Bats listen for echoes."],
];
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/’/gu, "'")
    .replace(/\s+/gu, " ")
    .replace(/[.।]$/u, "");
const index = { en: new Map<string, Fact>(), hi: new Map<string, Fact>() };
for (const id of Object.keys(facts) as Fact[]) {
  for (const lang of ["en", "hi"] as const)
    index[lang].set(normalize(facts[id][lang]), id);
}
for (const [id, lang, text] of equivalents)
  index[lang].set(normalize(text), id);

// An answer must be covered end to end. Neither the model nor a student
// can supply a citation, a verdict, or the evidence used to check a sentence.
export function verifyExplanation(text: string, lang: Language): FactCheck {
  const claims = [];
  for (const sentence of text.trim().split(/(?<=[.।])\s+/u)) {
    const id = index[lang].get(normalize(sentence));
    if (!id) return { status: "unverified" };
    claims.push({ text: sentence, reference: facts[id].reference });
  }
  return { status: "supported", claims };
}
