// Prerequisites: NOVO's "Catalog Prerequisites" text turned into and/or rules of course codes,
// and a check against what a student has taken. Silent by design: a class is only left out when the
// student's own course history shows a prerequisite is clearly missing. Anything PathFinder can't
// check (placement tests, unfamiliar departments) counts as met.

// NOVO writes department names; course codes use the subject code
const SUBJECT_CODES: Record<string, string> = {
  Accountancy: "ACCT",
  "Accounting (MATG)": "ACTG",
  "Aerospace and Mechanical Engr.": "AME",
  "American Studies": "AMST",
  Anthropology: "ANTH",
  "Applied & Comp Math and Stats": "ACMS",
  "Arabic Language and Literature": "MEAR",
  Architecture: "ARCH",
  "Art Studio": "ARST",
  "Arts and Letters - Honors": "ALHN",
  "Arts and Letters Sheedy Family": "ALSF",
  "Asian Studies": "ASIA",
  "Biological Sciences": "BIOS",
  "Business Administration - A&L": "BAAL",
  "Business Administration - EG": "BAEG",
  "Business Administration - SC": "BASC",
  "Business Administration - UG": "BAUG",
  "Business Ethics and Society": "BES",
  "Chemical & Biomolecular Engr.": "CBE",
  "Chemistry and Biochemistry": "CHEM",
  Chinese: "EALC",
  "Civil Engineering": "CE",
  "Computer Science and Engr.": "CSE",
  "Computing & Digtl Technologies": "CDT",
  Design: "DESN",
  "Digital Marketing (MDMK)": "MDMK",
  Economics: "ECON",
  "Electrical Engineering": "EE",
  "Energy Studies": "ENER",
  "Engineering (Non-Departmental)": "EG",
  English: "ENGL",
  "Film, Television, and Theatre": "FTT",
  Finance: "FIN",
  French: "ROFR",
  "Gender Studies": "GSC",
  German: "GE",
  "Global Affairs": "GLAF",
  "Greek Language and Literature": "CLGR",
  "IT, Analytics and Operations": "ITAO",
  "Inst. for Int'l Peace Studies": "IIPS",
  "Irish Language and Literature": "IRLL",
  "Irish Studies": "IRST",
  Italian: "ROIT",
  Japanese: "EALJ",
  "Journalism, Ethics & Democracy": "JED",
  "Keough School - Global Affairs": "KSGA",
  Korean: "EALK",
  "Latin Language and Literature": "CLLA",
  "Latino Studies": "ILS",
  "Management & Organization": "MGTO",
  Marketing: "MARK",
  Mathematics: "MATH",
  "Medieval Institute": "MI",
  "Military Science (Army ROTC)": "MSL",
  Music: "MUS",
  "Neuroscience and Behavior": "NSBH",
  Philosophy: "PHIL",
  Physics: "PHYS",
  Portuguese: "ROPO",
  "Program of Liberal Studies": "PLS",
  Psychology: "PSY",
  "Real Estate": "RE",
  "Romance Lang & Lit": "LLRO",
  Russian: "RU",
  "Science (Non-departmental)": "SC",
  "Science Preprofessional": "SCPP",
  Sociology: "SOC",
  Spanish: "ROSP",
  Sustainability: "SUS",
  Theology: "THEO",
};

/** A prerequisite rule: a course code, or "all of" / "any of" smaller rules. null = can't be checked. */
export type Prereq = string | { all: Prereq[] } | { any: Prereq[] } | null;

const HEADER = new Set(["Catalog Prerequisites", "And/Or", "Test", "Score", "Subject", "Course Number", "Level", "Grade"]);

/** NOVO's line-by-line prerequisite text -> a rule, or null when there's nothing (checkable) to require. */
export function parsePrereqs(text: string | undefined): Prereq {
  if (!text || /No prerequisite information/i.test(text)) return null;
  const tokens = text.split("\n").map((t) => t.trim()).filter((t) => t && !HEADER.has(t));
  // Turn "Physics / 10310" pairs into terms; everything else is a bracket or and/or
  type Tok = { term: Prereq } | { op: "and" | "or" } | { paren: "(" | ")" };
  const toks: Tok[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === "(" || t === ")") toks.push({ paren: t });
    else if (t === "And" || t === "Or") toks.push({ op: t === "And" ? "and" : "or" });
    else {
      // A department + course number, or something else (a placement test and its score): unknown
      const next = tokens[i + 1];
      const hasNumber = next !== undefined && /^\d{5}$/.test(next);
      const code = SUBJECT_CODES[t];
      toks.push({ term: hasNumber && code ? `${code} ${next}` : null });
      if (next !== undefined && /^[\dA-Z+-]{1,6}$/.test(next) && !["And", "Or"].includes(next)) i++; // skip the number/score
    }
  }
  let pos = 0;
  // Grammar: expr = andExpr ("or" andExpr)*; andExpr = atom ("and" atom)*  (and binds tighter, as in PATH)
  function atom(): Prereq {
    const t = toks[pos];
    if (!t) return null;
    if ("paren" in t && t.paren === "(") {
      pos++;
      const e = expr();
      if (toks[pos] && "paren" in toks[pos]) pos++;
      return e;
    }
    pos++;
    return "term" in t ? t.term : null;
  }
  function andExpr(): Prereq {
    const parts = [atom()];
    while (toks[pos] && "op" in toks[pos] && (toks[pos] as { op: string }).op === "and") {
      pos++;
      parts.push(atom());
    }
    return parts.length === 1 ? parts[0] : { all: parts };
  }
  function expr(): Prereq {
    const parts = [andExpr()];
    while (toks[pos] && "op" in toks[pos] && (toks[pos] as { op: string }).op === "or") {
      pos++;
      parts.push(andExpr());
    }
    return parts.length === 1 ? parts[0] : { any: parts };
  }
  try {
    return simplify(expr());
  } catch {
    return null;
  }
}

/** Drop what can't be checked: an unknown "any of" option makes the whole choice met; unknown "all of" parts are ignored. */
function simplify(p: Prereq): Prereq {
  if (p === null || typeof p === "string") return p;
  if ("any" in p) {
    const parts = p.any.map(simplify);
    if (parts.some((x) => x === null)) return null;
    return parts.length === 1 ? parts[0] : { any: parts };
  }
  const parts = p.all.map(simplify).filter((x): x is Exclude<Prereq, null> => x !== null);
  if (!parts.length) return null;
  return parts.length === 1 ? parts[0] : { all: parts };
}

/** True unless the student's history clearly lacks a prerequisite. `has` answers "has taken or is taking this course". */
export function prereqsMet(p: Prereq, has: (code: string) => boolean): boolean {
  if (p === null) return true;
  if (typeof p === "string") return has(p);
  if ("any" in p) return p.any.some((x) => prereqsMet(x, has));
  return p.all.every((x) => prereqsMet(x, has));
}
