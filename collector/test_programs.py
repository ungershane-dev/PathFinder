"""Tests for the major/minor requirements reader. Run: python3 -m unittest collector/test_programs.py"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from collect_programs import level_filter, parse_table, to_rules  # noqa: E402


def course(code, title, cls="even", lab=None):
    link = lambda c: f'<a href="/search/?P={c}" class="bubblelink code">{c.replace(" ", "&#160;")}</a>'
    code_html = link(code) + (f'<br/><span class="blockindent">&amp; {link(lab)}</span>' if lab else "")
    return f'<tr class="{cls}"><td class="codecol">{code_html}</td><td>{title}</td><td class="hourscol">3</td></tr>'


def comment(text, hours="", indent=False):
    c = "courselistcomment commentindent" if indent else "courselistcomment"
    return f'<tr class="even"><td colspan="2"><span class="{c}">{text}</span></td><td class="hourscol">{hours}</td></tr>'


def header(text, hours=""):
    return f'<tr class="even areaheader"><td colspan="2"><span class="courselistcomment areaheader">{text}</span></td><td class="hourscol">{hours}</td></tr>'


def rules(*rows, heading=""):
    return to_rules([{"heading": heading, "rows": parse_table("<tbody>" + "".join(rows) + "</tbody>")}])


class ReadsRequirements(unittest.TestCase):
    def test_required_course_with_lab_keeps_lecture_title(self):
        r = rules(course("PHYS 20210", "Physics for Life Sciences I<br/>and Physics for Life Sciences I Lab", lab="PHYS 21210"))
        self.assertEqual(r, [{"label": "Physics for Life Sciences I", "count": 1, "codes": ["PHYS 20210"]}])

    def test_or_row_adds_an_alternative(self):
        r = rules(course("MATH 10550", "Calculus I"), course("MATH 10850", "Honors Calculus I", cls="odd orclass"))
        self.assertEqual(r[0]["codes"], ["MATH 10550", "MATH 10850"])

    def test_select_n_of_the_following(self):
        r = rules(header("Core III: Evolution"), comment("Select two of the following:"),
                  course("BIOS 30341", "Evolution"), course("BIOS 30344", "Ecology"), course("BIOS 30350", "Genomics"))
        self.assertEqual(len(r), 1)
        self.assertEqual(r[0]["count"], 2)
        self.assertEqual(r[0]["codes"], ["BIOS 30341", "BIOS 30344", "BIOS 30350"])
        self.assertEqual(r[0]["group"], "Core III: Evolution")

    def test_level_rules_use_the_programs_department(self):
        r = rules(course("ARHI 40910", "Research Methods and Theories in Art History"),
                  comment("(taken Sophomore or Junior year)", indent=True),
                  comment("Three courses at the 30000-level or higher", "9"))
        self.assertEqual(r[0]["label"], "Research Methods and Theories in Art History")
        self.assertEqual(r[0]["note"], "(taken Sophomore or Junior year)")
        self.assertEqual(r[1]["subjects"], ["ARHI"])
        self.assertEqual(r[1]["levels"], [3, 4])
        self.assertEqual(r[1]["count"], 3)

    def test_words_only_rules_are_flagged(self):
        r = rules(course("ROFR 30310", "Introduction to French Literature"),
                  comment("One course approved by the Director of Undergraduate Studies", "3"))
        self.assertTrue(r[1]["manual"])

    def test_heading_with_nothing_under_it_is_shown_to_check(self):
        r = rules(header("Core I"), course("BIOS 10171", "Biology I"), header("Core II: Genetics", "3"), header("Core III: Evolution", "3"))
        self.assertEqual([x["label"] for x in r], ["Biology I", "Core II: Genetics", "Core III: Evolution"])
        self.assertTrue(r[1]["manual"])

    def test_concentration_lists_feed_the_choice_above_them(self):
        r = rules(comment("Each student must complete 4 courses from one concentration"),
                  header("Concentration Option 1: AI"), course("CSE 30124", "Intro AI"),
                  header("Concentration Option 2: Software"), course("CSE 40232", "Software Engineering"),
                  header("Total Hours"))
        self.assertEqual(len(r), 1)
        self.assertEqual(r[0]["count"], 4)
        self.assertEqual(r[0]["codes"], ["CSE 30124", "CSE 40232"])

    def test_credit_summary_tables_are_skipped(self):
        self.assertEqual(rules(header("Theology 6"), header("Free Electives 24")), [])

    def test_level_filter_reads_named_department(self):
        self.assertEqual(level_filter("CLLA 20000 and higher", None), {"subjects": ["CLLA"], "levels": [2, 3, 4]})
        self.assertIsNone(level_filter("Senior thesis", None))


if __name__ == "__main__":
    unittest.main()
