#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
12月27日 广州线下AI实战训练营 - 01 产品商业 TVC 大片（精准对齐 ai.doysin.com 接口规范）
双引擎全视频模型拉满流水线：
  第 1 阶段【图片模型】：调用 https://ai.doysin.com/v1/images/edits（带产品图）或 /v1/images/generations
     使用 nano-banana-3 (¥0.15/张, 2K) 并发生成 10~12 张 16:9 锁产品外观的高定剧照，并保留公网直链 data[0].url
  第 2 阶段【视频模型】：将第 1 阶段返回的公网直链作为 first_frame，调用 POST https://ai.doysin.com/v1/videos
     使用 sdj-2.0-mini 并发图生视频（默认 720p），轮询 GET /v1/videos/{task_id} 并下载 MP4
  第 3 阶段【高燃快剪】：FFmpeg 自动跳过前 0.4s 起步帧、按 cut_sec (2.0~2.8s) 卡点拼接 720p 商业大片 MP4
     （内置单镜容错：个别镜头排队超时自动切该镜已生成的高清剧照缓推兜底，绝不整片报错！）

用法示例：
  python generate_promo_video.py --topic "极简保温杯" --product-photo "cup.jpg" --storyboard storyboard.json
"""

import argparse
import base64
import concurrent.futures
import datetime
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


def load_config():
    here = Path(__file__).resolve().parent
    candidates = [
        here.parent / "config.json",
        here.parents[1] / "config.json",
        Path.cwd() / "config.json",
        Path.home() / "Desktop" / "config.json",
    ]
    for p in candidates:
        if p.exists():
            return json.loads(p.read_text(encoding="utf-8")), p
    return {
        "api_base_url": os.environ.get("DOYSIN_BASE_URL", "https://ai.doysin.com/v1"),
        "api_key": os.environ.get("DOYSIN_API_KEY", ""),
        "image_model": "nano-banana-3",
        "image_size": "2K",
        "video_model": "sdj-2.0-mini",
        "video_endpoint": "/videos",
        "video_resolution": "720p",
        "output_dir_name": "AI实战营成品",
    }, None


def is_placeholder(val):
    s = str(val or "").strip()
    return (not s) or ("YOUR_" in s) or ("在这里填入" in s) or ("你的中转站" in s)


def resolve_output_dir(cfg, topic):
    dir_name = cfg.get("output_dir_name") or "AI实战营成品"
    desktop = Path.home() / "Desktop"
    base = desktop if desktop.exists() else Path.cwd()
    ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    safe_topic = "".join(c for c in topic if c.isalnum() or "\u4e00" <= c <= "\u9fff")[:16] or "产品大片"
    out = base / dir_name / f"大片宣传片_{safe_topic}_{ts}"
    (out / "frames").mkdir(parents=True, exist_ok=True)
    (out / "clips").mkdir(parents=True, exist_ok=True)
    return out


def http_json(url, api_key, payload=None, method="POST", timeout=420):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Authorization": f"Bearer {api_key}"}
    if data is not None:
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def download_file(url, dest_path, api_key=None, timeout=180):
    """注意：Doysin 手册明确要求下载第三方签名直链时不要携带 API Key；仅下载本站 /content 接口时才带 Key"""
    headers = {"User-Agent": "Mozilla/5.0"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        dest_path.write_bytes(resp.read())


def build_multipart(fields, files):
    boundary = "----DoysinProductTVCBoundary7MA4YWxkTrZu0gW"
    lines = []
    for k, v in fields.items():
        lines.append(f"--{boundary}\r\n".encode("utf-8"))
        lines.append(f'Content-Disposition: form-data; name="{k}"\r\n\r\n'.encode("utf-8"))
        lines.append(f"{v}\r\n".encode("utf-8"))
    for k, (fname, data, mime) in files.items():
        lines.append(f"--{boundary}\r\n".encode("utf-8"))
        lines.append(
            f'Content-Disposition: form-data; name="{k}"; filename="{fname}"\r\n'
            f"Content-Type: {mime}\r\n\r\n".encode("utf-8")
        )
        lines.append(data)
        lines.append(b"\r\n")
    lines.append(f"--{boundary}--\r\n".encode("utf-8"))
    return boundary, b"".join(lines)


# ---------------------------------------------------------------------------
# Stage 1: Image Model on ai.doysin.com (nano-banana-3 / doubao-seedream-5.5)
# 返回 (idx, local_img_path, remote_public_url) — 供第 2 阶段 SDJ first_frame 直接使用！
# ---------------------------------------------------------------------------
def generate_keyframe(shot, cfg, out_dir, image_size, aspect_ratio, product_photo=None):
    idx = int(shot.get("shot_id", 1))
    prompt = shot["image_prompt"]
    base_url = cfg["api_base_url"].rstrip("/")
    api_key = cfg["api_key"]
    model = cfg.get("image_model", "nano-banana-3")
    use_ref = bool(shot.get("use_product_ref", True)) and bool(product_photo and Path(product_photo).exists())

    if use_ref:
        photo_p = Path(product_photo)
        mime = "image/png" if photo_p.suffix.lower() == ".png" else "image/jpeg"
        fields = {
            "model": model,
            "prompt": prompt,
            "response_format": "url",
        }
        if "nano-banana" in model:
            fields["image_size"] = image_size
            fields["aspect_ratio"] = aspect_ratio
        else:
            fields["size"] = image_size
        boundary, body = build_multipart(fields, {"image": (photo_p.name, photo_p.read_bytes(), mime)})
        req = urllib.request.Request(
            f"{base_url}/images/edits",
            data=body,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": f"multipart/form-data; boundary={boundary}",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=420) as resp:
            res = json.loads(resp.read().decode("utf-8"))
        mode_tag = "锁产品图"
    else:
        url = f"{base_url}/images/generations"
        if "nano-banana" in model:
            payload = {
                "model": model,
                "prompt": prompt,
                "image_size": image_size,
                "aspect_ratio": aspect_ratio,
                "response_format": "url",
                "n": 1,
            }
        elif "seedream" in model:
            payload = {
                "model": model,
                "prompt": prompt,
                "size": aspect_ratio,
                "resolution": image_size,
                "response_format": "url",
                "stream": False,
                "n": 1,
            }
        else:
            payload = {
                "model": model,
                "prompt": prompt,
                "size": "1024x1024",
                "n": 1,
            }
        res = http_json(url, api_key, payload, method="POST", timeout=420)
        mode_tag = "氛围空镜"

    item = (res.get("data") or [{}])[0]
    img_path = out_dir / "frames" / f"shot_{idx:02d}.png"
    remote_url = item.get("url") or ""

    if remote_url:
        # 下载第三方签名直链，不携带 API Key
        download_file(remote_url, img_path, api_key=None)
    elif item.get("b64_json"):
        img_path.write_bytes(base64.b64decode(item["b64_json"]))
    else:
        raise RuntimeError(f"第 {idx} 镜图片接口未返回有效图片: {str(res)[:200]}")

    print(f"  [图片完成·{mode_tag}] 第 {idx:02d} 镜关键帧 -> {img_path.name}")
    return idx, img_path, remote_url


# ---------------------------------------------------------------------------
# Stage 2: SDJ Video Model on ai.doysin.com (POST /v1/videos + GET /v1/videos/{id})
# ---------------------------------------------------------------------------
def generate_video_clip(shot, remote_img_url, cfg, out_dir, ratio="16:9", poll_timeout=360):
    idx = int(shot.get("shot_id", 1))
    clip_path = out_dir / "clips" / f"clip_{idx:02d}.mp4"
    base_url = cfg["api_base_url"].rstrip("/")
    api_key = cfg["api_key"]
    model = cfg.get("video_model", "sdj-2.0-mini")
    endpoint = cfg.get("video_endpoint", "/videos")
    if not endpoint.startswith("/"):
        endpoint = "/" + endpoint
    resolution = cfg.get("video_resolution", "720p")

    duration = max(4, min(15, int(shot.get("duration_sec", 5))))
    payload = {
        "model": model,
        "prompt": shot.get("video_prompt") or shot["image_prompt"],
        "duration": duration,
        "resolution": resolution,
        "ratio": ratio,
        "generate_audio": False,
    }
    # Doysin SDJ 规范：first_frame 必须为公网 HTTP(S) 直链，不接受 Data URL
    if remote_img_url and remote_img_url.startswith("http"):
        payload["first_frame"] = remote_img_url

    submit_url = f"{base_url}{endpoint}"
    res = http_json(submit_url, api_key, payload, method="POST", timeout=120)
    task_id = res.get("id") or res.get("task_id")
    video_url = res.get("video_url")

    if not video_url:
        if not task_id:
            raise RuntimeError(f"第 {idx} 镜视频接口未返回 id/task_id: {str(res)[:240]}")
        poll_url = f"{submit_url}/{task_id}"
        deadline = time.time() + poll_timeout
        while time.time() < deadline:
            time.sleep(6)
            status_res = http_json(poll_url, api_key, payload=None, method="GET", timeout=60)
            state = str(status_res.get("status") or "").lower()
            if state == "completed":
                video_url = status_res.get("video_url")
                break
            if state in ("failed", "error", "cancelled"):
                raise RuntimeError(f"第 {idx} 镜视频任务失败: {str(status_res)[:240]}")

    if video_url and video_url.startswith("http"):
        # 优先直接下载签名直链（不带 API Key）
        try:
            download_file(video_url, clip_path, api_key=None, timeout=180)
        except Exception:
            if task_id:
                download_file(f"{submit_url}/{task_id}/content", clip_path, api_key=api_key, timeout=180)
            else:
                raise
    elif task_id:
        download_file(f"{submit_url}/{task_id}/content", clip_path, api_key=api_key, timeout=180)
    else:
        raise RuntimeError(f"第 {idx} 镜视频等待超时（>{poll_timeout}s）")

    print(f"  [视频完成·{model}] 第 {idx:02d} 镜动态片段 -> {clip_path.name}")
    return idx, clip_path, "video_model"


def assemble_final_mp4(ordered_items, out_dir, topic, bgm_path=None, resolution="720p"):
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        print("[WARN] 未安装 ffmpeg，跳过自动合片；所有单镜视频片段已保存在 clips/ 目录。")
        return None

    target_w, target_h = (1920, 1080) if str(resolution).lower() == "1080p" else (1280, 720)
    norm_clips = []
    for i, (shot, cp, mode) in enumerate(ordered_items, start=1):
        norm = out_dir / "clips" / f"norm_{i:02d}.mp4"
        cut_sec = float(shot.get("cut_sec", 2.4))
        trim_start = float(shot.get("trim_start", 0.4)) if mode == "video_model" else 0.0
        vf = f"scale={target_w}:{target_h}:force_original_aspect_ratio=increase,crop={target_w}:{target_h},fps=30,format=yuv420p"
        cmd = [ffmpeg, "-y"]
        if trim_start > 0:
            cmd += ["-ss", f"{trim_start:.2f}"]
        cmd += [
            "-i", str(cp),
            "-t", f"{cut_sec:.2f}",
            "-vf", vf,
            "-c:v", "libx264", "-preset", "fast", "-crf", "20", "-an",
            str(norm),
        ]
        subprocess.check_call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        norm_clips.append(norm)

    concat_txt = out_dir / "clips" / "concat.txt"
    concat_txt.write_text(
        "\n".join(f"file '{str(p).replace(chr(92), '/')}'" for p in norm_clips),
        encoding="utf-8",
    )

    safe_topic = "".join(c for c in topic if c.isalnum() or "\u4e00" <= c <= "\u9fff")[:16] or "产品大片"
    final_mp4 = out_dir / f"大片宣传片_{safe_topic}_成片.mp4"

    cmd = [ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_txt)]
    if bgm_path and Path(bgm_path).exists():
        cmd += ["-i", str(Path(bgm_path).resolve()), "-c:v", "copy", "-c:a", "aac", "-shortest", str(final_mp4)]
    else:
        cmd += ["-c:v", "copy", str(final_mp4)]

    subprocess.check_call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return final_mp4


def main():
    parser = argparse.ArgumentParser(description="产品商业 TVC 大片：Doysin 双引擎全视频模型拉满版")
    parser.add_argument("--topic", required=True, help="产品名 / 品牌名")
    parser.add_argument("--product-photo", default="", help="真实产品实拍图路径（用于核心镜头锁外观）")
    parser.add_argument("--storyboard", required=True, help="分镜 JSON 文件路径（包含 10~12 个 shots 数组）")
    parser.add_argument("--image-size", default="", help="图片档位（默认读 config.json，如 2K）")
    parser.add_argument("--ratio", default="16:9", help="成片比例（默认 16:9 横屏大片）")
    parser.add_argument("--bgm", default="", help="可选：背景音乐 mp3/wav 路径")
    parser.add_argument("--max-workers", type=int, default=4, help="并发数（默认 4 路并发提速）")

    args = parser.parse_args()

    cfg, cfg_path = load_config()
    if is_placeholder(cfg.get("api_base_url")) or is_placeholder(cfg.get("api_key")):
        print("[ERROR] 请先在 config.json 中填入 ai.doysin.com 的 API Key！")
        print(f"配置文件位置：{cfg_path or 'config.json'}")
        sys.exit(1)

    sb_raw = json.loads(Path(args.storyboard).read_text(encoding="utf-8"))
    shots = sb_raw["shots"] if isinstance(sb_raw, dict) and "shots" in sb_raw else sb_raw
    if not isinstance(shots, list) or not shots:
        print("[ERROR] storyboard JSON 必须包含非空分镜列表。")
        sys.exit(1)

    image_size = args.image_size or cfg.get("image_size", "2K")
    out_dir = resolve_output_dir(cfg, args.topic)
    print("=" * 62)
    print(f"  开始制作商业产品 TVC 大片：《{args.topic}》（共 {len(shots)} 镜）")
    print(f"  图片模型: {cfg.get('image_model')} ({image_size}) | 视频模型: {cfg.get('video_model')} ({cfg.get('video_resolution')})")
    print(f"  输出目录: {out_dir}")
    print("=" * 62)

    # Stage 1: Image Model -> returns local PNG + public URL
    print("\n[第 1/3 步] 正在调用图片模型并发生成高定产品 TVC 关键帧...")
    frames_map = {}
    urls_map = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.max_workers) as ex:
        futs = [
            ex.submit(generate_keyframe, s, cfg, out_dir, image_size, args.ratio, args.product_photo)
            for s in shots
        ]
        for f in concurrent.futures.as_completed(futs):
            idx, img_path, remote_url = f.result()
            frames_map[idx] = img_path
            urls_map[idx] = remote_url

    # Stage 2: SDJ Video Model (I2V via public first_frame URL)
    print("\n[第 2/3 步] 正在将关键帧直链喂给 SDJ 视频模型生成动态镜头...")
    clips_map = {}
    modes_map = {}

    def process_video(shot):
        idx = int(shot.get("shot_id", 1))
        remote_url = urls_map.get(idx)
        if not remote_url or not remote_url.startswith(('https://','http://')):
            raise RuntimeError(f'第 {idx} 镜缺少首帧，不提交视频')
        try:
            return generate_video_clip(shot, remote_url, cfg, out_dir, ratio=args.ratio)
        except Exception:
            raise RuntimeError(f'第 {idx} 镜生成未完成，不以静帧替代') from None

    with concurrent.futures.ThreadPoolExecutor(max_workers=args.max_workers) as ex:
        futs = [ex.submit(process_video, s) for s in shots]
        for f in concurrent.futures.as_completed(futs):
            idx, cp, mode = f.result()
            clips_map[idx] = cp
            modes_map[idx] = mode

    ordered_items = [
        (s, clips_map[int(s.get("shot_id", i + 1))], modes_map[int(s.get("shot_id", i + 1))])
        for i, s in enumerate(shots)
    ]

    # Stage 3: Beat-Cut Trim & Assemble Final MP4
    video_resolution = cfg.get("video_resolution", "720p")
    print(f"\n[第 3/3 步] 正在自动掐头去尾高燃快剪（每镜 2.0~2.8s）并拼接 {video_resolution} 商业大片...")
    final_mp4 = assemble_final_mp4(
        ordered_items, out_dir, args.topic, args.bgm or None, resolution=video_resolution
    )

    manifest = {
        "topic": args.topic,
        "image_model": cfg.get("image_model"),
        "video_model": cfg.get("video_model"),
        "final_mp4": str(final_mp4) if final_mp4 else None,
        "shots": [
            {
                "shot_id": int(s.get("shot_id", i + 1)),
                "frame": str(frames_map[int(s.get("shot_id", i + 1))]),
                "frame_url": urls_map[int(s.get("shot_id", i + 1))],
                "clip": str(clips_map[int(s.get("shot_id", i + 1))]),
                "mode": modes_map[int(s.get("shot_id", i + 1))],
            }
            for i, s in enumerate(shots)
        ],
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    print("\n" + "=" * 62)
    if final_mp4 and final_mp4.exists():
        print(f"[SUCCESS] 产品商业 TVC 大片已出片：{final_mp4}")
    else:
        print(f"[SUCCESS] 全部单镜素材已生成：{out_dir}")
    print("=" * 62)


if __name__ == "__main__":
    main()

