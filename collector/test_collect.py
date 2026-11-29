"""Offline tests for collect_novo.py (no network). Run: python3 -m unittest collector/test_collect.py"""
import json
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import collect_novo as c  # noqa: E402


def raw_section(crn, subject="ECON", number="40100", campus="Main", seats=10, attrs=("WKSS",)):
    return {
        "courseReferenceNumber": crn, "subject": subject, "courseNumber": number, "sequenceNumber": "01",
        "courseTitle": "Test &amp; Course", "creditHours": None, "creditHourLow": 3, "creditHourHigh": None,
        "scheduleTypeDescription": "Class", "instructionalMethodDescription": "In-Person", "partOfTerm": "1",
        "campusDescription": campus, "maximumEnrollment": 30, "enrollment": 30 - seats, "seatsAvailable": seats,
        "waitCount": 0, "waitCapacity": 0, "openSection": seats > 0, "crossList": None,
        "isSectionLinked": False, "linkIdentifier": None,
        "sectionAttributes": [{"code": a, "description": f"{a} - Core"} for a in attrs],
    }


def page(sections):
    return json.dumps({"success": True, "totalCount": len(sections), "data": sections})


class OfflineBuild(unittest.TestCase):
    def test_builds_from_saved_downloads_and_skips_abroad(self):
        with tempfile.TemporaryDirectory() as d:
            raw = Path(d) / "raw" / "202620"
            (raw / "search").mkdir(parents=True)
            (raw / "meetings").mkdir()
            (raw / "search" / "subject_ECON_0.txt").write_text(page([
                raw_section("1"), raw_section("2", campus="London, England (Fall/Spring)"),
            ]))
            (raw / "meetings" / "1.txt").write_text(json.dumps({"fmt": [{
                "meetingTime": {"monday": True, "wednesday": True, "beginTime": "1100", "endTime": "1215"},
                "faculty": [{"displayName": "Sirry, Mun&#39;im"}],
            }]}))
            out = Path(d) / "out.json"
            argv = ["x", "--from-cache", "--data-dir", d, "--out", str(out), "--subjects", "ECON", "--attributes"]
            with mock.patch.object(sys, "argv", argv), mock.patch("urllib.request.OpenerDirector.open", side_effect=AssertionError("network!")):
                c.main()
            data = json.loads(out.read_text())
            self.assertEqual([s["crn"] for s in data["sections"]], ["1"])
            s = data["sections"][0]
            self.assertEqual(s["meetings"][0]["days"], "MW")
            self.assertEqual(s["instructors"], ["Sirry, Mun'im"])
            self.assertEqual(s["title"], "Test & Course")
            self.assertEqual(s["campus"], "Main")


class FlaggedCodes(unittest.TestCase):
    def test_flags_by_title_variation_and_section_info_marker(self):
        sections = [
            {"code": "HIST 13184", "title": "Beloved Adversary"},
            {"code": "HIST 13184", "title": "Eastern Wisdom/Modern Life"},
            {"code": "ECON 40100", "title": "Test Course"},
            {"code": "ECON 40100", "title": "Test Course"},
            {"code": "FIN 40320", "title": "Management of Financial Institutions"},
        ]
        course_info = {
            "FIN 40320": {"description": "...Section information text: restricted to majors..."},
            "ECON 40100": {"description": "A normal course description."},
        }
        self.assertEqual(c.flagged_codes(sections, course_info), {"HIST 13184", "FIN 40320"})


class FlaggedDescriptions(unittest.TestCase):
    def test_fetches_a_separate_description_per_section_for_flagged_courses(self):
        with tempfile.TemporaryDirectory() as d:
            raw = Path(d) / "raw" / "202620"
            for kind in ("search", "meetings", "description", "restrictions", "prereqs"):
                (raw / kind).mkdir(parents=True)

            def section(crn, title):
                sec = raw_section(crn, subject="HIST", number="13184")
                sec["courseTitle"] = title
                return sec

            (raw / "search" / "subject_HIST_0.txt").write_text(page([
                section("1", "Beloved Adversary"), section("2", "Eastern Wisdom/Modern Life"),
            ]))
            for crn in ("1", "2"):
                (raw / "meetings" / f"{crn}.txt").write_text(json.dumps({"fmt": []}))
                (raw / "restrictions" / f"{crn}.txt").write_text("")
                (raw / "prereqs" / f"{crn}.txt").write_text("")
            (raw / "description" / "1.txt").write_text("<p>About great adversaries in history.</p>")
            (raw / "description" / "2.txt").write_text("<p>About Eastern philosophy today.</p>")

            out = Path(d) / "out.json"
            argv = ["x", "--from-cache", "--data-dir", d, "--out", str(out), "--subjects", "HIST", "--attributes"]
            with mock.patch.object(sys, "argv", argv), \
                    mock.patch("urllib.request.OpenerDirector.open", side_effect=AssertionError("network!")):
                c.main()
            data = json.loads(out.read_text())
            by_crn = {s["crn"]: s for s in data["sections"]}
            self.assertEqual(by_crn["1"]["description"], "About great adversaries in history.")
            self.assertEqual(by_crn["2"]["description"], "About Eastern philosophy today.")
            # The shared, course-level description is unchanged (still just the first section's)
            self.assertEqual(data["courses"]["HIST 13184"]["description"], "About great adversaries in history.")


class SeatsOnly(unittest.TestCase):
    def test_updates_only_seat_fields(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "sections_202620.json"
            out.write_text(json.dumps({"term": "202620", "collected_at": "2026-11-05T00:00:00+00:00", "sections": [
                {"crn": "1", "title": "Keep me", "seats_available": 10, "enrolled": 20, "capacity": 30,
                 "waitlist_count": 0, "waitlist_capacity": 0, "open": True, "meetings": [{"days": "MW"}]},
            ], "courses": {}}))
            fresh = page([raw_section("1", seats=2)])

            def fake_fetch(self, path, params=None, form=None):
                return fresh if "searchResults" in path else "{}"

            argv = ["x", "--seats-only", "--data-dir", d, "--subjects", "ECON", "--attributes"]
            with mock.patch.object(sys, "argv", argv), mock.patch.object(c.Client, "_fetch", fake_fetch), \
                    mock.patch.object(c, "DELAY_SECONDS", 0):
                c.main()
            data = json.loads(out.read_text())
            sec = data["sections"][0]
            self.assertEqual(sec["seats_available"], 2)
            self.assertEqual(sec["title"], "Keep me")
            self.assertEqual(sec["meetings"], [{"days": "MW"}])
            self.assertIn("seats_updated_at", data)


class Schedule(unittest.TestCase):
    def test_refresh_due_respects_windows(self):
        with tempfile.TemporaryDirectory() as d:
            now = datetime.now(timezone.utc)
            sched = Path(d) / "s.json"
            out = Path(d) / "o.json"
            out.write_text(json.dumps({"seats_updated_at": (now - timedelta(minutes=40)).isoformat()}))
            sched.write_text(json.dumps({"default_every_minutes": 1440, "windows": []}))
            self.assertFalse(c.refresh_due(sched, out))
            sched.write_text(json.dumps({"default_every_minutes": 1440, "windows": [{
                "start": (now - timedelta(days=1)).date().isoformat(),
                "end": (now + timedelta(days=1)).date().isoformat(),
                "every_minutes": 30,
            }]}))
            self.assertTrue(c.refresh_due(sched, out))


if __name__ == "__main__":
    unittest.main()


class RetryTest(unittest.TestCase):
    def _resp(self, status, body="ok"):
        r = mock.MagicMock()
        r.__enter__.return_value = r
        r.geturl.return_value = c.BASE + "/x"
        r.status = status
        r.read.return_value = body.encode()
        return r

    def _err(self, code):
        import io
        import urllib.error
        return urllib.error.HTTPError(c.BASE + "/x", code, "err", {}, io.BytesIO(b"bad"))

    def test_server_error_is_retried_then_succeeds(self):
        client = c.Client("202620", tempfile.mkdtemp())
        with mock.patch.object(c, "DELAY_SECONDS", 0), mock.patch.object(c, "SERVER_ERROR_WAITS", (0, 0)), \
                mock.patch.object(client.opener, "open", side_effect=[self._err(502), self._resp(200, "data")]):
            self.assertEqual(client._fetch("/x"), "data")

    def test_gives_up_after_retries(self):
        client = c.Client("202620", tempfile.mkdtemp())
        with mock.patch.object(c, "DELAY_SECONDS", 0), mock.patch.object(c, "SERVER_ERROR_WAITS", (0,)), \
                mock.patch.object(client.opener, "open", side_effect=[self._err(502), self._err(503)]):
            with self.assertRaises(c.Refused):
                client._fetch("/x")

    def test_block_is_never_retried(self):
        client = c.Client("202620", tempfile.mkdtemp())
        with mock.patch.object(c, "DELAY_SECONDS", 0), mock.patch.object(c, "SERVER_ERROR_WAITS", (0, 0)), \
                mock.patch.object(client.opener, "open", side_effect=[self._err(429), self._resp(200)]) as op:
            with self.assertRaises(c.Refused):
                client._fetch("/x")
            self.assertEqual(op.call_count, 1)


if __name__ == "__main__":
    unittest.main()
