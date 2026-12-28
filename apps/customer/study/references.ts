import type { Question, Reference } from "./types.ts";

// Short local context for commonly confused concepts. Never call a search service
// with a student's question. Only the names of matched sources go to the UI.
const sources = [
  {
    id: "usgs",
    topic: /\bice\b|freez(?:ing|es?) water|बर्फ|बरफ़|बर्फ़/iu,
    focus:
      /\b(?:float\w*|s[ia]nk\w*|density|water|lake\w*)\b|तैर|डूब|घनत्व|पानी|झील/iu,
    en: "Ice has an open crystal lattice, so it is less dense than water. Floating ice insulates water below. If ice sank, newly exposed water could freeze repeatedly. More of a lake might freeze and threaten aquatic life.",
    hi: "बर्फ के क्रिस्टल में अणुओं के बीच जगह अधिक होती है। उसका घनत्व पानी से कम है। ऊपर तैरती बर्फ नीचे के पानी को ठंड से बचाती है। बर्फ डूबती तो सतह पर बार-बार नई बर्फ बनती। झील का ज़्यादा पानी जम सकता था और जलीय जीवों को खतरा होता।",
  },
  {
    id: "nps",
    topic: /\bbats?\b|echolocation|चमगादड़|चमगादड़|प्रतिध्वनि स्थान/iu,
    focus:
      /dark|hunt|insect|distance|locate|find|echo|sonar|hear|अँधे|अंधे|कीड़|कीड़|शिकार|पता|दूर|आवाज़|गूँज|प्रतिध्वनि/iu,
    en: "Many insect-eating bats emit high-frequency calls. The echo from an insect returns to their ears. This is echolocation. The shorter the delay, the nearer the insect. The sound travels there and back.",
    hi: "कीड़े खाने वाले कई चमगादड़ बहुत ऊँची आवृत्ति की आवाज़ निकालते हैं। कीड़े से टकराकर लौटी आवाज़ यानी प्रतिध्वनि उनके कानों तक पहुँचती है। इसे इकोलोकेशन कहते हैं। आवाज़ जाने और लौटने में जितना कम समय लगे, कीड़ा उतना ही पास है।",
  },
  {
    id: "nasa",
    topic: /\bsatellites?\b|उपग्रह/iu,
    focus: /orbit|speed|कक्षा|परिक्रमा|चाल/iu,
    en: "A satellite's forward motion and gravitational acceleration keep it in free fall around Earth. For a circular orbit v = √(GM/r) with radius r measured from Earth's centre. A smaller radius means higher orbital speed.",
    hi: "उपग्रह की आगे की गति और पृथ्वी के गुरुत्वाकर्षण के कारण वह पृथ्वी के चारों ओर लगातार मुक्त पतन में रहता है। वृत्ताकार कक्षा में v = √(GM/r) है। पृथ्वी के केंद्र से दूरी r कम होने पर चाल बढ़ती है।",
  },
] as const;

export function reference(q: Question) {
  const text = q.question + " " + (q.previous ?? "");
  return sources.find((s) => s.topic.test(text) && s.focus.test(text));
}

export function contradicted(id: Reference | undefined, text: string) {
  if (id === "usgs")
    return /overflow|spill over|बाढ़|छलक|उफन|बह निकले/iu.test(text);
  if (id === "nps")
    return /phototropin|photosynthesis|glow in the dark|प्रकाश संश्लेषण|फोटोट्रॉपिन|रंग बदल/iu.test(
      text,
    );
  return false;
}
