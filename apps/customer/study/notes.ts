import prompts from "./questions.json" with { type: "json" };
import { aiExamples } from "./types.ts";
import { rotate, libraryLesson } from "./lessons.ts";
import type { Question, Lesson, Language } from "./types.ts";

// Multilingual E5 selects a section. All display text, examples and answer keys
// come from this collection or the shared lesson library.
type Section = [title: string, basic: string, extra: string, advanced: string];
type Chapter = {
  sections: Section[];
  hint: string;
  example: string;
  check: string;
  choices: [string, string, string];
  reason: string;
};
type Book = Record<Language, Chapter>;
const shelf: Record<string, Book> = {
  echo: {
    en: {
      sections: [
        [
          "How sound echoes",
          "An echo is your sound coming back to you. It bounces off a wall or a hill.",
          "Sound travels through air as a wave. When the wave reflects, part of its energy returns to your ears.",
          "If the delay is too short to hear a separate repeat, many reflections blend into reverberation.",
        ],
        [
          "Sound in empty rooms",
          "An empty room has lots of hard, bare surfaces. They bounce your voice back.",
          "With few soft things to absorb sound, many reflections reach your ears and the sound lasts longer.",
          "The close walls of a small room usually produce reverberation rather than a distinct echo.",
        ],
        [
          "How curtains affect an echo",
          "Soft curtains take in some of the sound. Less sound bounces back, so the room sounds quieter.",
          "Thick, folded fabric and carpets absorb some of the sound energy that would otherwise reflect from hard surfaces.",
          "Absorption depends on frequency and material thickness. Thin fabric is less effective at low frequencies.",
        ],
        [
          "Distance to a wall",
          "The farther away the wall is, the longer you wait for the sound to come back.",
          "The sound travels to the wall and back. To find the distance to the wall, divide the full journey by two.",
          "For sound speed v and echo delay t, d = vt/2. With v ≈ 340 m/s and t = 0.2 s, d ≈ 34 m.",
        ],
      ],
      hint: "Where could a sound go after it reaches a wall?",
      example:
        "Compare a clap in a bare hall with a clap in a room full of rugs and cushions. Listen for how long it lasts.",
      check: "Which surface usually absorbs more of your voice?",
      choices: ["Thick curtains", "Bare tiles", "A glass wall"],
      reason:
        "Soft fabric absorbs some sound that a smooth, hard surface would reflect.",
    },
    hi: {
      sections: [
        [
          "गूँज कैसे बनती है",
          "जब आवाज़ दीवार या पहाड़ से टकराकर वापस सुनाई देती है, तो उसे गूँज कहते हैं।",
          "ध्वनि हवा में तरंग बनकर चलती है। सतह से टकराने पर तरंग का कुछ हिस्सा लौटता है। इसे परावर्तन कहते हैं।",
          "बहुत कम समय में लौटने वाली कई ध्वनियाँ मिल जाती हैं। इसे अनुरणन कहते हैं।",
        ],
        [
          "खाली कमरे में गूँज",
          "खाली कमरे की सख्त दीवारों और फ़र्श से आवाज़ बार-बार लौटती है।",
          "वहाँ आवाज़ सोखने वाली मुलायम चीज़ें कम हैं। इसलिए आवाज़ देर तक सुनाई देती है।",
          "छोटे कमरे में आम तौर पर अलग प्रतिध्वनि के बजाय अनुरणन सुनाई देता है।",
        ],
        [
          "पर्दों से गूँज कम होना",
          "मोटे पर्दे कुछ आवाज़ सोख लेते हैं। कम आवाज़ लौटती है, इसलिए गूँज घटती है।",
          "मोटा कपड़ा और कालीन ध्वनि की कुछ ऊर्जा सोख लेते हैं। सख्त दीवार से ज़्यादा ध्वनि लौटती है।",
          "अवशोषण कपड़े की मोटाई और ध्वनि की आवृत्ति पर भी निर्भर करता है।",
        ],
        [
          "दीवार की दूरी और समय",
          "दीवार जितनी दूर होगी, गूँज उतनी देर से सुनाई देगी।",
          "आवाज़ दीवार तक जाकर वापस आती है। इसलिए दीवार की दूरी कुल रास्ते की आधी होती है।",
          "ध्वनि की चाल v और समय t हो तो दूरी d = vt/2 है। v ≈ 340 m/s और t = 0.2 s पर d ≈ 34 m है।",
        ],
      ],
      hint: "दीवार तक पहुँचने के बाद आवाज़ कहाँ जा सकती है?",
      example:
        "खाली हॉल और कालीन वाले कमरे में एक बार ताली बजाकर सुनो। किस जगह आवाज़ ज़्यादा देर तक सुनाई देती है?",
      check: "किससे आम तौर पर ज़्यादा आवाज़ सोखी जाती है?",
      choices: ["मोटे पर्दे", "चिकनी टाइलें", "काँच की दीवार"],
      reason:
        "मुलायम कपड़ा कुछ ध्वनि सोखता है। सख्त और चिकनी सतह से ज़्यादा ध्वनि लौटती है।",
    },
  },
  rainbow: {
    en: {
      sections: [
        [
          "How a rainbow forms",
          "Sunlight goes into raindrops, bounces inside and comes back out in many colours. Together the drops make a rainbow.",
          "Light bends when it enters and leaves a drop. It reflects once inside the drop in a primary rainbow.",
          "Refraction, internal reflection and dispersion concentrate the returning rays near particular angles.",
        ],
        [
          "Why the colours separate",
          "Sunlight looks white, but it contains many colours. Water bends each colour a little differently, spreading them apart.",
          "This separation is called dispersion. Violet bends more than red when it enters water from air.",
          "The refractive index varies with wavelength. Different drops send different parts of the spectrum towards your eyes.",
        ],
        [
          "When and where to see a rainbow",
          "Look towards the rain with the Sun behind you. Never look straight at the Sun.",
          "The drops need to send sunlight back towards you. A low Sun makes more of the arc visible above the ground.",
          "The centre of the circle is opposite the Sun. The red edge of the main arc lies about 42° from this centre.",
        ],
        [
          "A second rainbow",
          "Sometimes light bounces twice inside a drop. This makes a second, fainter rainbow with its colours reversed.",
          "Less light comes out along this second path. Red is on the inside of the second arc.",
          "Two internal reflections produce a secondary bow about 51° from the point opposite the Sun.",
        ],
      ],
      hint: "What two things do we usually see together when a rainbow appears?",
      example:
        "With the Sun behind you, look at the mist from a garden sprinkler. Tiny water drops can make a small rainbow.",
      check: "What provides the different colours of a rainbow?",
      choices: ["Sunlight", "Paint in the drops", "Blue sky"],
      reason:
        "Sunlight already contains a range of colours. Water separates them.",
    },
    hi: {
      sections: [
        [
          "इंद्रधनुष कैसे बनता है",
          "सूरज की रोशनी बारिश की बूँदों में जाती है, अंदर से टकराकर लौटती है और कई रंगों में बाहर आती है। इन रंगों से इंद्रधनुष दिखता है।",
          "बूँद में जाते और निकलते समय रोशनी मुड़ती है। मुख्य इंद्रधनुष के लिए बूँद के अंदर एक बार परावर्तन होता है।",
          "अपवर्तन, आंतरिक परावर्तन और वर्ण विक्षेपण के कारण अलग रंग अलग कोणों पर दिखाई देते हैं।",
        ],
        [
          "अलग रंग क्यों दिखते हैं",
          "सूरज की सफ़ेद रोशनी में कई रंग होते हैं। पानी में हर रंग थोड़ा अलग मुड़ता है, इसलिए रंग अलग-अलग दिखाई देते हैं।",
          "इसे वर्ण विक्षेपण कहते हैं। हवा से पानी में जाते समय बैंगनी प्रकाश लाल से अधिक मुड़ता है।",
          "पानी का अपवर्तनांक प्रकाश की तरंगदैर्घ्य पर निर्भर करता है। अलग बूँदों से अलग रंग हमारी आँख तक पहुँचते हैं।",
        ],
        [
          "इंद्रधनुष कब और कहाँ दिखता है",
          "सूरज को पीठ की ओर रखकर सामने बारिश की तरफ़ देखो। सूरज को सीधे मत देखो।",
          "जब सूरज आसमान में नीचे होता है, तब इंद्रधनुष का बड़ा हिस्सा दिख सकता है।",
          "मुख्य इंद्रधनुष का लाल किनारा सूर्य की विपरीत दिशा से लगभग 42° पर दिखाई देता है।",
        ],
        [
          "दूसरा इंद्रधनुष",
          "कभी-कभी बूँद में रोशनी दो बार टकराकर लौटती है। इससे एक हल्का दूसरा इंद्रधनुष दिखता है और रंगों का क्रम उलट जाता है।",
          "इस रास्ते से कम रोशनी बाहर आती है। दूसरे इंद्रधनुष का लाल रंग अंदर की तरफ़ होता है।",
          "दो आंतरिक परावर्तनों के कारण दूसरा इंद्रधनुष सूर्य की विपरीत दिशा से लगभग 51° पर बनता है।",
        ],
      ],
      hint: "इंद्रधनुष दिखने पर आसमान में अक्सर कौन-सी दो चीज़ें साथ होती हैं?",
      example:
        "धूप में बगीचे की फुहार की ओर देखो। सूरज तुम्हारी पीठ के पीछे हो तो पानी की छोटी बूँदों में भी इंद्रधनुष दिख सकता है।",
      check: "इंद्रधनुष के रंग कहाँ से आते हैं?",
      choices: ["सूरज की रोशनी से", "बूँदों में घुले रंग से", "नीले आसमान से"],
      reason: "सूरज की रोशनी में पहले से कई रंग हैं। बूँदें उन्हें अलग करती हैं।",
    },
  },
  shadow: {
    en: {
      sections: [
        [
          "Making a shadow",
          "Your body blocks light. The darker patch where the light cannot reach is your shadow.",
          "Light travels in straight lines through air. Other light can still reach the patch, so it is rarely completely black.",
          "A broad light source can make a dark central umbra and a lighter penumbra.",
        ],
        [
          "Changing its size",
          "Move a toy closer to a lamp and its shadow on the wall grows. Move the toy towards the wall and its shadow shrinks.",
          "Close to the lamp, the toy blocks a wider fan of light.",
          "For a small source, magnification equals the source-to-screen distance divided by the source-to-object distance.",
        ],
        [
          "Why it follows me",
          "When you move, you block light in a new spot. That is why your shadow moves with you.",
          "The old spot gets light again and the new spot becomes darker.",
          "The moving patch is a projection. Its size and position depend on the source, the object and the surface.",
        ],
        [
          "Shadows at noon",
          "When the Sun is high, your shadow is short. When it is low, your shadow stretches along the ground.",
          "Around local solar noon the Sun is highest in the sky, so a vertical object's shadow is shortest.",
          "On level ground a vertical height h casts a shadow of length h/tan(θ) for solar elevation θ.",
        ],
      ],
      hint: "Think about the path from a lamp to a wall. What happens when your hand is in the way?",
      example:
        "Point a torch at a wall. Put your hand in the beam and wiggle a finger. Watch the shape on the wall.",
      check: "What makes a shadow on the wall?",
      choices: ["Blocking the light", "Making a noise", "Closing your eyes"],
      reason: "Your hand stops some light from reaching the wall.",
    },
    hi: {
      sections: [
        [
          "परछाई कैसे बनती है",
          "तुम्हारा शरीर रोशनी का रास्ता रोकता है। जहाँ रोशनी नहीं पहुँचती, वहाँ तुम्हारी परछाई बनती है।",
          "हवा में रोशनी सीधी चलती है। दूसरी ओर से थोड़ी रोशनी आ सकती है, इसलिए छाया हमेशा पूरी काली नहीं होती।",
          "बड़े प्रकाश स्रोत से गहरी पूर्ण छाया और उसके चारों ओर हल्की उपछाया बन सकती है।",
        ],
        [
          "छाया का आकार",
          "खिलौना लैंप के पास लाने पर दीवार पर परछाई बड़ी होती है। दीवार के पास ले जाने पर छोटी होती है।",
          "लैंप के पास खिलौना ज़्यादा फैलती हुई किरणों को रोकता है।",
          "बिंदु स्रोत के लिए आवर्धन, स्रोत से पर्दे की दूरी और स्रोत से वस्तु की दूरी का अनुपात है।",
        ],
        [
          "परछाई साथ क्यों चलती है",
          "तुम चलते हो तो अब दूसरी जगह की रोशनी रोकते हो। इसलिए तुम्हारी परछाई भी साथ चलती है।",
          "पुरानी जगह फिर से रोशन हो जाती है और नई जगह पर छाया बनती है।",
          "छाया की स्थिति प्रकाश स्रोत, वस्तु और सतह की स्थिति पर निर्भर करती है।",
        ],
        [
          "दोपहर की परछाई",
          "सूरज ऊपर हो तो परछाई छोटी दिखती है। जब वह नीचे दिखता है तो परछाई लंबी होती है।",
          "स्थानीय सौर दोपहर में सूरज सबसे ऊपर होता है और सीधी खड़ी वस्तु की छाया सबसे छोटी होती है।",
          "समतल भूमि पर ऊँचाई h और सूर्य के उन्नयन कोण θ के लिए छाया की लंबाई h/tan(θ) है।",
        ],
      ],
      hint: "लैंप और दीवार के बीच हाथ रखने पर रोशनी कहाँ रुकती है?",
      example:
        "दीवार पर टॉर्च की रोशनी डालो। बीच में हाथ रखकर उँगली हिलाओ और दीवार पर उसकी परछाई देखो।",
      check: "दीवार पर परछाई किससे बनती है?",
      choices: ["रोशनी रोकने से", "आवाज़ करने से", "आँखें बंद करने से"],
      reason: "हाथ कुछ रोशनी को दीवार तक पहुँचने से रोकता है।",
    },
  },
  ohm: {
    en: {
      sections: [
        [
          "Ohm’s law",
          "Voltage pushes electric charge along. Resistance makes the flow harder.",
          "For a resistor at constant temperature, current is voltage divided by resistance.",
          "For an ohmic conductor at fixed physical conditions, V = IR. Potential difference V is measured in volts, current I in amperes and resistance R in ohms (Ω).",
        ],
        [
          "Doubling resistance",
          "With the same push, twice the resistance means half the flow.",
          "Keep voltage fixed. Doubling resistance halves the current.",
          "I′ = V/(2R) = I/2. At 12 V, increasing R from 4 Ω to 8 Ω reduces I from 3 A to 1.5 A.",
        ],
        [
          "Doubling voltage",
          "With the same resistance, twice the push gives twice the flow.",
          "If resistance stays constant and voltage doubles, current doubles.",
          "I′ = 2V/R = 2I. At 4 Ω, raising the voltage from 6 V to 12 V changes I from 1.5 A to 3 A.",
        ],
        [
          "Series and parallel",
          "A single path with two obstacles is harder to pass through. Adding a second path makes flow easier.",
          "In series, resistances add. In parallel, the equivalent resistance is smaller than either of two positive resistances.",
          "For two resistors, Rₛ = R₁ + R₂ and Rₚ = R₁R₂/(R₁ + R₂). With fixed supply voltage the total current is larger in parallel.",
        ],
      ],
      hint: "Which quantity stays the same? Compare the current before and after the change.",
      example:
        "At 6 V across 3 Ω, the current is 6 ÷ 3 = 2 A. Check it by multiplying 2 A by 3 Ω to get 6 V.",
      check: "At a fixed 9 V across 3 Ω, what current flows?",
      choices: ["3 A", "6 A", "27 A"],
      reason: "Divide 9 volts by 3 ohms to get 3 amperes.",
    },
    hi: {
      sections: [
        [
          "ओम का नियम",
          "वोल्टेज से आवेश को धक्का मिलता है। प्रतिरोध उसके बहाव में रुकावट डालता है।",
          "स्थिर तापमान पर ओमीय प्रतिरोधक में धारा निकालने के लिए वोल्टेज को प्रतिरोध से बाँटते हैं।",
          "भौतिक दशाएँ स्थिर हों तो ओमीय चालक के लिए V = IR है। विभवांतर V वोल्ट में, धारा I ऐम्पियर में और प्रतिरोध R ओम (Ω) में मापा जाता है।",
        ],
        [
          "प्रतिरोध दोगुना करना",
          "धक्का उतना ही रहे और रुकावट दोगुनी हो तो बहाव आधा रह जाता है।",
          "वोल्टेज स्थिर रखते हुए प्रतिरोध दोगुना करने पर धारा आधी हो जाती है।",
          "I′ = V/(2R) = I/2 है। 12 V पर प्रतिरोध 4 Ω से 8 Ω करने पर धारा 3 A से घटकर 1.5 A हो जाती है।",
        ],
        [
          "वोल्टेज दोगुना करना",
          "रुकावट उतनी ही रहे और धक्का दोगुना हो तो बहाव दोगुना हो जाता है।",
          "प्रतिरोध स्थिर रखते हुए वोल्टेज दोगुना करने पर धारा भी दोगुनी हो जाती है।",
          "I′ = 2V/R = 2I है। 4 Ω पर वोल्टेज 6 V से 12 V करने पर धारा 1.5 A से बढ़कर 3 A हो जाती है।",
        ],
        [
          "श्रेणी और समानांतर क्रम",
          "एक रास्ते में दो रुकावटें हों तो बहना कठिन होता है। दूसरा रास्ता मिल जाए तो बहना आसान होता है।",
          "श्रेणी क्रम में प्रतिरोध जुड़ते हैं। समानांतर क्रम में तुल्य प्रतिरोध दोनों धनात्मक प्रतिरोधों से कम होता है।",
          "दो प्रतिरोधों के लिए Rₛ = R₁ + R₂ और Rₚ = R₁R₂/(R₁ + R₂) है। एक ही वोल्टेज पर समानांतर संयोजन में कुल धारा अधिक होगी।",
        ],
      ],
      hint: "पहले देखो कि कौन-सी राशि स्थिर है। फिर बदलाव से पहले और बाद की धारा की तुलना करो।",
      example:
        "6 V और 3 Ω पर धारा 6 ÷ 3 = 2 A है। जाँच के लिए 2 A को 3 Ω से गुणा करो। फिर 6 V मिलेगा।",
      check: "9 V के विभवांतर और 3 Ω के प्रतिरोध पर धारा कितनी होगी?",
      choices: ["3 A", "6 A", "27 A"],
      reason: "9 वोल्ट को 3 ओम से बाँटने पर 3 ऐम्पियर मिलता है।",
    },
  },
};

export function reading(
  q: Question,
  key: string,
  index: number,
): { lesson: Lesson; title?: string } | undefined {
  if (!Object.hasOwn(shelf, key)) {
    const lesson = index === 0 ? libraryLesson(q, key) : undefined;
    return lesson ? { lesson } : undefined;
  }
  const { sections, hint, example, check, choices, reason } =
    shelf[key][q.lang];
  if (!sections[index]) return;
  const [title, basic, extra, advanced] = sections[index];
  const explanation = [
    basic,
    q.grade >= 4 ? extra : "",
    q.grade >= 10 ? advanced : "",
  ]
    .filter(Boolean)
    .join(" ");
  const lesson = rotate(
    {
      skill: key,
      explanation,
      hint,
      example,
      check,
      choices,
      reason,
      correct: 0,
    },
    q.grade + q.question.length,
  );
  return { lesson, title };
}

// Only resolve authored prompts here. A pronoun on its own has no topic.
const normal = (value: string) =>
  value
    .normalize("NFC")
    .toLowerCase()
    .replace(/[’‘]/gu, "'")
    .replace(/[?!।.]+$/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
const shelves = ["shadow", "echo", "rainbow", "ohm"] as const;
export function noteMatch(q: Question) {
  const current = normal(q.question);
  const prior = q.previous && normal(q.previous);
  for (const [i, key] of shelves.entries()) {
    const primary = [...prompts[key][0], ...aiExamples[i]];
    if (key === "rainbow")
      primary.push(
        "What makes a rainbow?",
        "What is a rainbow?",
        "इंद्रधनुष क्या है?",
      );
    const matches = (text: string) =>
      primary.some((sample) => normal(sample) === text);
    if (matches(current)) return reading(q, key, 0);
    for (const [section, variants] of prompts[key].entries()) {
      if (!section) continue;
      const offset = variants.findIndex((v) => normal(v) === current);
      if (offset < 0 || (offset > 1 && (!prior || !matches(prior)))) continue;
      const note = reading(q, key, section);
      if (note) return { ...note, about: offset > 1 ? q.previous : undefined };
    }
  }
}
