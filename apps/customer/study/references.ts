import type { Question, Reference } from "./types.ts";

// Short local context for commonly confused concepts. Never call a search service
// with a student's question. Only the IDs of matched sources go to the UI.
const sources = [
  {
    id: "usgs",
    related:
      /dens|float|sink|sank|insulat|lattice|crystal|freez|frozen|molecules?|घनत्व|घनी|घना|तैर|डूब|जम|क्रिस्टल|अणु/iu,
    follow:
      /\b(?:float|sink|sank|density|insulation|lakes?|freez\w*)\b|घनत्व|तैर|डूब|झील|जम/iu,
    topic: /\bice\b|freez(?:ing|es?) water|बर्फ|बरफ़|बर्फ़/iu,
    focus:
      /\b(?:float\w*|s[ia]nk\w*|density|water|lake\w*)\b|तैर|डूब|घनत्व|पानी|झील/iu,
    en: "Ice has an open crystal lattice, so it is less dense than water. Floating ice insulates water below. If ice sank, newly exposed water could freeze repeatedly. More of a lake might freeze and threaten aquatic life.",
    hi: "बर्फ के क्रिस्टल में अणुओं के बीच जगह अधिक होती है। उसका घनत्व पानी से कम है। ऊपर तैरती बर्फ नीचे के पानी को ठंड से बचाती है। बर्फ डूबती तो सतह पर बार-बार नई बर्फ बनती। झील का ज़्यादा पानी जम सकता था और जलीय जीवों को खतरा होता।",
  },
  {
    id: "nps",
    related:
      /echo|sonar|reflect|sound|calls?|ultras|delay|bounce|hear|प्रतिध्वनि|गूँज|गूंज|आवाज़?|ध्वनि|तरंग|लौट|समय|सुन/iu,
    follow:
      /echo|insects?|sonar|how far|delay|कीड़|कीड़|प्रतिध्वनि|गूँज|कितनी दूर|आवाज़?/iu,
    topic: /\bbats?\b|echolocation|चमगादड़|चमगादड़|प्रतिध्वनि स्थान/iu,
    focus:
      /dark|hunt|insect|distance|locate|find|echo|sonar|hear|अँधे|अंधे|कीड़|कीड़|शिकार|पता|दूर|आवाज़|गूँज|प्रतिध्वनि/iu,
    en: "Many insect-eating bats emit high-frequency calls. The echo from an insect returns to their ears. This is echolocation. The shorter the delay, the nearer the insect. The sound travels there and back.",
    hi: "कीड़े खाने वाले कई चमगादड़ बहुत ऊँची आवृत्ति की आवाज़ निकालते हैं। कीड़े से टकराकर लौटी आवाज़ यानी प्रतिध्वनि उनके कानों तक पहुँचती है। इसे इकोलोकेशन कहते हैं। आवाज़ जाने और लौटने में जितना कम समय लगे, कीड़ा उतना ही पास है।",
  },
  {
    id: "nasa",
    related:
      /gravit|orbits?|speed|fall|radius|velocity|centripetal|गुरुत्व|कक्षा|परिक्रमा|चाल|वेग|त्रिज्या|गिर/iu,
    follow: /orbit|radius|gravity|gravitational|परिक्रमा|त्रिज्या|गुरुत्व|कक्षीय/iu,
    topic: /\bsatellites?\b|उपग्रह/iu,
    focus: /orbit|speed|कक्षा|परिक्रमा|चाल/iu,
    en: "A satellite's forward motion and gravitational acceleration keep it in free fall around Earth. For a circular orbit v = √(GM/r) with radius r measured from Earth's centre. A smaller radius means higher orbital speed.",
    hi: "उपग्रह की आगे की गति और पृथ्वी के गुरुत्वाकर्षण के कारण वह पृथ्वी के चारों ओर लगातार मुक्त पतन में रहता है। वृत्ताकार कक्षा में v = √(GM/r) है। पृथ्वी के केंद्र से दूरी r कम होने पर चाल बढ़ती है।",
  },
] as const;

export function reference(q: Question) {
  const now = q.question.normalize("NFKC");
  const previous = q.previous?.normalize("NFKC");
  // A new subject wins. A previous question alone must never lend a source
  // to an unrelated answer, even if both contain words such as "water".
  const mentioned = sources.filter((s) => s.topic.test(now));
  if (mentioned.length)
    return mentioned.length === 1 && mentioned[0].focus.test(now)
      ? mentioned[0]
      : undefined;
  if (!previous) return;
  const matches = sources.filter(
    (s) =>
      s.topic.test(previous) &&
      s.focus.test(previous) &&
      (s.follow.test(now) ||
        /^(?:simplify|explain (?:it )?more simply|give another example|आसान भाषा में समझाओ|एक और उदाहरण)[.?!। ]*$/iu.test(
          now,
        )),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

// Reject known reversed relationships, including when a true statement
// appears alongside a false one. This is a veto, not proof of correctness.
export function contradicted(id: Reference | undefined, raw: string) {
  const text = raw
    .normalize("NFKC")
    .replace(/[\u200B-\u200F\uFEFF]/g, "")
    .replace(/\s+/g, " ");
  // Also catch the original misconception if an open-ended answer brings
  // it up outside the authored lesson (for example during a comparison).
  if (
    /\bwater (?:itself )?(?:has|contains) (?:many |small |tiny |little )*pores\b|\bpores (?:are |exist )?(?:inside|in) the water\b|पानी (?:के अंदर|में) (?:छोटे[- ]छोटे |बारीक |सूक्ष्म )?(?:छिद्र|छेद) (?:होते|हैं)|मिट्टी में पानी को धीरे-धीरे ठंडा रखने की खास क्षमता/iu.test(
      text,
    )
  )
    return true;
  if (id === "usgs")
    return (
      /overflow|spill over|बाढ़|छलक|उफन|बह निकले/iu.test(text) ||
      /\b(?:ice|it) (?:is|has|becomes) (?:a )?(?:more dense|denser|higher density|greater density)(?: than (?:liquid )?water)?\b|(?:बर्फ़?|उसका|इसका)[^।.!?]{0,42}(?:पानी|जल) से (?:अधिक|ज्यादा|ज़्यादा|बढ़ा हुआ) (?:घन|घनत्व|घन[ीा]|है|होता)|(?:बर्फ़?|उसका|इसका)[^।.!?]{0,25}घनत्व (?:पानी|जल) से (?:अधिक|ज्यादा|ज़्यादा)/iu.test(
        text,
      )
    );
  if (id === "nps")
    return (
      /phototropin|photosynthesis|glow in the dark|प्रकाश संश्लेषण|फोटोट्रॉपिन|रंग बदल/iu.test(
        text,
      ) ||
      /(?:shorter|faster|sooner|quicker)[^.!?]{0,45}(?:farther|further|more distant)|(?:longer|later|slower)[^.!?]{0,45}(?:nearer|closer)|(?:कम समय|जल्दी)[^।!?]{0,45}(?:उतना|अधिक|ज़्यादा|ही) दूर|(?:अधिक समय|देर से)[^।!?]{0,45}(?:उतना|ही) पास/iu.test(
        text,
      )
    );
  if (id === "nasa")
    return /(?:no|zero) gravity|orbits? without gravity|gravity (?:is (?:zero|absent)|does not act|doesn't act)|(?:lower|smaller) (?:circular )?orbit[^.!?]{0,34}(?:slower|lower speed)|गुरुत्व(?:ाकर्षण)?(?: बल| का बल)? (?:नहीं|शून्य)|गुरुत्वाकर्षण के बिना परिक्रमा|छोटी कक्षा[^।.!?]{0,30}चाल कम/iu.test(
      text,
    );
  return false;
}
