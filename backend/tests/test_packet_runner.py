import os
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from fastapi import HTTPException

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import packet_runner as pr


class PacketRunnerTests(unittest.TestCase):
    def setUp(self):
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        override = patch.object(pr, "DB_PATH", Path(self.temp.name) / "runner.sqlite3")
        override.start()
        self.addCleanup(override.stop)
        env = patch.dict(os.environ, {"CIC_PACKET_RUNNER_FULL_IP": ""})
        env.start()
        self.addCleanup(env.stop)

    def play(self, ip, score, seconds=600.0, start=1000.0):
        player = pr.player_key(ip)
        run_id = pr.start_run(player, now=start)
        return pr.submit_score(run_id, player, score, now=start + seconds)

    def test_board_keeps_five_unique_connections_and_replaces_lowest(self):
        for i, score in enumerate([10, 20, 30, 40, 50]):
            self.play(f"10.0.0.{i + 1}", score)
        result = self.play("10.0.0.9", 25)
        self.assertTrue(result["improved"])
        self.assertEqual(result["rank"], 4)
        scores = [row["score"] for row in pr.read_board()]
        self.assertEqual(scores, [50, 40, 30, 25, 20])

    def test_tie_does_not_replace_existing_holder(self):
        for i in range(5):
            self.play(f"10.0.0.{i + 1}", 10)
        result = self.play("10.0.0.9", 10)
        self.assertFalse(result["improved"])
        self.assertIsNone(result["rank"])

    def test_same_connection_keeps_only_its_best(self):
        self.play("10.0.0.1", 30)
        result = self.play("10.0.0.1", 12)
        self.assertFalse(result["improved"])
        self.assertEqual(result["rank"], 1)
        self.assertEqual([row["score"] for row in pr.read_board()], [30])

    def test_impossible_score_is_rejected(self):
        result = self.play("10.0.0.1", 500, seconds=10)
        self.assertFalse(result["accepted"])
        self.assertEqual(pr.read_board(), [])

    def test_run_scores_once_and_only_from_its_own_connection(self):
        player = pr.player_key("10.0.0.1")
        run_id = pr.start_run(player, now=0)
        with self.assertRaises(HTTPException):
            pr.submit_score(run_id, pr.player_key("10.0.0.2"), 1, now=60)
        pr.submit_score(run_id, player, 1, now=60)
        with self.assertRaises(HTTPException):
            pr.submit_score(run_id, player, 1, now=61)

    def test_runs_are_rate_limited_per_connection(self):
        player = pr.player_key("10.0.0.1")
        for i in range(pr.RUN_LIMIT_PER_PLAYER):
            pr.start_run(player, now=i)
        with self.assertRaises(HTTPException) as caught:
            pr.start_run(player, now=pr.RUN_LIMIT_PER_PLAYER)
        self.assertEqual(caught.exception.status_code, 429)
        pr.start_run(pr.player_key("10.0.0.2"), now=pr.RUN_LIMIT_PER_PLAYER)

    def test_addresses_are_grouped_and_masked(self):
        self.assertEqual(pr.player_key("::ffff:10.1.2.3"), "10.1.2.3")
        self.assertEqual(pr.player_key("2001:db8:1:2::5"), pr.player_key("2001:db8:1:2:ffff::9"))
        self.assertIsNone(pr.player_key("testclient"))
        self.assertEqual(pr.display_ip("10.1.2.3"), "10.1.*.3")
        self.assertEqual(pr.display_ip("2001:db8:1:2::/64"), "2001:db8:*:*/64")
        with patch.dict(os.environ, {"CIC_PACKET_RUNNER_FULL_IP": "1"}):
            self.assertEqual(pr.display_ip("10.1.2.3"), "10.1.2.3")

    def test_board_marks_the_viewer(self):
        self.play("10.0.0.1", 5)
        self.play("10.0.0.2", 7)
        board = pr.read_board(pr.player_key("10.0.0.1"))
        self.assertEqual([row["you"] for row in board], [False, True])


if __name__ == "__main__":
    unittest.main()
