import {
  area,
  countries,
  deadline,
  periodic,
  population,
  type Publisher,
} from "./publishers.ts";
import type { Question, Reply } from "./types.ts";

const fields = {
  capital: /\bcapital(?: city)?\b|राजधानी/iu,
  population:
    /\b(?:population|how many people live)\b|जनसंख्या|आबादी|कितने लोग रहते/iu,
  area: /\b(?:surface |total )?area\b|क्षेत्रफल/iu,
  number: /\batomic number\b|परमाणु (?:क्रमांक|संख्या)|परमाणुक्रमांक/iu,
  symbol:
    /\b(?:chemical |element )?symbol\b|(?:रासायनिक )?(?:प्रतीक|संकेत|चिह्न|चिन्ह)/iu,
  protons: /\b(?:how many |number of )?protons?\b|(?:कितने )?प्रोटॉन(?:ों)?/iu,
};
type Field = keyof typeof fields;
const keys = Object.keys(fields) as Field[];
const geographic = (field: Field) =>
  ["capital", "population", "area"].includes(field);
const clean = (s: string) => s.normalize("NFC").replace(/\s+/gu, " ").trim();
const fold = (s: string) => clean(s).toLowerCase();

function parse(raw: string) {
  let text = clean(raw)
    .replace(/[?!.।]+$/u, "")
    .trim();
  const matches = keys.filter((key) => fields[key].test(text));
  if (matches.length > 1) return;
  const field = matches[0] as Field | undefined;
  if (field) text = text.replace(fields[field], " ");
  else if (
    !/^(?:what about |how about |and |और |फिर )|का क्या|की क्या/iu.test(text)
  )
    return;
  text = clean(text)
    .replace(
      /^(?:(?:please|tell me|can you tell me|and|what about|how about|what['’]s|what is|what are|which is|what|is|the|of|in|does|how many|और|फिर|बताओ|मुझे|क्या|कितनी|कितना)(?: |$))+/iu,
      "",
    )
    .replace(
      /(?:['’]s| (?:का|के|की|में|कितना|कितनी|कितने|क्या|बताओ|बताइए|है|हैं|होते|होती|होता|have|has))+$/iu,
      "",
    );
  if (
    /^(?:its|it|that country|this country|that element|this element|उस|इस|उसका|इसका|उसकी|इसकी|उसके|इसके|उसमें|इसमें|उस देश|इस देश|इस तत्व|उस तत्व)$/iu.test(
      text,
    )
  )
    text = "";
  return { field, subject: clean(text) };
}

function request(q: Question) {
  // Keep geometry, algebra and other uses of "capital" in the lesson path.
  if (
    /\b(?:triangle|rectangle|circle|square|cube|sphere|radius|length|geometry|algebra|economics|investment|capital letters?)\b|त्रिभुज|आयत|वृत्त|वर्ग का|घन का|त्रिज्या|लंबाई/iu.test(
      q.question,
    )
  )
    return;
  const current = parse(q.question);
  if (!current) return;
  const previous = q.previous ? parse(q.previous) : undefined;
  const field = current.field ?? previous?.field;
  const subject = current.subject || previous?.subject;
  if (
    !field ||
    !subject ||
    (!current.subject &&
      previous?.field &&
      geographic(field) !== geographic(previous.field))
  )
    return;
  return { field, subject };
}

type Country = {
  id: string;
  iso2Code: string;
  name: string;
  capitalCity: string;
  region: { id: string };
};
const place = (lang: string, code: string) =>
  new Intl.DisplayNames(lang, { type: "region", fallback: "none" }).of(code);
const names: Record<string, string[]> = {
  IN: ["हिंदुस्तान", "भारतवर्ष", "इंडिया"],
  US: ["USA", "United States of America", "America", "अमेरिका"],
  GB: ["UK", "Britain", "ब्रिटेन"],
  JP: ["जापान"],
  CN: ["चीन"],
  PE: ["पेरु"],
  FR: ["फ्रांस"],
  DE: ["जर्मनी"],
};
const label = (word: unknown): word is string =>
  typeof word === "string" &&
  /^[\p{L}\p{M} .,'’()-]{1,85}$/u.test(word) &&
  /\p{L}/u.test(word);
function single<T>(values: T[]) {
  if (values.length !== 1) throw Error("No unique record");
  return values[0];
}
function rows(body: string): unknown[] {
  const [meta, items] = JSON.parse(body);
  if (meta?.pages !== 1 || !Array.isArray(items) || meta.total !== items.length)
    throw Error("Incomplete data");
  return items;
}

async function geography(
  q: Question,
  field: Field,
  name: string,
  read: Publisher,
  signal: AbortSignal,
) {
  const index = await read(countries, signal);
  const match = single(
    (rows(index.body) as Country[]).filter((c) => {
      if (
        !c?.region?.id ||
        c.region.id === "NA" ||
        !/^[A-Z]{2}$/.test(c.iso2Code) ||
        !/^[A-Z]{3}$/.test(c.id) ||
        !label(c.name)
      )
        return false;
      const code = c.iso2Code;
      return [
        c.name,
        place("en", code),
        place("hi", code),
        ...(names[code] ?? []),
      ].some((n) => n && fold(n) === fold(name));
    }),
  );
  const hi = q.lang === "hi",
    code = match.iso2Code;
  const country = place(q.lang, code) ?? match.name;
  if (field === "capital") {
    if (
      !label(match.capitalCity) ||
      /^(?:n\/?a|none|unknown)$/i.test(match.capitalCity)
    )
      throw Error("No capital");
    const city = match.capitalCity;
    return {
      explanation: hi
        ? "विश्व बैंक के अनुसार " + country + " की राजधानी " + city + " है।"
        : "The World Bank lists " +
          city +
          " as the capital of " +
          country +
          ".",
      citation: {
        title: "World Bank · " + match.name + " · Capital city",
        url:
          "https://api.worldbank.org/v2/country/" + match.id + "?format=json",
        retrievedAt: index.retrievedAt,
      },
    };
  }
  const people = field === "population";
  const indicator = people ? "SP.POP.TOTL" : "AG.SRF.TOTL.K2";
  const data = await read(people ? population : area, signal);
  type Measure = {
    indicator: { id: string };
    country: { id: string };
    countryiso3code: string;
    date: string;
    value: number;
  };
  const item = single(
    (rows(data.body) as Measure[]).filter(
      (x) =>
        x?.indicator?.id === indicator &&
        x.countryiso3code === match.id &&
        x.country?.id === code,
    ),
  );
  if (
    !/^(19|20)\d\d$/.test(item.date) ||
    Number(item.date) > new Date().getUTCFullYear() ||
    !Number.isFinite(item.value) ||
    item.value <= 0 ||
    (people && !Number.isSafeInteger(item.value))
  )
    throw Error("No observation");
  const amount = item.value.toLocaleString("en-IN", {
    maximumFractionDigits: 5,
  });
  return {
    explanation: hi
      ? item.date +
        " में " +
        country +
        (people ? " की जनसंख्या " : " का कुल क्षेत्रफल ") +
        amount +
        (people ? " थी।" : " वर्ग किलोमीटर था।")
      : "In " +
        item.date +
        ", " +
        country +
        (people ? " had a population of " : " had a surface area of ") +
        amount +
        (people ? "." : " km²."),
    citation: {
      title:
        "World Bank · " +
        (people ? "Population, total" : "Surface area (km²)") +
        " · " +
        match.name,
      url:
        "https://api.worldbank.org/v2/country/" +
        match.id +
        "/indicator/" +
        indicator +
        "?format=json&date=" +
        item.date,
      retrievedAt: data.retrievedAt,
    },
  };
}

// Local vocabulary maps names only. Values come exclusively from the live row.
const hindi: Record<string, string[]> = {
  Au: ["सोना", "सोने", "स्वर्ण", "गोल्ड"],
  Ag: ["चाँदी", "चांदी", "सिल्वर"],
  Fe: ["लोहा", "लोहे", "लौह", "आयरन"],
  Cu: ["ताँबा", "तांबा", "ताँबे", "तांबे", "कॉपर"],
  Al: ["एल्युमिनियम", "एल्यूमिनियम", "अलुमिनियम", "aluminium"],
  H: ["हाइड्रोजन"],
  O: ["ऑक्सीजन", "आक्सीजन"],
  N: ["नाइट्रोजन"],
  C: ["कार्बन"],
  Na: ["सोडियम"],
  K: ["पोटैशियम", "पोटेशियम"],
  Ca: ["कैल्शियम"],
  F: ["फ्लोरीन"],
  Cl: ["क्लोरीन"],
  Br: ["ब्रोमीन"],
  I: ["आयोडीन"],
  Li: ["लिथियम"],
  He: ["हीलियम"],
  B: ["बोरॉन"],
  Be: ["बेरिलियम"],
  Ne: ["नियॉन", "निऑन"],
  Mg: ["मैग्नीशियम"],
  Si: ["सिलिकॉन"],
  P: ["फॉस्फोरस"],
  S: ["सल्फर", "गंधक", "sulphur"],
  Ar: ["आर्गन"],
  Zn: ["जस्ता", "जस्ते", "जिंक"],
  Hg: ["पारा", "पारे", "मरकरी"],
  Pb: ["सीसा", "सीसे"],
  Pt: ["प्लैटिनम"],
  U: ["यूरेनियम"],
  Ni: ["निकेल", "निकल"],
  Co: ["कोबाल्ट"],
  Mn: ["मैंगनीज"],
  Cr: ["क्रोमियम"],
  Sn: ["टिन"],
  W: ["टंगस्टन"],
};
async function element(
  q: Question,
  field: Field,
  name: string,
  read: Publisher,
  signal: AbortSignal,
) {
  const data = await read(periodic, signal);
  const table = JSON.parse(data.body).Table;
  if (table.Columns.Column.slice(0, 3).join() !== "AtomicNumber,Symbol,Name")
    throw Error("Unknown table");
  const entries = table.Row.map(
    (row: { Cell: string[] }) => row.Cell,
  ) as string[][];
  const [number, symbol, english] = single(
    entries.filter(
      ([, s, n]) =>
        name === s ||
        [n, ...(hindi[s] ?? [])].some((a) => fold(a) === fold(name)),
    ),
  );
  if (
    !/^[A-Z][a-z]?$/.test(symbol) ||
    !/^[A-Z][a-z]{1,25}$/.test(english) ||
    !/^[1-9]\d{0,2}$/.test(number) ||
    Number(number) > 118 ||
    entries[Number(number) - 1]?.[1] !== symbol
  )
    throw Error("Bad element");
  const subject = hindi[symbol]?.[0] ?? english;
  const explanation =
    q.lang === "hi"
      ? subject +
        " (" +
        english +
        ") · " +
        (field === "symbol"
          ? "रासायनिक प्रतीक " + symbol
          : field === "number"
            ? "परमाणु क्रमांक " + number
            : "हर परमाणु के नाभिक में " + number + " प्रोटॉन होते हैं") +
        "।"
      : field === "symbol"
        ? "The chemical symbol for " +
          english.toLowerCase() +
          " is " +
          symbol +
          "."
        : field === "number"
          ? "The atomic number of " +
            english.toLowerCase() +
            " is " +
            number +
            "."
          : "Each atom of " +
            english.toLowerCase() +
            " has " +
            number +
            " proton" +
            (number === "1" ? "" : "s") +
            " in its nucleus. That count is its atomic number.";
  return {
    explanation,
    citation: {
      title:
        "NIH PubChem · " +
        english +
        " · " +
        (field === "symbol" ? "Symbol" : "Atomic number"),
      url: "https://pubchem.ncbi.nlm.nih.gov/element/" + number,
      retrievedAt: data.retrievedAt,
    },
  };
}

export async function liveFact(
  q: Question,
  read: Publisher,
  signal?: AbortSignal,
): Promise<Reply | undefined> {
  if (q.practice || (q.mode && q.mode !== "explain")) return;
  const target = request(q);
  if (!target) return;
  const { field, subject } = target;
  try {
    const { explanation, citation } = await (
      geographic(field) ? geography : element
    )(q, field, subject, read, deadline(signal));
    // Keep the effective subject AND the newest property for chained ellipses.
    const about =
      {
        area: "area",
        capital: "capital",
        population: "population",
        number: "atomic number",
        protons: "number of protons",
        symbol: "chemical symbol",
      }[field] +
      " of " +
      subject;
    return { source: "live", lesson: { explanation }, citation, about };
  } catch {
    return { source: "unconfirmed" };
  }
}
