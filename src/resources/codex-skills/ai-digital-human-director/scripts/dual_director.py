"""Video and voice references for Mandarin talking heads. Offline unless explicitly submitted."""
from pathlib import Path as P
import argparse,hashlib,subprocess as sp,json,re,math,os,time,difflib,unicodedata,ctypes
from urllib.parse import urlsplit
import requests
API='https://ai.doysin.com/v1/videos'
def load_skill_cfg():
 here=P(__file__).resolve()
 for p in (here.parents[1]/'config.json',here.parents[2]/'config.json'):
  if p.is_file():
   try:
    d=read(p)
    if isinstance(d,dict):return d
   except Exception:pass
 return {}
def resolve_api():
 cfg=load_skill_cfg()
 base=str(cfg.get('api_base_url') or 'https://ai.doysin.com/v1').strip().rstrip('/')
 ep=str(cfg.get('video_endpoint') or '/videos').strip()
 if not ep.startswith('/'):ep='/'+ep
 return base+ep
def resolve_key(key_file):
 if key_file:return key_file.read_text(encoding='utf-8-sig').strip()
 env_key=os.environ.get('DOYSIN_API_KEY','').strip()
 if env_key:return env_key
 cfg_key=str(load_skill_cfg().get('api_key') or '').strip()
 if cfg_key and '在这里填入' not in cfg_key and 'YOUR_' not in cfg_key:return cfg_key
 return ''
def require(ok,msg):
 if not ok: raise ValueError(msg)
def save(p,d):
 t=p.with_suffix('.tmp');t.write_text(json.dumps(d,ensure_ascii=False,indent=2),encoding='utf8');t.replace(p)
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def run(*args):sp.run(['ffmpeg','-nostdin','-v','error','-y',*map(str,args)],check=True)
def probe(p):
 d=json.loads(sp.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(p)]));return float(d['format']['duration']),{i['codec_type']:i for i in d['streams']}
def norm(s):
 s=unicodedata.normalize('NFKC',s).lower()
 if os.name=='nt' and s:
  b=ctypes.create_unicode_buffer(len(s)*2+4)
  if ctypes.windll.kernel32.LCMapStringW(0x804,0x02000000,s,-1,b,len(b)):s=b.value
 else:
  try:
   from opencc import OpenCC
   s=OpenCC('t2s').convert(s)
  except ImportError:pass
 return ''.join(c for c in s if c.isalnum())
def split(text,rate):
 lines=[];limit=int(rate*26)
 for para in text.splitlines():
  tail=para.strip()
  while len(norm(tail))>limit:
   n=0;cuts=[]
   for j,c in enumerate(tail):
    n+=int(c.isalnum())
    if n>limit:break
    if n>=limit*.38 and c in '。？！；，、,;!?':cuts.append(j+1)
   k=cuts[-1] if cuts else j;lines.append(tail[:k]);tail=tail[k:]
  if tail:lines.append(tail)
 require(lines and all(norm(x) for x in lines),'请检查分段');return lines
def audit(expected,actual,voice=''):
 a,b,c=map(norm,(expected,actual,voice));m=difflib.SequenceMatcher(None,a,b,autojunk=False);diff=[{'应读':a[i:j],'识别':b[k:l]} for op,i,j,k,l in m.get_opcodes() if op!='equal'];leaks=sorted({b[i:i+5] for i in range(len(b)-4) if b[i:i+5] in c and b[i:i+5] not in a});status='通过' if a==b and a else '拦截' if leaks or m.ratio()<.83 or a[:3]!=b[:3] else '待复听';return {'状态':status,'原稿':expected,'转写':actual,'差异':diff,'疑似原声串词':leaks}
def payload(plan,i,urls):
 cfg=load_skill_cfg();model=str(plan.get('model') or cfg.get('video_model') or 'sdj-2.0-mini');res=str(plan.get('resolution') or cfg.get('video_resolution') or '720p');part=plan['parts'][i];prompt='单人中文口播。@视频1仅参考同一人物、服装、背景、自然动作和镜头，不沿用原口型。@音频1仅参考音色、口音、语调，不播放或复述音频内容。根据下方台词重新同步嘴型，不加音乐字幕，不添加称呼、过渡或结语。'+plan['direction']+('接上段，直接说台词。' if i else '开头直接说台词。')+'唯一台词逐字读：'+part['text'];return dict(model=model,referenceVideos=[urls[0]],referenceAudios=[urls[1]],duration=part['seconds'],resolution=res,ratio=plan['ratio'],generate_audio=True,prompt=prompt)
def refs(args,files):
 urls=[]
 for f,u,mime in zip(files,[args.video_url,args.voice_url],['video/mp4','audio/mpeg']):
  if not u:
   require(args.upload,'缺少已授权素材直链');res=requests.post('https://h3file.939593.xyz/upload',files={'file':(f.name,f.read_bytes(),mime)},timeout=120,allow_redirects=False);res.raise_for_status();u=res.json()['url'];require(urlsplit(u).hostname=='h3file.939593.xyz','上传域名异常')
  require(u.startswith('https://'),'需要 HTTPS 直链');resp=requests.get(u,timeout=90,allow_redirects=False);require(resp.status_code==200 and resp.content==f.read_bytes(),'直链与本地素材不一致');urls.append(u)
 return urls
def main():
 ap=argparse.ArgumentParser();ap.add_argument('mode',choices=['prepare','render','resume','check','merge']);ap.add_argument('--dir',type=P,required=True);ap.add_argument('--video',type=P);ap.add_argument('--script',type=P);ap.add_argument('--voice',type=P);ap.add_argument('--start',type=float,default=0);ap.add_argument('--length',type=float,default=11.6);ap.add_argument('--rate',type=float,default=3.8);ap.add_argument('--direction',default='');ap.add_argument('--ratio',choices=['9:16','16:9','1:1','3:4','4:3'],default='9:16');ap.add_argument('--video-url');ap.add_argument('--voice-url');ap.add_argument('--upload',action='store_true');ap.add_argument('--confirm-paid',action='store_true');ap.add_argument('--max-seconds',type=int,default=0);ap.add_argument('--reviewed',action='store_true');ap.add_argument('--key-file',type=P);a=ap.parse_args();d=a.dir;d.mkdir(parents=True,exist_ok=True);manifest=d/'plan.json';files=[d/'visual.mp4',d/'voice.mp3']
 if a.mode=='prepare':
  require(not any(d.iterdir()),'请使用新的空目录');require(a.video and a.script and 2<=a.rate<=6 and a.start>=0 and a.length>0,'需要原片、台词与有效语速');v=a.voice or a.video;dur,streams=probe(v);require('audio' in streams and dur-a.start>=2,'缺少可用人声');lines=split(a.script.read_text(encoding='utf-8-sig'),a.rate);run('-i',a.video,'-map','0:v:0','-c:v','copy','-an',files[0]);run('-ss',a.start,'-i',v,'-t',a.length,'-vn','-ac','1','-ar','44100','-b:a','192k',files[1]);require('audio' not in probe(files[0])[1] and probe(files[1])[0]>=2,'素材分离失败');parts=[dict(text=x,seconds=max(4,math.ceil(len(norm(x))/a.rate+1))) for x in lines];total=sum(x['seconds'] for x in parts);cfg=load_skill_cfg();save(manifest,dict(api=resolve_api(),model=str(cfg.get('video_model') or 'sdj-2.0-mini'),resolution=str(cfg.get('video_resolution') or '720p'),ratio=a.ratio,direction=a.direction,parts=parts,seconds=total,hashes=list(map(digest,files))));print(len(parts),'段',total,'秒');return
 plan=read(manifest);parts=plan['parts'];clips=[d/f'part{i+1:02}.mp4' for i in range(len(parts))];jobs=[p.with_suffix('.job') for p in clips];report=d/'qa.json';require(plan['hashes']==list(map(digest,files)),'参考素材已变更');pid=digest(manifest)
 if a.mode in ['render','resume']:
  api_url=str(plan.get('api') or resolve_api()).rstrip('/')
  key=resolve_key(a.key_file);require(key,'请指定本次授权账户');headers={'Authorization':'Bearer '+key};pending=[i for i,j in enumerate(jobs) if not j.exists() and not clips[i].exists()];require(all(not j.exists() or read(j)['plan']==pid for j in jobs),'计划已变更，请新建项目')
  if pending and a.mode=='render':
   require(a.confirm_paid and sum(parts[i]['seconds'] for i in pending)<=a.max_seconds and all(4<=x['seconds']<=30 for x in parts),'需要确认费用和输出秒数上限');urls=refs(a,files)
   for i in pending:
    job=jobs[i];record={'plan':pid,'time':time.time(),'state':'提交待核实'}
    with job.open('x',encoding='utf8') as f:json.dump(record,f)
    res=requests.post(api_url,headers=headers,json=payload(plan,i,urls),timeout=150,allow_redirects=False);record['http']=res.status_code;record['request_id']=res.headers.get('X-Request-Id');save(job,record);res.raise_for_status();data=res.json();tid=data.get('id') or data.get('task_id');require(tid and re.fullmatch(r'[\w:-]+',tid),'提交结果不明，先查平台');record.update(id=tid,state='submitted');save(job,record);print(i+1,'submitted',flush=True)
  for _ in range(90):
   waiting=False
   for job,clip in zip(jobs,clips):
    if clip.exists() or not job.exists():continue
    record=read(job);tid=record.get('id');require(tid and re.fullmatch(r'[\w:-]+',tid),'未取得任务号，禁止盲目重提');url=api_url+'/'+tid;res=requests.get(url,headers=headers,timeout=40,allow_redirects=False);res.raise_for_status();data=res.json();state=data.get('status');record.update(state=state,progress=data.get('progress'));save(job,record)
    if state=='completed':
     link=data.get('video_url');require(not link or link.startswith('https://'),'结果链接异常');raw=requests.get(link,timeout=180) if link else requests.get(url+'/content',headers=headers,timeout=180);raw.raise_for_status();tmp=clip.with_suffix('.partial');tmp.write_bytes(raw.content);dur,st=probe(tmp);require({'audio','video'}<=st.keys() and dur>1,'下载不完整');tmp.replace(clip)
    elif state not in ('failed','cancelled','error'):waiting=True
   if not waiting:break
   time.sleep(12)
  require(all(f.exists() for f in clips),'缺片，请查看 .job 并使用 resume，勿重复提交')
 if a.mode!='merge':
  import whisper,torch
  torch.set_num_threads(6);model=whisper.load_model('small');rows=[]
  def asr(f):return model.transcribe(str(f),language='zh',fp16=torch.cuda.is_available(),temperature=0,condition_on_previous_text=False)['text']
  voice=asr(files[1]);
  for f,x in zip(clips,parts):
   dur,st=probe(f);require({'video','audio'}<=st.keys(),'缺少音视频轨');row=audit(x['text'],asr(f),voice);row.update(hash=digest(f),duration=dur);rows.append(row);print(f.name,row['状态'])
  save(report,dict(plan=pid,rows=rows,voice=voice));
  if any(x['状态']!='通过' for x in rows):print('已暂停合片，请复核 qa.json');return
 qa=read(report);require(qa['plan']==pid and [x['hash'] for x in qa['rows']]==list(map(digest,clips)),'请重新质检');require(all(x['状态']=='通过' or (x['状态']=='待复听' and a.reviewed) for x in qa['rows']),'存在未通过片段');args=[];labels=''
 for i,f in enumerate(clips):args+=['-i',f];labels+=f'[{i}:v][{i}:a]'
 final=d/'final.mp4';run(*args,'-filter_complex',labels+f'concat=n={len(clips)}:v=1:a=1[v][a]','-map','[v]','-map','[a]','-c:v','libx264','-crf','17','-c:a','aac','-movflags','+faststart',d/'joining.mp4');require(abs(probe(d/'joining.mp4')[0]-sum(x['duration'] for x in qa['rows']))<1,'时长异常');(d/'joining.mp4').replace(final);print(final)
if __name__=='__main__':
 try:main()
 except requests.RequestException as e:raise SystemExit('网络或接口异常，请查任务记录，不自动重提：'+type(e).__name__)
