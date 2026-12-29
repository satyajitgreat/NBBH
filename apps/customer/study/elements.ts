export const periodic =
  "https://pubchem.ncbi.nlm.nih.gov/rest/pug/periodictable/JSON";
export const ciaaw = "https://ciaaw.org/atomic-weights.htm";
export const nist =
  "https://physics.nist.gov/PhysRefData/XrayMassCoef/tab1.html";
export type ElementSource = typeof periodic | typeof ciaaw | typeof nist;
export type ElementTable = {
  provider: ElementSource;
  rows: [string, string, string][];
};

// A validation key for the three identity columns in atomic-number order.
// Reviewed against PubChem and CIAAW. Never used to answer an offline query.
export const identities = `
H:Hydrogen He:Helium Li:Lithium Be:Beryllium B:Boron C:Carbon N:Nitrogen
O:Oxygen F:Fluorine Ne:Neon Na:Sodium Mg:Magnesium Al:Aluminum Si:Silicon
P:Phosphorus S:Sulfur Cl:Chlorine Ar:Argon K:Potassium Ca:Calcium Sc:Scandium
Ti:Titanium V:Vanadium Cr:Chromium Mn:Manganese Fe:Iron Co:Cobalt Ni:Nickel
Cu:Copper Zn:Zinc Ga:Gallium Ge:Germanium As:Arsenic Se:Selenium Br:Bromine
Kr:Krypton Rb:Rubidium Sr:Strontium Y:Yttrium Zr:Zirconium Nb:Niobium Mo:Molybdenum
Tc:Technetium Ru:Ruthenium Rh:Rhodium Pd:Palladium Ag:Silver Cd:Cadmium In:Indium
Sn:Tin Sb:Antimony Te:Tellurium I:Iodine Xe:Xenon Cs:Cesium Ba:Barium
La:Lanthanum Ce:Cerium Pr:Praseodymium Nd:Neodymium Pm:Promethium Sm:Samarium Eu:Europium
Gd:Gadolinium Tb:Terbium Dy:Dysprosium Ho:Holmium Er:Erbium Tm:Thulium Yb:Ytterbium
Lu:Lutetium Hf:Hafnium Ta:Tantalum W:Tungsten Re:Rhenium Os:Osmium Ir:Iridium
Pt:Platinum Au:Gold Hg:Mercury Tl:Thallium Pb:Lead Bi:Bismuth Po:Polonium
At:Astatine Rn:Radon Fr:Francium Ra:Radium Ac:Actinium Th:Thorium Pa:Protactinium
U:Uranium Np:Neptunium Pu:Plutonium Am:Americium Cm:Curium Bk:Berkelium Cf:Californium
Es:Einsteinium Fm:Fermium Md:Mendelevium No:Nobelium Lr:Lawrencium Rf:Rutherfordium Db:Dubnium
Sg:Seaborgium Bh:Bohrium Hs:Hassium Mt:Meitnerium Ds:Darmstadtium Rg:Roentgenium Cn:Copernicium
Nh:Nihonium Fl:Flerovium Mc:Moscovium Lv:Livermorium Ts:Tennessine Og:Oganesson
`
  .trim()
  .split(/\s+/);

function htmlRows(body: string, source: typeof ciaaw | typeof nist) {
  const rows: string[][] = [];
  for (const row of body.split(/<tr\b[^>]*>/i).slice(1)) {
    const cells = Array.from(
      row.split(/<\/tr>/i, 1)[0].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi),
      (m) => m[1].trim(),
    );
    const [z, symbol] = cells;
    if (!/^\d+$/.test(z)) continue;
    // NIST puts a spacer spanning the entire table in the hydrogen row.
    const cell =
      cells[source === nist && z === "1" && cells[2] === "&nbsp;" ? 3 : 2] ??
      "";
    // Retain plain text only. Never use a publisher-supplied href.
    const name = cell.match(/^<a\s+[^>]*>([a-z]+)<\/a>$/i)?.[1] ?? cell;
    rows.push([
      z,
      symbol,
      source === nist && name === "Carbon, Graphite" ? "Carbon" : name,
    ]);
  }
  return rows;
}

function pubchemRows(body: string): string[][] {
  const table = JSON.parse(body)?.Table;
  if (
    !Array.isArray(table?.Row) ||
    !Array.isArray(table.Columns?.Column) ||
    table.Columns.Column.slice(0, 3).join() !== "AtomicNumber,Symbol,Name"
  )
    throw Error("Unknown periodic table schema");
  return table.Row.map((entry: { Cell: string[] }) => {
    if (!Array.isArray(entry?.Cell)) throw Error("Invalid periodic table row");
    return entry.Cell.slice(0, 3);
  });
}

export function parseElements(
  provider: ElementSource,
  body: string,
): ElementTable {
  const entries =
    provider === periodic ? pubchemRows(body) : htmlRows(body, provider);
  if (entries.length !== (provider === nist ? 92 : 118))
    throw Error("Incomplete periodic table");
  const rows = entries.map(
    ([number, symbol, name], i): [string, string, string] => {
      if (
        number !== String(i + 1) ||
        typeof symbol !== "string" ||
        typeof name !== "string" ||
        !/^[A-Za-z]+$/.test(name)
      )
        throw Error("Invalid element");
      const title = name[0].toUpperCase() + name.slice(1).toLowerCase();
      const english =
        title === "Aluminium"
          ? "Aluminum"
          : title === "Caesium"
            ? "Cesium"
            : title;
      if (identities[i] !== symbol + ":" + english)
        throw Error("Inconsistent element identity");
      return [number, symbol, english];
    },
  );
  return { provider, rows };
}

export function elementCitation(provider: ElementSource, number: string) {
  if (provider === periodic)
    return {
      publisher: "NIH PubChem",
      url: "https://pubchem.ncbi.nlm.nih.gov/element/" + number,
    };
  if (provider === ciaaw)
    return { publisher: "CIAAW · Standard atomic weights", url: ciaaw };
  return { publisher: "NIST · Table 1", url: nist };
}
