import unittest
from pathlib import Path

from fastapi.testclient import TestClient

from main import create_app


class LoginMediaEndpointTests(unittest.TestCase):
    def setUp(self):
        self.app = create_app()
        self.client_cm = TestClient(self.app)
        self.client = self.client_cm.__enter__()

    def tearDown(self):
        self.client_cm.__exit__(None, None, None)

    def test_01_list_login_videos_returns_all_five_ordered_mp4_clips(self):
        res = self.client.get("/api/v1/media/login-videos")
        self.assertEqual(res.status_code, 200)
        body = res.json()
        videos = body.get("videos", [])
        expected = [
            "134998-760679973_medium.mp4",
            "183315-870892242_medium.mp4",
            "328363_medium.mp4",
            "33079-395456642_medium.mp4",
            "59291-492700392_medium.mp4",
        ]
        self.assertEqual([v["filename"] for v in videos], expected)
        for item in videos:
            self.assertEqual(item["url"], f"/media/login-videos/{item['filename']}")

    def test_02_serve_login_video_supports_range_streaming_and_rejects_bad_paths(self):
        # Range request (essential for HTML5 <video> streaming/seeking)
        range_res = self.client.get(
            "/media/login-videos/134998-760679973_medium.mp4",
            headers={"Range": "bytes=0-1023"},
        )
        self.assertEqual(range_res.status_code, 206)
        self.assertEqual(range_res.headers.get("content-type"), "video/mp4")
        self.assertEqual(len(range_res.content), 1024)
        self.assertIn(b"ftyp", range_res.content[:32])

        # HEAD request works
        head_res = self.client.head("/media/login-videos/328363_medium.mp4")
        self.assertEqual(head_res.status_code, 200)
        self.assertEqual(head_res.headers.get("content-type"), "video/mp4")

        # Non-mp4 rejected
        bad_ext = self.client.get("/media/login-videos/secret.txt")
        self.assertEqual(bad_ext.status_code, 400)

        # Missing mp4 returns 404
        missing = self.client.get("/media/login-videos/does_not_exist.mp4")
        self.assertEqual(missing.status_code, 404)


if __name__ == "__main__":
    unittest.main()
