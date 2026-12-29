import { verifyExplanation } from "./evidence.ts";
import type { FactCheck, Question, Reference } from "./types.ts";

const ice =
  /\b(?:ice|icebergs?|freezing water|frozen (?:water|lakes?|ponds?))\b|बर्फ़?|बरफ़|जमी हुई झील/iu;
const bats = /\bbats?\b|echolocation|चमगादड़|इकोलोकेशन/iu;
const satellite = /\bsatellites?\b|उपग्रह/iu;
const moon = /\b(?:moon|lunar)\b|चाँद|चांद|चंद्रमा|चन्द्रमा/iu;
const topics = {
  ice: {
    name: ice,
    focus:
      /\b(?:float\w*|s[ia]nk\w*|dens\w*|touch\w*|contact|submerged|underwater|waterline|insulat\w*|lakes?|ponds?|fish|underneath|beneath|air gap|heat loss|directly on|(?:below|above|under) (?:the )?water|lighter than water|on top of water)\b|तैर|डूब|घनत्व|घनी|झील|तालाब|छू|संपर्क|सम्पर्क|मछल|ऊष्मा|पानी के (?:अंदर|ऊपर|नीचे)/iu,
    exclude:
      /\b(?:dry ice|sea ice|salt ?water|heavy water|oil|ice cream|melting|melts?|water level|glacier|skate|ice age)\b|सूखी बर्फ|खार[ेा]|पिघल|जलस्तर|तेल|आइसक्रीम/iu,
  },
  bats: {
    name: bats,
    focus:
      /dark|hunt|insect|distance|locate|find|echo|sonar|hear|अँधे|अंधे|कीड़|शिकार|दूर|आवाज़|गूँज|प्रतिध्वनि|इकोलोकेशन/iu,
    exclude: /cricket|baseball|blind|क्रिकेट|अंधे होते/iu,
  },
  satellite: {
    name: satellite,
    focus: /orbit|speed|gravity|fall|कक्षा|परिक्रमा|चाल|गुरुत्व|गिर/iu,
    exclude:
      /natural satellite|number|how many|launch date|ellip|mars|jupiter|प्राकृतिक उपग्रह|कितने|दीर्घवृत्त|मंगल|बृहस्पति/iu,
  },
  moon: {
    name: moon,
    focus:
      /daylight|daytime|during the day|morning|blue sky|sunlight|reflect|shine|phase|crescent|change shape|दिन में|दिन के|सुबह|रोशनी|प्रकाश|चमक|कला|आकार/iu,
    exclude:
      /eclipse|tonight|today|tomorrow|date|at what time|ग्रहण|आज रात|किस तारीख|कितने बजे/iu,
  },
};
export type Subject = keyof typeof topics;
const subjects = Object.keys(topics) as Subject[];
const otherSubject =
  /\b(?:plants?|trees?|cloud formation|sunsets?|rainbows?|boats?|ships?|rocks?|planets?|earthquakes?|stars?|steel|wood|sunrise|humans?)\b|पौध|पेड़|लकड़ी|नाव|जहाज़|सूर्यास्त|इंद्रधनुष|ग्रहों/iu;
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .replace(/[\u200b-\u200f\ufeff]/gu, "")
    .replace(/[\s-]+/gu, " ")
    .trim();
function direct(text: string) {
  const matches = subjects.filter((id) => topics[id].name.test(text));
  const id = matches[0];
  return matches.length === 1 &&
    !otherSubject.test(text) &&
    topics[id].focus.test(text) &&
    !topics[id].exclude.test(text)
    ? id
    : undefined;
}
const repeat =
  /^(?:(?:can you )?(?:explain (?:it )?(?:more )?simply|simplify|go deeper|tell me more|give (?:me )?(?:another|an) example|why|are you sure)|आसान भाषा में(?: समझाओ)?|विस्तार से समझाओ|और बताओ|एक और उदाहरण|क्यों|क्या यह सही है)[?!.। ]*$/iu;
const follow = {
  ice: /float|s[ia]nk|buoyan|density|dense|insulat|touch|contact|waterline|underwater|air gap|heat loss|heat escape|freez|lake|fish|घनत्व|तैर|डूब|झील|जमने|छू|संपर्क|सम्पर्क|गर्मी|ऊष्मा|मछल/iu,
  satellite:
    /orbit|radius|gravity|gravitational|fall|faster|slower|curve|परिक्रमा|त्रिज्या|गुरुत्व|कक्षीय|चाल|गिर/iu,
  bats: /echo|insects?|sonar|how far|delay|कीड़|प्रतिध्वनि|गूँज|कितनी दूर|आवाज़/iu,
  moon: /morning|clouds?|daytime|sunlight|phase|horizon|every day|दिन में|हर दिन|सुबह|बादल|रोशनी|कला|क्षितिज/iu,
};

// Retrieve only for a single supported question. A fresh subject, including
// an unsupported aspect of a named object, cannot inherit old citations.
export function reference(q: Question) {
  const now = normalize(q.question);
  const id = direct(now);
  if (id) return { id, now, about: undefined };
  if (
    !q.previous ||
    subjects.some((k) => topics[k].name.test(now)) ||
    otherSubject.test(now)
  )
    return;
  const prior = direct(normalize(q.previous));
  if (!prior || topics[prior].exclude.test(now)) return;
  const repeats = repeat.test(now);
  const pointsBack =
    /\b(?:it|its|this|that|those|they|their|them|there|then|the (?:echo|insect|water|layer|orbit|lake))\b|इस|उस|वह|वे |ये |इन|उन|वो|तब|फिर|अगर|तो |कितनी दूर/iu;
  if (repeats || (follow[prior].test(now) && pointsBack.test(now)))
    return {
      id: prior,
      now: repeats ? normalize(q.previous) : now,
      about: q.previous,
    };
}

// A statement may be true but irrelevant. Even an exact match needs a
// compatible subject in the new question before attaching its citation.
const anchors: Partial<Record<Reference, RegExp>> = {
  usgs: /\b(?:ice|icebergs?|frozen (?:h2o|water)|solid water)\b|बर्फ़?|बरफ़|जमा हुआ पानी/iu,
  lake: ice,
  nps: /\bbats?\b|echolocation|flying mammals|चमगादड़/iu,
  delay: bats,
  nasa: /\bsatellites?\b|spacecraft|उपग्रह|अंतरिक्ष यान/iu,
  speed: satellite,
  moon,
  daylight: moon,
};

// Run on the model's final, student-visible text. A covered claim with
// missing evidence is withheld, even when another sentence is supported.
// An unrecognised subject can still receive explicitly unverified AI help.
export function checkDraft(q: Question, text: string): FactCheck | undefined {
  if (contradicted(text, q.question)) return;
  if (q.mode === "hint" || q.mode === "quiz") return { status: "unverified" };
  const check = verifyExplanation(text, q.lang);
  if (
    check.status === "unverified" &&
    (reference(q) ||
      direct(normalize(text)) ||
      text
        .split(/(?<=[.।!?])\s+/u)
        .some((part) => verifyExplanation(part, q.lang).status === "supported"))
  )
    return;
  if (check.status === "supported") {
    if (
      !check.claims.every((claim) =>
        anchors[claim.reference]?.test(normalize(q.question)),
      )
    )
      return;
  }
  return check;
}

// Reject known reversed relationships, including when a true statement
// appears alongside a false one. This is a veto, not proof of correctness.
export function contradicted(raw: string, question = "") {
  const text = raw
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/\s+/g, " ");
  // Publisher names and evidence labels come from the registry, never
  // from a model's self-attestation or a URL embedded in a draft.
  if (
    /(?:https?:\/\/|www\.|\b(?:sources?|references?|citations?)\s*:|(?:verified|fact.checked) by\b|(?:स्रोत|संदर्भ)\s*:|द्वारा सत्यापित)/iu.test(
      text,
    )
  )
    return true;
  // Also catch the original misconception if an open-ended answer brings
  // it up outside the authored lesson (for example during a comparison).
  if (
    /\bwater (?:itself )?(?:has|contains) (?:many |small |tiny |little )*pores\b|\bpores (?:are |exist )?(?:inside|in) the water\b|पानी (?:के अंदर|में) (?:छोटे[- ]छोटे |बारीक |सूक्ष्म )?(?:छिद्र|छेद) (?:होते|हैं)|मिट्टी में पानी को धीरे-धीरे ठंडा रखने की खास क्षमता/iu.test(
      text,
    )
  )
    return true;
  const scope = normalize(question + " " + text);
  if (
    ice.test(scope) &&
    (/(?:does not|doesn['’]t|do not|never|cannot|can['’]t|not in|no)[^.!?]{0,24}(?:touch|contact)[^.!?]{0,50}(?:water|liquid)|(?:water|ice)[^.!?]{0,55}(?:never touch|do not touch|not in (?:direct )?contact|air gap)|(?:stops|blocks|prevents) all (?:heat|heat loss)|(?:पानी|जल|बर्फ़?)[^।.!?]{0,75}(?:नहीं छू|छूती नहीं|छूता नहीं|स[ंम]्?पर्क में नहीं|संपर्क नहीं|हवा का अंतर)|(?:संपर्क|सम्पर्क)[^।.!?]{0,18}नहीं|गर्मी को पानी में जाने से रोक/iu.test(
      text,
    ) ||
      /overflow|spill over|बाढ़|छलक|उफन|बह निकले/iu.test(text) ||
      /\b(?:ice|it) (?:is|has|becomes) (?:a )?(?:more dense|denser|higher density|greater density)(?: than (?:liquid )?water)?\b|(?:बर्फ़?|उसका|इसका)[^।.!?]{0,42}(?:पानी|जल) से (?:अधिक|ज्यादा|ज़्यादा|बढ़ा हुआ) (?:घन|घनत्व|घन[ीा]|है|होता)|(?:बर्फ़?|उसका|इसका)[^।.!?]{0,25}घनत्व (?:पानी|जल) से (?:अधिक|ज्यादा|ज़्यादा)/iu.test(
        text,
      ))
  )
    return true;
  if (
    bats.test(scope) &&
    (/phototropin|photosynthesis|glow in the dark|प्रकाश संश्लेषण|फोटोट्रॉपिन|रंग बदल/iu.test(
      text,
    ) ||
      /(?:shorter|faster|sooner|quicker)[^.!?]{0,45}(?:farther|further|more distant)|(?:longer|later|slower)[^.!?]{0,45}(?:nearer|closer)|(?:कम समय|जल्दी)[^।!?]{0,45}(?:उतना|अधिक|ज़्यादा|ही) दूर|(?:अधिक समय|देर से)[^।!?]{0,45}(?:उतना|ही) पास/iu.test(
        text,
      ))
  )
    return true;
  if (
    satellite.test(scope) &&
    /(?:no|zero) gravity|orbits? without gravity|gravity (?:is (?:zero|absent)|does not act|doesn't act)|(?:lower|smaller) (?:circular )?orbit[^.!?]{0,34}(?:slower|lower speed)|गुरुत्व(?:ाकर्षण)?(?: बल| का बल)? (?:नहीं|शून्य)|गुरुत्वाकर्षण के बिना परिक्रमा|छोटी कक्षा[^।.!?]{0,30}चाल कम/iu.test(
      text,
    )
  )
    return true;
  if (moon.test(scope))
    return /(?:moon|it) (?:produces|makes|emits) (?:its )?own light|(?:चाँद|चंद्रमा)[^।!?]{0,24}खुद (?:की )?रोशनी बनाता/iu.test(
      text,
    );
  return false;
}
