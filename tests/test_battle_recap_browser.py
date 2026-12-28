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
            data=b'<html><body><button id="start">Create</button><script src="/battlefield-tracking.js"></script><script src="/battle-recap.js"></script></body></html>'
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
          const boardPhoto=async(x,n,wall=false)=>{
            ctx.fillStyle='#546050';ctx.fillRect(0,0,600,440);
            if(x!==null){ctx.fillStyle='#e22020';ctx.fillRect(x*600-12,.4*440-12,24,24);}
            ctx.fillStyle='#bb28cc';ctx.fillRect(n*600-12,.4*440-12,24,24);
            if(wall){ctx.fillStyle='#b87624';ctx.fillRect(.3*600-12,.65*440-7,24,14);}
            return new Promise(r=>c.toBlob(r,'image/jpeg'));
          };
          const photo=await boardPhoto(.2,.7),arrived=await boardPhoto(.5,.7),nArrived=await boardPhoto(.5,.8),removed=await boardPhoto(null,.8),wallBefore=await boardPhoto(null,.8,true),wallAfter=await boardPhoto(null,.8);
          // A photograph of the Mission 04 wall network; no terrain overlay
          // coordinates are stored in this legacy action.
          ctx.fillStyle='#c8c8c8';ctx.fillRect(0,0,600,440);
          ctx.strokeStyle='#232323';ctx.lineWidth=8;ctx.lineCap='square';
          const p=(x,y)=>[600*(.5+((x-45)/990-.5)*.98-.02),440*(.5+((y-45)/840-.5)*1.08+.025)];
          for(const [x,y,x2,y2] of [[607,51,607,185],[470,185,1011,185],[470,185,470,455],[740,185,740,726],[67,455,1011,455],[202,455,202,727],[202,727,740,727]]){
            ctx.beginPath();ctx.moveTo(...p(x,y));ctx.lineTo(...p(x2,y2));ctx.stroke();
          }
          const [sx,sy]=p(655,323);ctx.fillStyle='#594640';ctx.fillRect(sx-25,sy-16,50,32);
          ctx.fillStyle='#bb28cc';ctx.beginPath();ctx.arc(sx-11,sy+42,13,0,Math.PI*2);ctx.fill();
          const legacyPhoto=await new Promise(r=>c.toBlob(r,'image/jpeg'));
          const legacyActor={x:(sx-11)/600,y:(sy+42)/440,r:.022};
          await TombWorldRecap.reset();
          TombWorldRecap.record('battle',{id:'setup',actionId:'setup'},async()=>({photo,status:'confirmed'}));
          TombWorldRecap.record('battle',{id:'1:1:player:p:1',actionId:'move',actionName:'Reposition',actorName:'Player',turn:1,apBefore:3,apRemaining:2,side:'player'},async()=>({photo:arrived,status:'confirmed',origin:{x:.2,y:.4},actor:{x:.5,y:.4}}));
          TombWorldRecap.record('battle',{id:'1:2:npo:n:1',actionId:'reposition',actionName:'Reposition',actorName:'Enemy',turn:1,apBefore:2,apRemaining:1,side:'npo'},async()=>({photo:nArrived,beforePhoto:arrived,status:'confirmed',origin:{x:.7,y:.4},actor:{x:.8,y:.4}}));
          TombWorldRecap.record('battle',{id:'1:3:npo:n:1',actionId:'shoot',actionName:'Shoot',actorName:'Enemy',turn:1,apBefore:2,apRemaining:1,side:'npo',summary:'Player · 11 damage'},async()=>({photo:removed,status:'captured',actor:{x:.8,y:.4},targets:[{x:.5,y:.4}]}));
          TombWorldRecap.record('battle',{id:'1:4:player:p:1',actionId:'breach',actionName:'Breach',actorName:'Player',turn:1,side:'player'},async()=>({photo:wallAfter,beforePhoto:wallBefore,status:'captured',actor:{x:.2,y:.65},breach:{kind:'wall',target:{x:.3,y:.65,r:.034}}}));
          TombWorldRecap.record('battle',{id:'1:5:player:p:1',actionId:'breach',actionName:'Breach Sarcophagus',actorName:'Player',turn:1,side:'player'},async()=>({photo:wallAfter,beforePhoto:wallAfter,status:'captured',actor:{x:.4,y:.65},breach:{kind:'sarcophagus',target:{x:.5,y:.65,r:.045},before:14,after:20}}));
          TombWorldRecap.record('battle',{id:'1:6:player:p:1',actionId:'breach',actionName:'Breach Sarcophagus',actorName:'Player',missionId:'destroy-sarcophagus',turn:1,side:'player'},async()=>({photo:legacyPhoto,beforePhoto:legacyPhoto,status:'captured',actor:legacyActor}));
          TombWorldRecap.record('battle',{id:'2:reinforcements',actionId:'reinforcements',actionName:'Reinforcements Arrived',summary:'2 NPOs added to the battlefield',turn:2,side:'npo'},async()=>({photo:await boardPhoto(.2,.8),status:'confirmed',arrivals:[{x:.2,y:.4,r:.024},{x:.8,y:.4,r:.024}]}));
          await TombWorldRecap.settle();
        }""")
        page.reload()
        assert page.evaluate("async()=>{const r=await TombWorldRecap.load('battle');return r.length===8&&r[0].actionId==='setup'&&r[1].origin.x===.2&&r[3].targets.length===1&&!r[3].shots&&!r[3].casualties&&r[4].breach.target.x===.3&&r[5].breach.after===20&&!r[6].breach&&r[7].arrivals.length===2&&r.every(f=>f.photo.size>0)}")
        assert not page.evaluate("async()=> (await TombWorldRecap.load('other')).length")
        assert page.evaluate("async()=>{const a=await TombWorldRecap.listArchives();return a.length===1&&a[0].id==='battle'&&a[0].actions===7&&a[0].photos===8}")
        page.evaluate("""()=>{
          window.MediaRecorder=class extends MediaRecorder{
            constructor(stream,options){super(stream,options);window.recapBitrate=options.videoBitsPerSecond;}
          };
          document.querySelector('#start').onclick=async()=>{
          try{
          window.slideStarts={};let delayed=false;
          window.introText=[];
          const stroke=CanvasRenderingContext2D.prototype.strokeText;
          CanvasRenderingContext2D.prototype.strokeText=function(t,x,y,...args){
            if(x===600&&(y===704||y===746))window.introText.push({t,x,y,color:this.strokeStyle,width:this.lineWidth});
            return stroke.call(this,t,x,y,...args);
          };
          const result=await TombWorldRecap.createVideo('battle',{missionId:'fake',missionName:'Test Mission',outcome:'victory'},{onProgress:info=>{
            if(info.slideIndex!==undefined)window.slideStarts[info.slideIndex]??=info.slideStart;
            // Simulate an overloaded phone at the end of the setup slide.
            // The old absolute-clock loop skipped the next origin entirely.
            if(info.slideIndex===0&&info.elapsed-info.slideStart>1.6&&!delayed){
              delayed=true;const until=performance.now()+1500;while(performance.now()<until){}
            }
          }});
          const v=document.createElement('video');v.src=result.url;v.muted=true;document.body.append(v);
          await new Promise((resolve,reject)=>{v.onloadedmetadata=resolve;v.onerror=()=>reject(new Error('Could not play output'))});
          window.exportBlob=result.blob;window.exportResult={size:result.blob.size,type:result.blob.type,duration:result.duration,width:v.videoWidth,height:v.videoHeight};
          }catch(e){window.exportError=e.message;}
        }}""")
        page.locator('#start').click()
        page.wait_for_function('window.exportResult||window.exportError',timeout=90000)
        result=page.evaluate('window.exportResult||window.exportError')
        assert isinstance(result,dict),result
        assert result['size']>10000 and result['duration']>=22 and result['width']==1920 and result['height']==1280,result
        assert page.evaluate('window.recapBitrate')==8_000_000
        starts=page.evaluate('window.slideStarts')
        assert len(starts)==28,starts
        assert 1.97<=starts['0']-starts['-1']<=2.2,starts
        assert starts['1']-starts['0']>=3.0,starts
        date=page.evaluate("async()=>{const first=(await TombWorldRecap.load('battle'))[0];return new Date(first.recordedDate+'T00:00:00Z').toLocaleDateString('en-US',{dateStyle:'long',timeZone:'UTC'})}")
        intro_text=page.evaluate('window.introText')
        assert any(entry['t']=='Test Mission' and entry['y']==704 and entry['color']=='#000000' and entry['width']==5 for entry in intro_text),intro_text
        assert any(entry['t']==date and entry['y']==746 for entry in intro_text),intro_text
        for i,minimum in enumerate([2,.75,.75,.75,.75,.75,.75,.75,.5,.75,.75,.75,.75,.75,.5,.75,.75,.75,.5,.75,.75,.75,.5,.75,.75,2]):
            assert starts[str(i+1)]-starts[str(i)]>=minimum-.03,starts
        # Inspect the encoded container when ffprobe is available (CI). This
        # catches accidental silent exports even if the video itself plays.
        if shutil.which('ffprobe'):
            encoded=page.evaluate("""()=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(',').at(-1));reader.onerror=reject;reader.readAsDataURL(window.exportBlob);})""")
            with tempfile.NamedTemporaryFile(suffix='.mp4' if 'mp4' in result['type'] else '.webm') as video:
                video.write(base64.b64decode(encoded));video.flush()
                probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',video.name]))
                assert {s['codec_type'] for s in probe['streams']} >= {'audio','video'},probe
                assert any(s.get('width')==1920 and s.get('height')==1280 for s in probe['streams']),probe
                if shutil.which('ffmpeg'):
                    # Verify the encoded photographs and overlay colours, not
                    # merely the timeline. Sample inside each 750 ms stage.
                    def pixels_at(seconds):
                        return subprocess.check_output(['ffmpeg','-v','error','-i',video.name,'-ss',str(seconds),'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-threads','1','-'])
                    def patch_has(pixels,x,y,predicate,radius=5):
                        # Keep the logical coordinates of the original 1200x800
                        # layout while sampling the actual 1920x1280 encoded pixels.
                        scale=result['width']/1200
                        return any(predicate(*pixels[(yy*result['width']+xx)*3:(yy*result['width']+xx)*3+3])
                                   for yy in range(round((y-radius)*scale),round((y+radius)*scale)+1)
                                   for xx in range(round((x-radius)*scale),round((x+radius)*scale)+1))
                    red=lambda r,g,b:r>155 and g<95 and b<95
                    blue=lambda r,g,b:b>170 and g>135 and b>r+45
                    yellow=lambda r,g,b:r>180 and g>145 and b<160 and r>b+55
                    white=lambda r,g,b:min(r,g,b)>205
                    green=lambda r,g,b:g>180 and g>r+50 and g>b+30
                    purple=lambda r,g,b:r>110 and g<110 and b>130
                    frame_at=lambda i:pixels_at(starts[str(i)]+.33)
                    title,preset=frame_at(-1),frame_at(0)
                    # The title is the selected full-screen artwork, not a
                    # labelled photograph. Check encoded pixels in its corner
                    # and compare the open area of the deployment header.
                    reference=subprocess.check_output(['ffmpeg','-v','error','-i',str(ROOT/'Assets/Images/recap-intro.jpg'),'-vf','scale=1920:1280','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-threads','1','-'])
                    width=result['width']
                    for x,y in [(100,110),(600,170),(1100,300)]:
                        offset=(round(y*1.6)*width+round(x*1.6))*3
                        assert max(abs(a-b) for a,b in zip(title[offset:offset+3],reference[offset:offset+3]))<50
                    assert not patch_has(preset,850,24,green,15)
                    before,route,arrival,skull,after=(frame_at(i) for i in (1,2,3,11,12))
                    assert patch_has(before,342,322,red) and patch_has(before,342,301,blue)
                    assert patch_has(route,342,322,red) and not patch_has(route,600,322,red)
                    assert not any(patch_has(route,x,24,green,8) for x in range(660,1180,10)), 'No upper-right movement/prior photo label'
                    assert patch_has(route,600,301,yellow) and not patch_has(route,600,322,yellow)
                    assert patch_has(arrival,600,322,red) and patch_has(arrival,600,301,blue)
                    assert not patch_has(arrival,342,322,red) and not patch_has(arrival,342,301,yellow)
                    n_before,n_route,n_arrival,n_activation=(frame_at(i) for i in (4,5,6,7))
                    assert patch_has(n_before,772,322,purple) and patch_has(n_before,772,301,green)
                    assert not patch_has(n_before,858,301,yellow)
                    assert patch_has(n_route,772,301,green) and patch_has(n_route,858,301,yellow)
                    assert patch_has(n_arrival,858,322,purple) and patch_has(n_arrival,858,301,green)
                    assert patch_has(n_activation,858,301,green) and not patch_has(n_activation,600,301,green)
                    lock,fire,impact=(frame_at(i) for i in (8,9,10))
                    # At target lock the red brackets must be present, but the
                    # line between shooter and target must still be empty.
                    assert patch_has(lock,570,292,red,12)
                    assert not patch_has(lock,730,322,red,5)
                    assert patch_has(fire,730,322,red,7), 'The firing arrow must be red'
                    assert patch_has(impact,600,287,white,12), 'White Eliminated text must appear above the final target'
                    assert not patch_has(impact,600,287,lambda r,g,b:r>160 and r>g+55 and r>b+55,10), 'Do not show red damage on a lethal hit'
                    assert not patch_has(impact,730,322,red,5)
                    assert patch_has(skull,600,316,white,12), 'Skull stage must appear in the encoded video'
                    assert not patch_has(after,600,322,red) and not patch_has(after,600,316,white,12)
                    wall_lock,wall_impact,wall_result,sarc_result=(frame_at(i) for i in (14,15,16,20))
                    assert patch_has(wall_lock,428,450,yellow,9), 'Amber wall target visible before breaching'
                    orange=lambda r,g,b:r>175 and r>g+30 and g>b+25
                    assert patch_has(wall_impact,428,430,orange,13), 'Animated blast visible at the wall'
                    assert patch_has(wall_result,428,450,green,9), 'Breached opening marked green'
                    assert patch_has(sarc_result,600,440,green,10), 'Sarcophagus target and completed result are visible'
                    legacy_lock,legacy_impact,legacy_result=(frame_at(i) for i in (22,23,24))
                    # Correct recovered terrain centre is around (680,286)
                    # and the attacker is below it around (665,346).
                    assert patch_has(legacy_lock,680,242,red,12), 'Legacy sarcophagus receives a red target ring'
                    assert not patch_has(legacy_lock,680,242,yellow,12), 'No amber ring or arrow around the sarcophagus'
                    assert patch_has(legacy_impact,680,222,orange,15), 'Blast appears on the recovered sarcophagus'
                    assert not patch_has(legacy_impact,665,395,orange,10), 'No blast centred on the attacker'
                    assert patch_has(legacy_result,680,242,green,12), 'Legacy sarcophagus result highlights the recovered objective'
                    arrival_frame=frame_at(25)
                    assert patch_has(arrival_frame,342,301,green,7) and patch_has(arrival_frame,858,301,green,7), 'All reinforcement positions receive green rings'
                    assert patch_has(arrival_frame,858,293,white,12), 'White group label is visible on the arrival photo'




        # Simulate a running iPad audio context whose clock never advances.
        assert page.evaluate('''async()=>{
          const Original=window.AudioContext;
          window.AudioContext=class extends Original {get currentTime(){return 0;}};
          try{await TombWorldRecap.createVideo('battle',{missionId:'fake',outcome:'victory'});return false;}
          catch(error){return error.message.includes('stalled')&&(await TombWorldRecap.load('battle')).length===8;}
          finally{window.AudioContext=Original;}
        }''')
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
