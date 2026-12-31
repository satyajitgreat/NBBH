export type Language = "en" | "hi";
export type StudyMode = "explain" | "hint" | "quiz" | "coach";
export type Context = { text: string; proof: string; goal?: string };
export type Question = {
  question: string;
  grade: number;
  lang: Language;
  previous?: string;
  context?: Context;
  mode?: StudyMode;
  practice?: boolean;
  topic?: string;
};
export type Problem =
  | { kind: "linear"; a: number; b: number; y: number }
  | {
      kind: "fractions";
      a: number;
      b: number;
      c: number;
      d: number;
      subtract: boolean;
    }
  | { kind: "percent"; p: number; a: number }
  | { kind: "pair"; a: number; b: number; op: "+" | "-" | "×" | "÷" };
export type Lesson = {
  problem?: Problem;
  skill?: string;
  hint: string;
  explanation: string;
  example: string;
  check: string;
  choices: string[];
  correct: number;
  reason: string;
};
export const references = {
  lever: [
    "OpenStax · Simple machines",
    "https://openstax.org/books/college-physics-2e/pages/9-5-simple-machines",
  ],
  inertia: [
    "OpenStax · Newton’s first law",
    "https://openstax.org/books/physics/pages/4-2-newtons-first-law-of-motion-inertia",
  ],
  roots: [
    "OpenStax · Plant nutrition",
    "https://openstax.org/books/biology/pages/31-1-nutritional-requirements-of-plants",
  ],
  pot: [
    "Surat Science Centre · Matka cooling",
    "https://www.suratmunicipal.gov.in/Content/Documents/Services/ScienceCentre/NEWSLetter/December2019EngNewsLetter.pdf#page=3",
  ],
  air: [
    "MIT D-Lab · Evaporative cooling",
    "https://d-lab.mit.edu/sites/default/files/inline-files/Evaporative%20Cooling%20Best%20Practices%20Guide.pdf#page=20",
  ],
  mars: ["NASA · Mars", "https://science.nasa.gov/mars/facts/"],
  usgs: [
    "USGS · Water density",
    "https://www.usgs.gov/water-science-school/science/water-density",
  ],
  lake: [
    "University of Idaho · What happens beneath the ice?",
    "https://iwrri.uidaho.edu/what-happens-beneath-the-ice/",
  ],
  nps: [
    "National Park Service · Echolocation",
    "https://www.nps.gov/subjects/bats/echolocation.htm",
  ],
  nasa: [
    "NASA · Gravity and mechanics",
    "https://science.nasa.gov/learn/basics-of-space-flight/chapter3-4/",
  ],
  speed: [
    "NASA · Satellite orbits (p. 9)",
    "https://assets.science.nasa.gov/content/dam/science/cds/eclips/assets/documents/educator-guide-launchpad-satellite-orbits.pdf#page=9",
  ],
  moon: ["NASA · Moon phases", "https://science.nasa.gov/moon/moon-phases/"],
  daylight: [
    "NASA · Moon near the edge",
    "https://science.nasa.gov/image-article/apod-2025-april-12-moon-near-the-edge/",
  ],
  delay: [
    "University of Maryland · Echo delay (p. 1)",
    "https://science.umd.edu/faculty/wilkinson/honr278c/PDF/Simmons98.pdf#page=1",
  ],
} as const;
export type Reference = keyof typeof references;
export type OnlineSource = {
  title: string;
  url: string;
  retrievedAt: string;
  alternate?: boolean;
};
export type FactCheck =
  | { status: "supported"; claims: { text: string; reference: Reference }[] }
  | { status: "passage"; source: OnlineSource; excerpt: string }
  | { status: "unverified" };
export type Reply =
  | {
      source: "live";
      citation: OnlineSource;
      lesson: { explanation: string };
      about: string;
    }
  | {
      source: "reference";
      reference: Reference;
      verification?: FactCheck;
      lesson: Lesson;
      about?: string;
    }
  | {
      source: "generated";
      verification: FactCheck;
      lesson: { explanation: string };
      proof: string;
      goal?: string;
      teachingNote?: "inertia" | "roots";
      mode: StudyMode;
      about?: never;
    }
  | {
      source: "retrieval";
      lesson: Lesson;
      topic: string;
      title?: string;
      about?: string;
    }
  | { source: "library" | "math"; lesson: Lesson; about?: string }
  | { source: "model"; lesson: Lesson; verification: FactCheck; about?: never }
  | { source: "unconfirmed"; retry?: true }
  | {
      source:
        "privacy" | "safety" | "support" | "unavailable" | "unknown" | "busy";
    };

export const level = (grade: number) =>
  grade <= 3 ? 0 : grade <= 6 ? 1 : grade <= 9 ? 2 : 3;

// Keep student examples independent of family orders, identities and school lists.
export const starters = [
  [
    ["Why is the sky blue?", "आसमान नीला क्यों है?"],
    ["How do I add 8 + 7?", "8 + 7 कैसे जोड़ें?"],
    ["What is a noun?", "संज्ञा क्या है?"],
  ],
  [
    ["How do plants make food?", "पौधे अपना भोजन कैसे बनाते हैं?"],
    ["What is 1/2 + 1/4?", "1/2 + 1/4 कितना है?"],
    ["Why does the Moon change shape?", "चाँद का आकार क्यों बदलता है?"],
  ],
  [
    [
      "Why do we see lightning before thunder?",
      "बिजली की चमक पहले क्यों दिखती है और गरज बाद में क्यों सुनाई देती है?",
    ],
    ["Solve 3x + 5 = 20", "3x + 5 = 20 हल करो"],
    ["Why do we have seasons?", "ऋतुएँ क्यों बदलती हैं?"],
  ],
  [
    ["How does a solar cell work?", "सौर सेल कैसे काम करता है?"],
    ["What does a derivative mean?", "अवकलज का क्या अर्थ है?"],
    ["How does inflation affect us?", "महँगाई का हम पर क्या असर होता है?"],
  ],
] as const;

export const localModel = "multilingual-e5-small";
export const aiExamples = [
  ["How is a shadow made?", "परछाई क्यों बनती है?"],
  ["What is an echo?", "आवाज़ क्यों गूँजती है?"],
  ["How does a rainbow form?", "इंद्रधनुष कैसे बनता है?"],
  ["What is Ohm’s law?", "ओम का नियम समझाओ।"],
] as const;

export const generativeModel = "gemma-4-e2b";
export const modelNames = {
  "gemma-4-e2b": "Gemma 4 E2B",
  "qwen3.5-2b": "Qwen3.5",
} as const;
export type GenerativeModel = keyof typeof modelNames;
export function isGenerative(model: string): model is GenerativeModel {
  return Object.hasOwn(modelNames, model);
}
export const curious = [
  ["Why do cats have whiskers?", "बिल्ली की मूँछें किस काम आती हैं?"],
  ["Why does ice float on water?", "बर्फ पानी पर क्यों तैरती है?"],
  ["How do bats find insects in the dark?", "चमगादड़ अँधेरे में कीड़े कैसे ढूँढते हैं?"],
  ["Why does a satellite stay in orbit?", "उपग्रह पृथ्वी की परिक्रमा कैसे करते हैं?"],
] as const;
