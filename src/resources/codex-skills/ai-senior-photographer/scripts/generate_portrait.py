# -*- coding: utf-8 -*-
"""
04-AI资深摄影师 · 影楼级人像大片与杂志封面并发出图脚本
直连统一中转站（OpenAI Images 兼容接口），0 第三方推广码，自动并发出 3 张保存到桌面。
用法:
  python generate_portrait.py --photo "老板半身照.jpg" --prompt "完整中文/英文提示词" --count 3 --name "吴总"
"""
import argparse
import base64
import concurrent.futures
import datetime
import json
import os
import sys
import urllib.request
import urllib.error


def load_config():
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.join(here, "..", "config.json"),
        os.path.join(here, "..", "..", "config.json"),
        os.path.join(os.path.expanduser("~"), "Desktop", "config.json"),
    ]
    for p in candidates:
        if os.path.exists(p):
            with open(p, "r", encoding="utf-8") as f:
                return json.load(f)
    return {
        "api_base_url": os.environ.get("DOYSIN_BASE_URL", "https://ai.doysin.com/v1"),
        "api_key": os.environ.get("DOYSIN_API_KEY", ""),
        "image_model": os.environ.get("IMAGE_MODEL", "nano-banana-3"),
        "image_size": "2K",
        "output_dir_name": "AI实战营成品",
    }


def build_multipart(fields, files):
    boundary = "----CodexPortraitBoundary7MA4YWxkTrZu0gW"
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


def generate_one(idx, cfg, photo_path, prompt, out_dir, name_prefix, size):
    base_url = cfg["api_base_url"].rstrip("/")
    api_key = cfg["api_key"]
    model = cfg.get("image_model", "nano-banana-3")
    image_size = cfg.get("image_size", "2K")
    aspect_ratio = "3:4" if size in ("1024x1536", "3:4", "portrait") else ("16:9" if size == "16:9" else "3:4")

    if not api_key or "在这里填入" in api_key or "YOUR_" in api_key:
        raise RuntimeError("请先在 config.json 中填入本次课程发放的 ai.doysin.com 算力 API Key！")

    if photo_path and os.path.exists(photo_path):
        url = f"{base_url}/images/edits"
        with open(photo_path, "rb") as f:
            img_bytes = f.read()
        ext = os.path.splitext(photo_path)[1].lower()
        mime = "image/png" if ext == ".png" else "image/jpeg"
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
        boundary, body = build_multipart(fields, {"image": (os.path.basename(photo_path), img_bytes, mime)})
        req = urllib.request.Request(
            url,
            data=body,
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": f"multipart/form-data; boundary={boundary}",
            },
            method="POST",
        )
    else:
        url = f"{base_url}/images/generations"
        if "nano-banana" in model:
            payload_obj = {
                "model": model,
                "prompt": prompt,
                "image_size": image_size,
                "aspect_ratio": aspect_ratio,
                "response_format": "url",
                "n": 1,
            }
        else:
            payload_obj = {
                "model": model,
                "prompt": prompt,
                "size": image_size,
                "response_format": "url",
                "n": 1,
            }
        payload = json.dumps(payload_obj).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=payload,
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            method="POST",
        )

    with urllib.request.urlopen(req, timeout=420) as resp:
        res = json.loads(resp.read().decode("utf-8"))

    item = res["data"][0]
    remote_url = item.get("url") or ""
    if remote_url:
        dl_req = urllib.request.Request(remote_url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(dl_req, timeout=120) as r2:
            raw_img = r2.read()
    elif "b64_json" in item and item["b64_json"]:
        raw_img = base64.b64decode(item["b64_json"])
    else:
        raise RuntimeError(f"接口未返回图片数据: {res}")

    out_path = os.path.join(out_dir, f"{name_prefix}_影楼大片_{idx}.png")
    with open(out_path, "wb") as f:
        f.write(raw_img)
    return out_path, remote_url


def main():
    ap = argparse.ArgumentParser(description="AI 资深摄影师：并发生成影楼级人像大片")
    ap.add_argument("--photo", default="", help="老板清晰半身照/正脸照路径")
    ap.add_argument("--prompt", required=True, help="生图提示词")
    ap.add_argument("--count", type=int, default=3, help="并发生成张数，默认 3 张")
    ap.add_argument("--name", default="老板形象照", help="输出文件名前缀")
    ap.add_argument("--size", default="1024x1536", help="尺寸，默认 1024x1536（竖版影楼大片）")
    args = ap.parse_args()

    cfg = load_config()
    today = datetime.datetime.now().strftime("%Y%m%d_%H%M")
    out_dir = os.path.join(
        os.path.expanduser("~"), "Desktop", cfg.get("output_dir_name", "AI实战营成品"), f"影楼大片_{today}"
    )
    os.makedirs(out_dir, exist_ok=True)

    print(f"📸 正在为您并发拍摄 {args.count} 张影楼级商业大片，请稍候约 20–40 秒...")
    results = []
    url_records = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(3, args.count)) as ex:
        futs = [
            ex.submit(generate_one, i + 1, cfg, args.photo, args.prompt, out_dir, args.name, args.size)
            for i in range(args.count)
        ]
        for f in concurrent.futures.as_completed(futs):
            try:
                p, remote_url = f.result()
                results.append(p)
                if remote_url:
                    url_records.append({"file": p, "url": remote_url})
                print(f"✅ 已出片：{p}")
                if remote_url:
                    print(f"   🔗 公网直链（供 05 数字人 sdj-2.0-mini 直接引用）：{remote_url}")
            except Exception as e:
                print(f"⚠️ 单张出图重试提示：{e}", file=sys.stderr)

    if url_records:
        urls_json = os.path.join(out_dir, "urls.json")
        with open(urls_json, "w", encoding="utf-8") as uf:
            json.dump(url_records, uf, ensure_ascii=False, indent=2)
        print(f"📄 已保存公网直链清单（供下节 05-数字人自动读取）：{urls_json}")

    print(f"\n🎉 拍摄完成！共保存 {len(results)} 张大片至：{out_dir}")


if __name__ == "__main__":
    main()
