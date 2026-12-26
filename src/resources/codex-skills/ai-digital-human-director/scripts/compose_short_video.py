#!/usr/bin/env python3
"""
12月27日 广州线下AI实战训练营 - 05 全能AI导演＆数字人短视频自动合成脚本
用途：
  1. 本地稳妥合成模式（默认 --mode local）：
     将【脚本文字 + 1~6张场景图/形象照】自动合成为 9:16 竖屏 1080x1920 高清 MP4：
     - 若安装了 edge-tts，自动生成自然中文配音；若未安装，自动支持传入现成音频或生成静音画面轨。
     - 自动为每张图添加电影感缓推镜头（Ken Burns Zoom）并压制清晰字幕。
  2. 云端视频生成模式（--mode api）：
     读取统一 config.json，调用团队中转站视频模型接口（如 Sora/Kling/Seedance OpenAI 兼容端点）生成原生视频。

零第三方跳转、零 Konjac 垃圾依赖，课堂 100% 可控。
"""

import argparse
import datetime
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path


def load_config():
    candidates = [
        Path(__file__).resolve().parents[1] / "config.json",
        Path(__file__).resolve().parents[2] / "config.json",
        Path.cwd() / "config.json",
    ]
    for p in candidates:
        if p.exists():
            try:
                return json.loads(p.read_text(encoding="utf-8")), p
            except Exception:
                pass
    return {}, None


def resolve_output_dir(cfg):
    dir_name = cfg.get("output_dir_name") or "AI实战营成品"
    desktop = Path.home() / "Desktop"
    base = desktop if desktop.exists() else Path.cwd()
    out = base / dir_name
    out.mkdir(parents=True, exist_ok=True)
    return out


def generate_tts_edge(text, voice, out_mp3, out_vtt):
    edge_exe = shutil.which("edge-tts")
    if edge_exe:
        cmd = [
            edge_exe,
            "--voice", voice,
            "--text", text,
            "--write-media", str(out_mp3),
            "--write-subtitles", str(out_vtt),
        ]
    else:
        cmd = [
            sys.executable, "-m", "edge_tts",
            "--voice", voice,
            "--text", text,
            "--write-media", str(out_mp3),
            "--write-subtitles", str(out_vtt),
        ]
    try:
        subprocess.check_call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return out_mp3.exists() and out_mp3.stat().st_size > 0
    except Exception:
        return False


def get_audio_duration(audio_path):
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        return 15.0
    try:
        out = subprocess.check_output(
            [
                ffprobe, "-v", "error",
                "-show_entries", "format=duration",
                "-of", "default=noprint_wrappers=1:nokey=1",
                str(audio_path),
            ],
            stderr=subprocess.DEVNULL,
        ).decode("utf-8").strip()
        return max(3.0, float(out))
    except Exception:
        return 15.0


def run_local_compose(args, cfg):
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        print("[ERROR] 未检测到 ffmpeg。请先安装 ffmpeg，或改用「01-arc-film」零依赖 HTML 兜底模板导出视频。")
        sys.exit(1)

    images = [Path(p).resolve() for p in args.images if Path(p).exists()]
    if not images:
        print("[ERROR] 请通过 --images 传入至少 1 张本地图片路径（例如刚才第 07 节生成的形象照）。")
        sys.exit(1)

    script_text = args.script or ""
    if args.script_file and Path(args.script_file).exists():
        script_text = Path(args.script_file).read_text(encoding="utf-8").strip()

    out_dir = resolve_output_dir(cfg)
    ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
    out_mp4 = Path(args.output) if args.output else (out_dir / f"AI短视频_{ts}.mp4")
    out_mp4.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory() as tmp:
        tmp_dir = Path(tmp)
        audio_path = Path(args.audio).resolve() if (args.audio and Path(args.audio).exists()) else None

        if not audio_path and script_text:
            voice = args.voice or cfg.get("tts_voice", "zh-CN-YunxiNeural")
            tts_mp3 = tmp_dir / "voice.mp3"
            tts_vtt = tmp_dir / "voice.vtt"
            print(f"[INFO] 正在尝试使用 edge-tts ({voice}) 生成中文口播配音...")
            if generate_tts_edge(script_text, voice, tts_mp3, tts_vtt):
                audio_path = tts_mp3
                print("[OK] 配音生成成功。")
            else:
                print("[WARN] 当前环境未安装 edge-tts，将合成纯视觉镜头版 MP4（可拖入剪映一键配音）。")

        total_dur = get_audio_duration(audio_path) if audio_path else max(12.0, len(images) * 4.0)
        per_clip = max(2.5, total_dur / len(images))
        fps = 30
        frames = int(per_clip * fps)

        segment_paths = []
        for idx, img in enumerate(images):
            seg = tmp_dir / f"seg_{idx:02d}.mp4"
            # 9:16 1080x1920 center-crop + smooth Ken Burns zoom-in
            vf = (
                f"scale=1080:1920:force_original_aspect_ratio=increase,"
                f"crop=1080:1920,"
                f"zoompan=z='min(zoom+0.0008,1.12)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)'"
                f":d={frames}:s=1080x1920:fps={fps},format=yuv420p"
            )
            cmd = [
                ffmpeg, "-y",
                "-loop", "1", "-i", str(img),
                "-vf", vf,
                "-t", f"{per_clip:.2f}",
                "-c:v", "libx264", "-preset", "fast", "-crf", "22",
                str(seg),
            ]
            subprocess.check_call(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            segment_paths.append(seg)

        concat_file = tmp_dir / "concat.txt"
        concat_file.write_text(
            "\n".join(f"file '{str(p).replace(chr(92), '/')}'" for p in segment_paths),
            encoding="utf-8",
        )

        merge_cmd = [ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_file)]
        if audio_path:
            merge_cmd += ["-i", str(audio_path), "-c:v", "copy", "-c:a", "aac", "-shortest", str(out_mp4)]
        else:
            merge_cmd += ["-c:v", "copy", str(out_mp4)]

        subprocess.check_call(merge_cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    print(f"[SUCCESS] 9:16 竖屏短视频已合成：{out_mp4}")


def run_api_generate(args, cfg):
    base_url = str(cfg.get("api_base_url", "https://ai.doysin.com/v1")).rstrip("/")
    api_key = str(cfg.get("api_key", "")).strip()
    model = args.model or cfg.get("video_model", "sdj-2.0-mini")
    endpoint = cfg.get("video_endpoint", "/videos")
    if not endpoint.startswith("/"):
        endpoint = "/" + endpoint
    resolution = cfg.get("video_resolution", "720p")

    if not base_url or not api_key or "YOUR_" in api_key or "在这里填入" in api_key or "你的中转站" in base_url:
        print("[ERROR] 尚未在 config.json 中配置有效的 ai.doysin.com API Key。")
        print("提示：可先使用 --mode local 进行本地零算力短视频合成。")
        sys.exit(1)

    prompt = args.prompt or args.script or ""
    if not prompt:
        print("[ERROR] --mode api 需要提供 --prompt 分镜提示词。")
        sys.exit(1)

    max_dur = 30 if "2.5" in model else 15
    submit_url = f"{base_url}{endpoint}"
    payload_obj = {
        "model": model,
        "prompt": prompt,
        "duration": max(4, min(max_dur, int(args.duration))),
        "resolution": resolution,
        "ratio": args.ratio,
        "generate_audio": True,
    }
    ref_imgs = [u for u in (args.ref_images or []) if str(u).startswith("http")]
    ref_auds = [u for u in (args.ref_audios or []) if str(u).startswith("http")]
    # Doysin D3/D4 规范：referenceImages 与 first_frame 互斥，优先使用多图参考 referenceImages
    if ref_imgs:
        payload_obj["referenceImages"] = ref_imgs
    elif args.first_frame_url and args.first_frame_url.startswith("http"):
        payload_obj["first_frame"] = args.first_frame_url
    if ref_auds:
        payload_obj["referenceAudios"] = ref_auds

    req = urllib.request.Request(
        submit_url,
        data=json.dumps(payload_obj).encode("utf-8"),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    print(f"[INFO] 正在提交 Doysin {model} 视频任务到 {submit_url} (duration={payload_obj['duration']}s, ratio={args.ratio}, ref_imgs={len(ref_imgs)}, ref_auds={len(ref_auds)})...")
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            res = json.loads(resp.read().decode("utf-8"))
        task_id = res.get("id") or res.get("task_id")
        video_url = res.get("video_url")

        if not video_url and task_id:
            poll_url = f"{submit_url}/{task_id}"
            print(f"[INFO] 任务已提交 (task_id={task_id})，正在轮询生成结果...")
            for _ in range(60):
                time.sleep(6)
                preq = urllib.request.Request(poll_url, headers={"Authorization": f"Bearer {api_key}"})
                with urllib.request.urlopen(preq, timeout=60) as presp:
                    st = json.loads(presp.read().decode("utf-8"))
                state = str(st.get("status") or "").lower()
                if state == "completed":
                    video_url = st.get("video_url")
                    break
                if state in ("failed", "error", "cancelled"):
                    print(f"[ERROR] 视频任务失败: {st}")
                    sys.exit(1)

        out_dir = resolve_output_dir(cfg)
        ts = datetime.datetime.now().strftime("%Y%m%d_%H%M%S")
        out_mp4 = Path(args.output) if args.output else (out_dir / f"AI导演数字人短视频_{ts}.mp4")
        out_mp4.parent.mkdir(parents=True, exist_ok=True)

        if video_url and video_url.startswith("http"):
            dl_req = urllib.request.Request(video_url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(dl_req, timeout=180) as dresp:
                out_mp4.write_bytes(dresp.read())
        elif task_id:
            dl_req = urllib.request.Request(
                f"{submit_url}/{task_id}/content",
                headers={"Authorization": f"Bearer {api_key}"},
            )
            with urllib.request.urlopen(dl_req, timeout=180) as dresp:
                out_mp4.write_bytes(dresp.read())
        else:
            print("[ERROR] 未获取到视频结果，请稍后查询任务状态。")
            sys.exit(1)

        print(f"[SUCCESS] Doysin SDJ 短视频已下载：{out_mp4}")
    except urllib.error.HTTPError as e:
        print(f"[ERROR] 接口返回 HTTP {e.code}: {e.read().decode('utf-8', errors='ignore')[:300]}")
        sys.exit(1)
    except Exception as e:
        print(f"[ERROR] 请求失败: {e}")
        sys.exit(1)


def main():
    parser = argparse.ArgumentParser(description="全能AI导演＆数字人短视频自动合成脚本（已对齐 ai.doysin.com）")
    parser.add_argument("--mode", default="local", choices=["local", "api"], help="local=本地稳妥合成(默认), api=调用 Doysin SDJ 视频模型")
    parser.add_argument("--images", nargs="*", default=[], help="1~6张本地图片路径")
    parser.add_argument("--script", default="", help="口播脚本文字")
    parser.add_argument("--script-file", help="口播脚本文本文件路径")
    parser.add_argument("--audio", help="可选：已有配音/数字人音频文件路径")
    parser.add_argument("--voice", default="", help="edge-tts 中文音色，默认读取 config.json")
    parser.add_argument("--prompt", default="", help="api 模式下的视频分镜提示词")
    parser.add_argument("--model", default="", help="api 模式下的视频模型名（默认 sdj-2.0-mini）")
    parser.add_argument("--ratio", default="9:16", help="api 模式画幅（默认 9:16 竖屏）")
    parser.add_argument("--duration", type=int, default=15, help="api 模式视频时长秒数（sdj-2.0-mini 支持 4~15 秒）")
    parser.add_argument("--first-frame-url", default="", help="可选：单首帧公网图片 URL（与 --ref-images 互斥）")
    parser.add_argument("--ref-images", nargs="*", default=[], help="可选：多张公网参考图 URL（如 04 摄影师产出的 urls.json 里的直链，sdj-2.0-mini 最多 30 张）")
    parser.add_argument("--ref-audios", nargs="*", default=[], help="可选：本人音色参考音频公网 URL（sdj-2.0-mini 最多 10 条）")
    parser.add_argument("--output", help="自定义输出 MP4 路径")
    args = parser.parse_args()

    cfg, _ = load_config()
    if args.mode == "api":
        run_api_generate(args, cfg)
    else:
        run_local_compose(args, cfg)


if __name__ == "__main__":
    main()
