#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
12月27日 广州线下AI实战训练营 - 03 抖音爆款搜索、低粉爆款榜与口播转写脚本（对齐 ai.doysin.com）
注意：Doysin 社交数据路径直接以 /douyin/ 开头，不带 /v1！
用法：
  搜同行：python fetch_douyin.py search --keyword "服装工厂" --sort most_liked --publish-time one_week
  扒口播：python fetch_douyin.py transcript --url "https://www.douyin.com/video/1234567890123456789"
  低粉榜：python fetch_douyin.py low-fan --keyword "美食" --time-window 1d
"""
import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path


def load_config():
    here = Path(__file__).resolve().parent
    for p in (here.parent / "config.json", here.parents[1] / "config.json", Path.cwd() / "config.json"):
        if p.exists():
            return json.loads(p.read_text(encoding="utf-8"))
    return {"social_base_url": "https://ai.doysin.com", "api_key": os.environ.get("DOYSIN_API_KEY", "")}


def call_dy(path, params, cfg):
    base = str(cfg.get("social_base_url", "https://ai.doysin.com")).rstrip("/")
    api_key = str(cfg.get("api_key", "")).strip()
    if not api_key or "在这里填入" in api_key or "YOUR_" in api_key:
        print("[ERROR] 请先在 config.json 中填入 ai.doysin.com 的 api_key。")
        sys.exit(1)
    url = f"{base}{path}"
    req = urllib.request.Request(
        url,
        data=json.dumps({"params": params}, ensure_ascii=False).encode("utf-8"),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        print(f"[ERROR] HTTP {e.code}: {e.read().decode('utf-8', errors='ignore')[:300]}")
        sys.exit(1)


def main():
    ap = argparse.ArgumentParser(description="Doysin 抖音爆款搜索、低粉爆款榜与口播转写")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_search = sub.add_parser("search", help="搜索抖音同行爆款（¥0.09/页）")
    p_search.add_argument("--keyword", required=True)
    p_search.add_argument("--sort", default="most_liked", choices=["relevance", "newest", "most_liked"])
    p_search.add_argument("--publish-time", default="one_week", choices=["unlimited", "one_day", "one_week", "half_year"])

    p_tr = sub.add_parser("transcript", help="一键提取抖音视频口播逐字稿（¥0.055/次）")
    p_tr.add_argument("--url", required=True, help="标准 https://www.douyin.com/video/<数字ID> 链接")

    p_lf = sub.add_parser("low-fan", help="拉取抖音低粉爆款榜（¥0.055/页）")
    p_lf.add_argument("--keyword", default="")
    p_lf.add_argument("--time-window", default="1d", choices=["1h", "1d", "3d", "7d"])

    args = ap.parse_args()
    cfg = load_config()

    if args.cmd == "search":
        res = call_dy(
            "/douyin/search",
            {"keyword": args.keyword, "sort": args.sort, "publish_time": args.publish_time},
            cfg,
        )
    elif args.cmd == "transcript":
        res = call_dy("/douyin/transcript", {"url": args.url}, cfg)
    else:
        params = {"time_window": args.time_window}
        if args.keyword:
            params["keyword"] = args.keyword
        res = call_dy("/douyin/billboard-low-fan-explosion", params, cfg)

    print(json.dumps(res.get("results", res), ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
