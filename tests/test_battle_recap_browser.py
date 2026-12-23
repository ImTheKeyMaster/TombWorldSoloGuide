"""Real Canvas + Web Audio + MediaRecorder export and local archive lifecycle."""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
import io
import json
import math
import struct
import wave
import base64
import subprocess
import shutil
import tempfile
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]

def tone(seconds, frequency):
    buf=io.BytesIO()
    with wave.open(buf,'wb') as wav:
        wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(16000)
        wav.writeframes(b''.join(struct.pack('<h',int(4000*math.sin(2*math.pi*frequency*t/16000))) for t in range(int(seconds*16000))))
    return buf.getvalue()

class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*a,**kw):super().__init__(*a,directory=ROOT,**kw)
    def log_message(self,*a):pass
    def do_GET(self):
        audio='Assets/Audio/Narration/'
        fixtures={
            '/'+audio+'narration-manifest.json':('application/json',json.dumps({'entries':{
                'mission.01.intro':{'category':'mission-intro','missionId':'fake','file':'intro.wav','available':True},
                'outcome.01.victory':{'category':'outcome','missionId':'fake','outcome':'victory','file':'end.wav','available':True}
            }}).encode()),
            '/'+audio+'ambient-config.json':('application/json',b'{"file":"bed.wav","normalGain":0.22,"duckGain":0.055}'),
            '/'+audio+'intro.wav':('audio/wav',tone(.5,440)),
            '/'+audio+'end.wav':('audio/wav',tone(.5,660)),
            '/'+audio+'bed.wav':('audio/wav',tone(.25,110))
        }
        if self.path in fixtures:
            kind,data=fixtures[self.path];self.send_response(200);self.send_header('Content-Type',kind);self.send_header('Content-Length',str(len(data)));self.end_headers();self.wfile.write(data);return
        if self.path=='/recap-test':
            data=b'<html><body><button id="start">Create</button><script src="/battle-recap.js"></script></body></html>'
            self.send_response(200);self.send_header('Content-Type','text/html');self.end_headers();self.wfile.write(data);return
        super().do_GET()

server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
Thread(target=server.serve_forever,daemon=True).start()
try:
    with sync_playwright() as p:
        browser=p.chromium.launch()
        page=browser.new_page(viewport={'width':390,'height':844},has_touch=True)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto(f'http://127.0.0.1:{server.server_port}/recap-test')
        page.evaluate("""async()=>{
          const c=document.createElement('canvas');c.width=600;c.height=440;const ctx=c.getContext('2d');
          const boardPhoto=async(x)=>{
            ctx.fillStyle='#546050';ctx.fillRect(0,0,600,440);
            if(x!==null){ctx.fillStyle='#e22020';ctx.fillRect(x*600-12,.4*440-12,24,24);}
            return new Promise(r=>c.toBlob(r,'image/jpeg'));
          };
          const photo=await boardPhoto(.2),arrived=await boardPhoto(.5),removed=await boardPhoto(null);
          await TombWorldRecap.reset();
          TombWorldRecap.record('battle',{id:'setup',actionId:'setup'},async()=>({photo,status:'confirmed'}));
          TombWorldRecap.record('battle',{id:'1',actionId:'move',actionName:'Reposition',actorName:'Player',turn:1,apBefore:3,apRemaining:2,side:'player'},async()=>({photo:arrived,status:'confirmed',origin:{x:.2,y:.4},actor:{x:.5,y:.4}}));
          TombWorldRecap.record('battle',{id:'2',actionId:'shoot',actionName:'Shoot',actorName:'Enemy',turn:1,apBefore:2,apRemaining:1,side:'npo'},async()=>({photo:removed,beforePhoto:arrived,status:'captured',actor:{x:.3,y:.4},targets:[{x:.5,y:.4}],casualties:[{x:.5,y:.4}]}));
          await TombWorldRecap.settle();
        }""")
        page.reload()
        assert page.evaluate("async()=>{const r=await TombWorldRecap.load('battle');return r.length===3&&r[0].actionId==='setup'&&r[1].origin.x===.2&&r[2].targets.length===1&&r.every(f=>f.photo.size>0)}")
        assert not page.evaluate("async()=> (await TombWorldRecap.load('other')).length")
        assert page.evaluate("async()=>{const a=await TombWorldRecap.listArchives();return a.length===1&&a[0].id==='battle'&&a[0].actions===2&&a[0].photos===3}")
        page.evaluate("""()=>{document.querySelector('#start').onclick=async()=>{
          try{const result=await TombWorldRecap.createVideo('battle',{missionId:'fake',missionName:'Test Mission',outcome:'victory'});
          const v=document.createElement('video');v.src=result.url;v.muted=true;document.body.append(v);
          await new Promise((resolve,reject)=>{v.onloadedmetadata=resolve;v.onerror=()=>reject(new Error('Could not play output'))});
          window.exportBlob=result.blob;window.exportResult={size:result.blob.size,type:result.blob.type,duration:result.duration,width:v.videoWidth,height:v.videoHeight};
          }catch(e){window.exportError=e.message;}
        }}""")
        page.locator('#start').click()
        page.wait_for_function('window.exportResult||window.exportError',timeout=25000)
        result=page.evaluate('window.exportResult||window.exportError')
        assert isinstance(result,dict),result
        assert result['size']>10000 and result['duration']==10.75 and result['width']==1200 and result['height']==800,result
        # Inspect the encoded container when ffprobe is available (CI). This
        # catches accidental silent exports even if the video itself plays.
        if shutil.which('ffprobe'):
            encoded=page.evaluate("""()=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=reject;reader.readAsDataURL(window.exportBlob);})""")
            with tempfile.NamedTemporaryFile(suffix='.mp4' if 'mp4' in result['type'] else '.webm') as video:
                video.write(base64.b64decode(encoded));video.flush()
                probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',video.name]))
                assert {s['codec_type'] for s in probe['streams']} >= {'audio','video'},probe
                if shutil.which('ffmpeg'):
                    # Verify the encoded photographs and overlay colours, not
                    # merely the timeline. Sample inside each 750 ms stage.
                    def pixels_at(seconds):
                        return subprocess.check_output(['ffmpeg','-v','error','-i',video.name,'-ss',str(seconds),'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-threads','1','-'])
                    def patch_has(pixels,x,y,predicate,radius=5):
                        return any(predicate(*pixels[(yy*1200+xx)*3:(yy*1200+xx)*3+3])
                                   for yy in range(y-radius,y+radius+1) for xx in range(x-radius,x+radius+1))
                    red=lambda r,g,b:r>155 and g<95 and b<95
                    blue=lambda r,g,b:b>170 and g>135 and b>r+45
                    yellow=lambda r,g,b:r>180 and g>145 and b<160 and r>b+55
                    white=lambda r,g,b:min(r,g,b)>205
                    before,route,arrival,skull,after=(pixels_at(t) for t in (2.35,3.1,3.85,6.6,7.35))
                    assert patch_has(before,342,322,red) and patch_has(before,342,301,blue)
                    assert patch_has(route,342,322,red) and not patch_has(route,600,322,red)
                    assert patch_has(route,600,301,yellow) and not patch_has(route,600,322,yellow)
                    assert patch_has(arrival,600,322,red) and patch_has(arrival,600,301,blue)
                    assert not patch_has(arrival,342,322,red) and not patch_has(arrival,342,301,yellow)
                    assert patch_has(skull,600,316,white,12), 'Skull stage must appear in the encoded video'
                    assert not patch_has(after,600,322,red) and not patch_has(after,600,316,white,12)

        # A new game must delete even an in-flight capture and persisted images.
        assert page.evaluate("""async()=>{
          TombWorldRecap.record('battle',{id:'pending',actionId:'dash'},async signal=>{await new Promise(r=>setTimeout(r,100));return {status:'unavailable'}});
          await TombWorldRecap.reset();return !(await TombWorldRecap.load('battle')).length&&!(await TombWorldRecap.listArchives()).length;
        }""")
        page.reload()
        assert not page.evaluate("async()=> (await TombWorldRecap.load('battle')).length")
        assert not errors,errors
        browser.close()
        print('Real video export, persistent photos, and new-game cleanup passed',result)
finally:
    server.shutdown()
