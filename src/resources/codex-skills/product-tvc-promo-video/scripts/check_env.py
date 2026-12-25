import json, shutil, sys
from pathlib import Path
root = Path(__file__).resolve().parents[1]
cfg = json.loads((root/'config.json').read_text(encoding='utf-8-sig'))
missing = []
if not str(cfg.get('api_key') or '').strip(): missing.append('请在技能目录 config.json 的 api_key 中填写自己的密钥')
if not shutil.which('ffmpeg'): missing.append('请安装 FFmpeg 并加入 PATH')
if missing:
    print('；'.join(missing))
    sys.exit(1)
print('本地配置已就绪，未联网验证额度。')
