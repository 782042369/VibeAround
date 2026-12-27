#!/usr/bin/env python3
"""Offline stdlib unittest suite for bundled Codex skill scripts."""

import importlib.util
import io
import json
import os
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

REPO_ROOT = Path(__file__).resolve().parents[1]
SKILLS_ROOT = REPO_ROOT / "src" / "resources" / "codex-skills"


def _ensure_optional_stubs():
    if "requests" not in sys.modules:
        req = types.ModuleType("requests")
        req.RequestException = type("RequestException", (Exception,), {})
        req.post = lambda *a, **kw: None
        req.get = lambda *a, **kw: None
        sys.modules["requests"] = req
    if "PIL" not in sys.modules:
        pil = types.ModuleType("PIL")
        pil.Image = types.SimpleNamespace(open=lambda *a, **kw: None)
        pil.ImageOps = types.SimpleNamespace(exif_transpose=lambda im: im)
        sys.modules["PIL"] = pil


def _load_module(name: str, path: Path):
    _ensure_optional_stubs()
    spec = importlib.util.spec_from_file_location(name, str(path))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class DualDirectorTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = _load_module(
            "dual_director",
            SKILLS_ROOT / "ai-digital-human-director" / "scripts" / "dual_director.py",
        )

    def test_split_keeps_short_and_splits_long_lines(self):
        short = self.mod.split("你好世界。", 3.8)
        self.assertEqual(short, ["你好世界。"])
        long_text = "今天我们来聊聊如何做好产品宣传，" * 12
        parts = self.mod.split(long_text, 3.8)
        self.assertGreater(len(parts), 1)
        limit = int(3.8 * 26)
        for p in parts:
            self.assertLessEqual(len(self.mod.norm(p)), limit)

    def test_audit_statuses(self):
        self.assertEqual(self.mod.audit("大家好我是老板", "大家好我是老板")["状态"], "通过")
        self.assertEqual(
            self.mod.audit("大家好我是老板", "大家好我是老版")["状态"], "待复听"
        )
        # Voice leak must block
        self.assertEqual(
            self.mod.audit("全新文案内容在这里", "全新文案原视频口播开场在这里", voice="原视频口播开场")["状态"],
            "拦截",
        )
        # Prefix mismatch must block
        self.assertEqual(
            self.mod.audit("产品卖点很清晰", "完蛋卖点很清晰")["状态"], "拦截"
        )
        # Low similarity ratio must block
        self.assertEqual(
            self.mod.audit("一二三四五六七八九十", "一二三完全不同的内容")["状态"], "拦截"
        )

    def test_payload_uses_video_and_voice_refs(self):
        plan = {
            "ratio": "9:16",
            "direction": "自然微笑。",
            "parts": [{"text": "你好", "seconds": 5}],
        }
        p = self.mod.payload(plan, 0, ["https://example.com/v.mp4", "https://example.com/a.mp3"])
        self.assertEqual(p["model"], "sdj-2.0-mini")
        self.assertEqual(p["resolution"], "720p")
        self.assertEqual(p["referenceVideos"], ["https://example.com/v.mp4"])
        self.assertEqual(p["referenceAudios"], ["https://example.com/a.mp3"])
        self.assertTrue(p["generate_audio"])

    def test_resolve_key_precedence(self):
        with tempfile.TemporaryDirectory() as td:
            key_file = Path(td) / "k.txt"
            key_file.write_text("sk-from-file\n", encoding="utf-8")
            with mock.patch.dict(os.environ, {"DOYSIN_API_KEY": "sk-from-env"}):
                with mock.patch.object(self.mod, "load_skill_cfg", return_value={"api_key": "sk-from-cfg"}):
                    self.assertEqual(self.mod.resolve_key(key_file), "sk-from-file")
                    self.assertEqual(self.mod.resolve_key(None), "sk-from-env")
            with mock.patch.dict(os.environ, {}, clear=True):
                with mock.patch.object(self.mod, "load_skill_cfg", return_value={"api_key": "sk-from-cfg"}):
                    self.assertEqual(self.mod.resolve_key(None), "sk-from-cfg")


class PromoVideoTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = _load_module(
            "generate_promo_video",
            SKILLS_ROOT / "product-tvc-promo-video" / "scripts" / "generate_promo_video.py",
        )
        cls.script_path = SKILLS_ROOT / "product-tvc-promo-video" / "scripts" / "generate_promo_video.py"

    def test_help_lists_core_flags(self):
        res = subprocess.run(
            [sys.executable, str(self.script_path), "--help"],
            capture_output=True,
            text=True,
        )
        self.assertEqual(res.returncode, 0)
        for flag in ("--topic", "--product-photo", "--storyboard"):
            self.assertIn(flag, res.stdout)

    def test_is_placeholder(self):
        self.assertTrue(self.mod.is_placeholder(""))
        self.assertTrue(self.mod.is_placeholder("YOUR_KEY"))
        self.assertTrue(self.mod.is_placeholder("在这里填入"))
        self.assertFalse(self.mod.is_placeholder("sk-real123456"))

    def test_download_file_omits_auth_when_no_key(self):
        captured = {}

        class DummyResp:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return b"ok"

        def fake_urlopen(req, timeout=0):
            captured["headers"] = dict(req.header_items())
            return DummyResp()

        with tempfile.TemporaryDirectory() as td:
            dest = Path(td) / "out.bin"
            with mock.patch.object(self.mod.urllib.request, "urlopen", side_effect=fake_urlopen):
                self.mod.download_file("https://cdn.example.com/file.mp4", dest, api_key=None)
            self.assertNotIn("Authorization", captured["headers"])
            self.assertEqual(dest.read_bytes(), b"ok")


class PortraitTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = _load_module(
            "generate_portrait",
            SKILLS_ROOT / "ai-senior-photographer" / "scripts" / "generate_portrait.py",
        )
        cls.script_path = SKILLS_ROOT / "ai-senior-photographer" / "scripts" / "generate_portrait.py"

    def test_help_lists_core_flags(self):
        res = subprocess.run(
            [sys.executable, str(self.script_path), "--help"],
            capture_output=True,
            text=True,
        )
        self.assertEqual(res.returncode, 0)
        for flag in ("--photo", "--prompt", "--count"):
            self.assertIn(flag, res.stdout)

    def test_placeholder_key_rejected(self):
        cfg = {"api_base_url": "https://ai.doysin.com/v1", "api_key": "", "image_model": "nano-banana-3"}
        with self.assertRaises(RuntimeError):
            self.mod.generate_one(1, cfg, "", "test", "/tmp", "demo", "1024x1536")


class FetchDouyinTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = _load_module(
            "fetch_douyin",
            SKILLS_ROOT / "video-smart-director-script" / "scripts" / "fetch_douyin.py",
        )
        cls.script_path = SKILLS_ROOT / "video-smart-director-script" / "scripts" / "fetch_douyin.py"

    def test_call_dy_uses_root_without_v1_and_rejects_empty_key(self):
        with self.assertRaises(SystemExit):
            self.mod.call_dy("/douyin/search", {"keyword": "test"}, {"social_base_url": "https://ai.doysin.com", "api_key": ""})

        captured = {}

        class DummyResp:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return b'{"results": []}'

        def fake_urlopen(req, timeout=0):
            captured["url"] = req.full_url
            return DummyResp()

        with mock.patch.object(self.mod.urllib.request, "urlopen", side_effect=fake_urlopen):
            self.mod.call_dy("/douyin/search", {"keyword": "demo"}, {"social_base_url": "https://ai.doysin.com", "api_key": "sk-12345678"})
        self.assertEqual(captured["url"], "https://ai.doysin.com/douyin/search")

    def test_help_lists_subcommands(self):
        res = subprocess.run([sys.executable, str(self.script_path), "--help"], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0)
        for cmd in ("search", "transcript", "low-fan"):
            self.assertIn(cmd, res.stdout)


class XhsServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.mod = _load_module(
            "xhs_server",
            SKILLS_ROOT / "xinghe-xhs-remix" / "scripts" / "server.py",
        )

    def test_creation_context_validation(self):
        self.assertEqual(self.mod.creation_context({})["mode"], "same")
        with self.assertRaises(self.mod.Fail):
            self.mod.creation_context({"creation_mode": "topic"})
        self.assertEqual(
            self.mod.creation_context({"creation_mode": "topic", "target": "新主题"})["target"],
            "新主题",
        )
        with self.assertRaises(self.mod.Fail):
            self.mod.creation_context({"creation_mode": "product", "target": "杯子", "facts": "纯钛"})
        ctx = self.mod.creation_context(
            {"creation_mode": "product", "target": "杯子", "facts": "纯钛", "product_images": ["data:image/jpeg;base64,aa"]}
        )
        self.assertEqual(ctx["mode"], "product")

    def test_picture_regex_guard(self):
        valid = "a" * 32 + ".png"
        self.assertEqual(self.mod.picture(Path("/tmp"), valid), Path("/tmp") / valid)
        with self.assertRaises(self.mod.Fail):
            self.mod.picture(Path("/tmp"), "../secret.png")

    def test_render_page_enforces_cover_first_and_no_concurrent_cover(self):
        with tempfile.TemporaryDirectory() as td:
            folder = Path(td)
            plan = {"job": "a" * 32, "title": "t", "text": "x", "style": "s", "pages": ["p0", "p1"], "files": ["", ""]}
            (folder / "plan.json").write_text(json.dumps(plan), encoding="utf-8")
            with self.assertRaisesRegex(self.mod.Fail, "请先生成封面"):
                self.mod.render_page(dict(plan), 1, folder)

            self.mod.active_pages.add(("a" * 32, 0))
            try:
                with self.assertRaisesRegex(self.mod.Fail, "封面与内页不能同时生成"):
                    self.mod.render_page(dict(plan), 1, folder)
            finally:
                self.mod.active_pages.discard(("a" * 32, 0))


if __name__ == "__main__":
    unittest.main()
