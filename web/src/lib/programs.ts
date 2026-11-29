// Degree requirements, written from the Notre Dame undergraduate catalog.
// Each rule says which courses can satisfy it. The audit (audit.ts) matches a
// student's courses to these rules; code decides, never the AI.
//
// When a rule can't be checked exactly (e.g. "approved by the Director of
// Undergraduate Studies"), it carries a `note` shown to the student.

export interface CourseFilter {
  codes?: string[]; // any of these exact courses
  subjects?: string[];
  levels?: number[]; // first digit of the course number
  numberPattern?: string; // regex on the 5-digit number, e.g. "^(33|43)"
  attributes?: string[]; // any of these core/attribute codes
  titleIncludes?: string[]; // match by catalog title (when the course code isn't published)
  excludeCodes?: string[];
  minCredits?: number;
}

export interface Rule {
  id: string;
  label: string;
  count: number; // how many different courses
  filter: CourseFilter;
  /** May reuse courses already counted for another rule in the same program. */
  shareable?: boolean;
  note?: string;
  /** Written only in words in the catalog; shown, but PathFinder can't check it. */
  manual?: boolean;
}

export interface Program {
  id: string;
  name: string;
  kind: "major" | "minor" | "core";
  source: string;
  rules: Rule[];
  notes?: string[];
}

const ECON_PRINCIPLES = ["ECON 10010", "ECON 10011", "ECON 10091", "ECON 20010", "ECON 20011"];
const ECON_MACRO = ["ECON 10020", "ECON 10092", "ECON 20020"];
const ECON_CORE = ["ECON 30010", "ECON 30020", "ECON 30340", "ECON 30330", "ECON 30341", "ECON 30331"];
// Catalog: ECON 30000 "does not count towards major elective credit"
const ECON_NOT_ELECTIVE = [...ECON_CORE, "ECON 30000"];

export const PROGRAMS: Program[] = [
  {
    id: "econ",
    name: "Economics (Major)",
    kind: "major",
    source: "https://catalog.nd.edu/undergraduate/arts-letters/economics/economics-ba/",
    rules: [
      { id: "calc", label: "Calculus (MATH 10360 or equivalent)", count: 1,
        filter: { codes: ["MATH 10360", "MATH 10560", "MATH 10860", "MATH 14360", "MATH 10460", "MATH 10260", "MATH 10092"] } },
      { id: "micro", label: "Principles of Microeconomics", count: 1, filter: { codes: ECON_PRINCIPLES } },
      { id: "macro", label: "Principles of Macroeconomics", count: 1, filter: { codes: ECON_MACRO } },
      { id: "int-micro", label: "Intermediate Micro (ECON 30010)", count: 1, filter: { codes: ["ECON 30010"] } },
      { id: "int-macro", label: "Intermediate Macro (ECON 30020)", count: 1, filter: { codes: ["ECON 30020"] } },
      { id: "stats", label: "Statistics for Economics (ECON 30340)", count: 1, filter: { codes: ["ECON 30340", "ECON 30330"] } },
      { id: "metrics", label: "Econometrics (ECON 30341)", count: 1, filter: { codes: ["ECON 30341", "ECON 30331"] } },
      { id: "electives", label: "Economics electives (3xxxx/4xxxx)", count: 4,
        filter: { subjects: ["ECON"], levels: [3, 4], excludeCodes: ECON_NOT_ELECTIVE },
        note: "Together with the four core courses, at least 26 credits at the 3xxxx/4xxxx level." },
      { id: "senior", label: "Two senior-level (4xxxx) Economics courses", count: 2, shareable: true,
        filter: { subjects: ["ECON"], levels: [4] },
        note: "Must have Intermediate Theory or Econometrics as a prerequisite." },
      { id: "writing", label: "Writing-intensive Economics seminar (33xxx/43xxx)", count: 1, shareable: true,
        filter: { subjects: ["ECON"], numberPattern: "^(33|43)" },
        note: "A special studies course or senior honors thesis can also count; check with the department." },
    ],
  },
  {
    id: "fin",
    name: "Finance (Major)",
    kind: "major",
    source: "https://catalog.nd.edu/undergraduate/business/finance/finance-bba/",
    notes: ["This covers the Finance major only. Mendoza's other BBA requirements (business core, broadening courses) aren't checked yet."],
    rules: [
      { id: "foundations", label: "Foundations of Finance (C or higher)", count: 1,
        filter: { codes: ["FIN 20150", "FIN 24150", "BAAL 20150", "BAEG 20150", "BASC 20150"] } },
      { id: "acct", label: "Corporate Financial Reporting (ACCT 30100)", count: 1,
        filter: { codes: ["ACCT 30100", "ACCT 30110"] },
        note: "ACCT 30110 counts only together with ACCT 30120." },
      { id: "corp", label: "Corporate Finance (FIN 30400)", count: 1, filter: { codes: ["FIN 30400", "FIN 30402"] } },
      { id: "invest", label: "Investment Theory (FIN 30600)", count: 1, filter: { codes: ["FIN 30600", "FIN 34600"] } },
      { id: "electives", label: "Finance electives (40000-level, 12 credits)", count: 4,
        filter: { subjects: ["FIN"], levels: [4] } },
    ],
  },
  {
    id: "ftt-film",
    name: "Film, Television and Theatre (Major), Film concentration",
    kind: "major",
    source: "https://catalog.nd.edu/undergraduate/arts-letters/film-television-theatre/film-television-theatre-ba/",
    rules: [
      { id: "basics", label: "Basics of Film and Television", count: 1, filter: { codes: ["FTT 10101", "FTT 20101", "FTT 20102"] } },
      { id: "gc1", label: "Global Cinema I", count: 1, filter: { codes: ["FTT 30201"], titleIncludes: ["Global Cinema I"] } },
      { id: "gc2", label: "Global Cinema II", count: 1, filter: { codes: ["FTT 30202"], titleIncludes: ["Global Cinema II"] } },
      { id: "critical", label: "Critical Approaches to Screen Cultures", count: 1,
        filter: { titleIncludes: ["Critical Approaches to Screen"] } },
      { id: "electives", label: "FTT electives", count: 6, filter: { subjects: ["FTT"], levels: [2, 3, 4], minCredits: 2.5 },
        note: "Internships don't count as upper-level courses." },
      { id: "senior", label: "Three electives at the 40000 level", count: 3, shareable: true,
        filter: { subjects: ["FTT"], levels: [4], minCredits: 2.5 } },
    ],
    notes: ["One elective must carry the International/Identity attribute; PathFinder can't check that one yet."],
  },
  {
    id: "ftt-tv",
    name: "Film, Television and Theatre (Major), Television concentration",
    kind: "major",
    source: "https://catalog.nd.edu/undergraduate/arts-letters/film-television-theatre/film-television-theatre-ba/",
    rules: [
      { id: "basics", label: "Basics of Film and Television", count: 1, filter: { codes: ["FTT 10101", "FTT 20101", "FTT 20102"] } },
      { id: "tv1", label: "History of Television I", count: 1, filter: { codes: ["FTT 30461"], titleIncludes: ["History of Television"] } },
      { id: "tv2", label: "History of Television II", count: 1, filter: { codes: ["FTT 30462"], titleIncludes: ["History of Television II"] } },
      { id: "critical", label: "Critical Approaches to Television", count: 1,
        filter: { titleIncludes: ["Critical Approaches to Television"] } },
      { id: "electives", label: "FTT electives", count: 6, filter: { subjects: ["FTT"], levels: [2, 3, 4], minCredits: 2.5 } },
      { id: "senior", label: "Three electives at the 40000 level", count: 3, shareable: true,
        filter: { subjects: ["FTT"], levels: [4], minCredits: 2.5 } },
    ],
    notes: ["One elective must carry the International/Identity attribute; PathFinder can't check that one yet."],
  },
  {
    id: "cdt",
    name: "Computing & Digital Technologies (Minor)",
    kind: "minor",
    source: "https://catalog.nd.edu/undergraduate/arts-letters/tech-digital-studies-pgrm/computing-digital-technologies-minor/",
    rules: [
      { id: "eoc1", label: "Elements of Computing I", count: 1, filter: { codes: ["CDT 30010", "CSE 10101", "CSE 14101"] } },
      { id: "eoc2", label: "Elements of Computing II", count: 1, filter: { codes: ["CDT 30020", "CDT 34020"] } },
      { id: "prof", label: "Technology as a Profession (1 credit)", count: 1,
        filter: { titleIncludes: ["Technology as a Profession"] } },
      { id: "electives", label: "CDT electives", count: 3,
        filter: { subjects: ["CDT"], minCredits: 2.5, excludeCodes: ["CDT 30010", "CDT 30020", "CDT 34020"] },
        note: "At least two must have a computational/digital focus; check the CDT course list." },
    ],
  },
  {
    id: "core",
    name: "University Core",
    kind: "core",
    source: "https://catalog.nd.edu/undergraduate/general-information/university-requirements/",
    rules: [
      { id: "wrrh", label: "Writing and Rhetoric (or a writing-intensive course with AP credit)", count: 1,
        filter: { codes: ["WR 13100"], attributes: ["WRRH"] } },
      { id: "usem", label: "University Seminar", count: 1, shareable: true,
        filter: { attributes: ["USEM"] } },
      { id: "moreau", label: "Moreau First-Year Seminar", count: 1, filter: { codes: ["FYS 10101"], subjects: ["FYS"] } },
      { id: "ft", label: "Foundational Theology", count: 1, filter: { attributes: ["WKFT"] } },
      { id: "dt", label: "Developmental Theology", count: 1, filter: { attributes: ["WKDT"] } },
      { id: "fp", label: "Introductory Philosophy", count: 1, filter: { attributes: ["WKFP"] } },
      { id: "sp", label: "Second Philosophy or Catholicism & the Disciplines", count: 1, filter: { attributes: ["WKSP", "WKCD"] } },
      { id: "qr", label: "Quantitative Reasoning", count: 1, filter: { attributes: ["WKQR"] } },
      { id: "st", label: "Science & Technology", count: 1, filter: { attributes: ["WKST"] } },
      { id: "qrst", label: "Another Quantitative Reasoning or Science & Technology", count: 1, filter: { attributes: ["WKQR", "WKST"] } },
      { id: "al", label: "Art & Literature or Advanced Language & Culture", count: 1, filter: { attributes: ["WKAL", "WKLC"] } },
      { id: "hiss", label: "History or Social Science", count: 1, filter: { attributes: ["WKHI", "WKSS"] } },
      { id: "in", label: "Integration (or another Art/Lit, Language, History or Social Science)", count: 1,
        filter: { attributes: ["WKIN", "WKAL", "WKLC", "WKHI", "WKSS"] } },
    ],
    notes: [
      "Core courses can also count toward your major or minor.",
      "Courses must be letter-graded to count for the core.",
    ],
  },
];

export const programById = (id: string) => PROGRAMS.find((p) => p.id === id);
