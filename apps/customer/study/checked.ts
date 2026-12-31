import { facts, verifyExplanation, type Fact } from "./evidence.ts";
import { rotate } from "./lessons.ts";
import { reference, type Subject } from "./references.ts";
import type { Lesson, Question, Reply } from "./types.ts";

function selectFacts(
  topic: Subject,
  text: string,
  simple: boolean,
  deep: boolean,
): Fact[] {
  switch (topic) {
    case "ice": {
      const lake =
        /lake|pond|fish|winter|insulat|cover|layer|heat|झील|तालाब|मछल|सर्दी|परत|गर्मी|ऊष्मा|जमने/iu.test(
          text,
        );
      const sinking = /(?:if|suppose|imagine).*s[ia]nk|अगर.*डूब|डूब जाती/iu.test(
        text,
      );
      const amount =
        /how much|fraction|percent|waterline|most|part|portion|submerged|underwater|हिस्सा|कितना|प्रतिशत|ऊपर या/iu.test(
          text,
        );
      const ids: Fact[] = ["contact"];
      if (amount || !lake) ids.push("submerged");
      ids.push(simple ? "mass" : "density");
      if ((amount && !simple) || deep) ids.push("fraction");
      if (!simple && (!lake || deep)) ids.push("lattice");
      if (lake || sinking) ids.push("cover", sinking ? "sink" : "winter");
      return ids;
    }
    case "satellite":
      return deep ||
        /speed|faster|slower|radius|lower|higher|ऊँची|निचली|चाल|त्रिज्या/iu.test(
          text,
        )
        ? ["pull", "curve", "speed"]
        : ["pull", "curve"];
    case "moon":
      if (/every|cloud|not see|can.t i see|हर |बादल|नहीं दिख/iu.test(text))
        return ["rise", "phase", "newMoon"];
      if (/phase|shape|crescent|आकार|कला/iu.test(text))
        return ["light", "phase", "newMoon"];
      return deep ? ["light", "rise", "phase", "newMoon"] : ["light", "rise"];
    case "bats":
      return deep ||
        /distance|how far|delay|closer|shorter|दूर|समय|जल्दी/iu.test(text)
        ? ["echo", "distance"]
        : ["echo"];
  }
}

type Exercise = Omit<Lesson, "explanation" | "correct">;
function exercise(topic: Subject, hi: boolean, ids: Fact[]): Exercise {
  switch (topic) {
    case "ice":
      if (ids.includes("cover"))
        return hi
          ? {
              hint: "सोचो, झील की सतह जमने के बाद ठंडी हवा किसके ऊपर बहती है?",
              example: "कड़ाके की ठंड में भी जमी हुई सतह के नीचे मछलियाँ तैर सकती हैं।",
              check: "बर्फ की परत नीचे के पानी पर क्या असर डालती है?",
              choices: [
                "पानी से ऊष्मा धीरे निकलती है",
                "सारा पानी तुरंत जम जाता है",
                "पानी उबलने लगता है",
              ],
              reason:
                "बर्फ पानी को छूती है और उससे ठंडी हवा में ऊष्मा जाने की गति कम करती है।",
            }
          : {
              hint: "Once the lake surface freezes, what does the cold wind blow across?",
              example: "Fish can still swim beneath a frozen lake surface.",
              check: "What happens to water under an ice cover on a cold day?",
              choices: [
                "It loses heat more slowly",
                "It all freezes at once",
                "It starts boiling",
              ],
              reason:
                "The ice touches the water and slows heat loss to the colder air above.",
            };
      return hi
        ? {
            hint: "गिलास को बगल से देखो। बर्फ के टुकड़े का कितना हिस्सा पानी के ऊपर दिखता है?",
            example: "गिलास में बर्फ का थोड़ा सा भाग पानी के ऊपर दिखता है।",
            check: "बर्फ के तैरते टुकड़े का अधिकतर हिस्सा कहाँ होता है?",
            choices: ["पानी के अंदर", "हवा में", "गिलास के तले पर"],
            reason:
              "बर्फ पानी से थोड़ी कम घनी होती है, इसलिए उसका थोड़ा सा हिस्सा पानी से ऊपर रहता है।",
          }
        : {
            hint: "Look at a glass from the side. Where does the waterline cross the ice cube?",
            example:
              "Only a small part of an ice cube sticks out of a glass of water.",
            check: "Where is most of a floating ice cube?",
            choices: [
              "Under the waterline",
              "In the air",
              "On the bottom of the glass",
            ],
            reason:
              "Ice is slightly less dense than water, so only a small part sticks out.",
          };
    case "satellite":
      return hi
        ? {
            hint: "सोचो, आगे जाती गेंद का रास्ता नीचे की ओर क्यों मुड़ता है?",
            example: "तेज़ी से आगे जाती गेंद गिरते समय भी आगे बढ़ती रहती है।",
            check: "उपग्रह का रास्ता पृथ्वी की ओर कौन मोड़ता है?",
            choices: ["पृथ्वी का गुरुत्वाकर्षण", "हवा", "सूरज की रोशनी"],
            reason: "पृथ्वी उपग्रह को अपनी ओर खींचती रहती है।",
          }
        : {
            hint: "Think of a ball thrown forward. What makes its path bend?",
            example: "A ball thrown sideways keeps moving forward as it falls.",
            check: "What bends a satellite’s path toward Earth?",
            choices: ["Earth’s gravity", "Wind", "Sunlight"],
            reason:
              "Earth continues to pull the satellite inward throughout its orbit.",
          };
    case "moon":
      return hi
        ? {
            hint: "सोचो, क्या चाँद रोज़ एक ही समय पर उगता है?",
            example: "पूर्णिमा का चाँद लगभग सूर्यास्त पर उगता है और सूर्योदय पर डूबता है।",
            check: "चाँद की रोशनी का स्रोत क्या है?",
            choices: ["सूरज", "शहर की बत्तियाँ", "चाँद के अंदर की आग"],
            reason: "चाँद की सतह से सूरज की रोशनी हमारी ओर लौटती है।",
          }
        : {
            hint: "Does the Moon always rise at the same time?",
            example: "A full Moon rises around sunset and sets around sunrise.",
            check: "Where does moonlight come from?",
            choices: ["The Sun", "City lights", "Fire inside the Moon"],
            reason: "The surface of the Moon reflects sunlight toward us.",
          };
    case "bats":
      return hi
        ? {
            hint: "खाली कमरे में ताली बजाने पर क्या सुनाई देता है?",
            example: "पास की दीवार से गूँज दूर की दीवार के मुकाबले जल्दी लौटती है।",
            check: "कीड़े से टकराकर चमगादड़ के कानों तक क्या लौटता है?",
            choices: ["प्रतिध्वनि", "धूप", "गर्मी"],
            reason: "चमगादड़ अपनी आवाज़ की गूँज सुनकर शिकार खोज सकता है।",
          }
        : {
            hint: "What might you hear after clapping in an empty hall?",
            example:
              "An echo from a nearby wall arrives sooner than one from a distant wall.",
            check: "What returns to a hunting bat’s ears from an insect?",
            choices: ["An echo", "Sunlight", "Heat"],
            reason: "The bat listens for the reflection of its own call.",
          };
  }
}

// Build these answers from evidence rather than asking the model to paraphrase
// it. Check the final sentences before returning any source attribution.
export function checkedLesson(q: Question): Reply | undefined {
  const match = reference(q);
  if (!match) return;
  const deep = /go deeper|विस्तार/iu.test(q.question);
  const simple =
    !deep && (q.grade <= 3 || /simply|simplify|आसान भाषा/iu.test(q.question));
  const ids = selectFacts(match.id, match.now, simple, deep);
  const explanation = ids.map((id) => facts[id][q.lang]).join(" ");
  const verification = verifyExplanation(explanation, q.lang);
  if (
    verification.status !== "supported" ||
    verification.claims.length !== ids.length
  )
    return { source: "unknown" };
  const lesson = rotate(
    {
      ...exercise(match.id, q.lang === "hi", ids),
      skill: match.id,
      explanation,
      correct: 0,
    },
    q.grade,
  );
  return {
    source: "reference",
    reference: verification.claims[0].reference,
    verification,
    lesson,
    about: match.about,
  };
}
