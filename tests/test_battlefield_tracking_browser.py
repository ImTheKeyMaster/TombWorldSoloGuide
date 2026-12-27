"""Synthetic-photo workflow through calibration, identity, terrain, decision and tracking."""
from pathlib import Path
import base64
import struct
import zlib
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]

def image(actor_x=100, actor_y=100, player_x=150, turned=False, player_turned=False, reinforcement=False, player_pixel_only=False):
    w=h=300
    rows=bytearray()
    for y in range(h):
        rows.append(0)
        for x in range(w):
            cx,cy=(actor_x,actor_y) if (x-actor_x)**2+(y-actor_y)**2<8**2 else ((player_x,100) if (x-player_x)**2+(y-100)**2<8**2 else (0,0))
            if reinforcement and (x-200)**2+(y-100)**2<8**2:cx,cy=200,100
            if player_pixel_only and (cx,cy)==(player_x,100):cx,cy=0,0
            if player_pixel_only and abs(x-player_x)<6 and abs(y-100)<6:
                rows.extend((55,210,75));continue
            if (turned and (cx,cy)==(actor_x,actor_y)) or (player_turned and (cx,cy)==(player_x,100)):
                rows.extend((180+(y-cy)*5,100+(x-cx)*5,55))
            else:
                rows.extend((100+(x-cx)*8,100+(y-cy)*8,190) if cx else (30,30,30))
    def chunk(k,d):return struct.pack(">I",len(d))+k+d+struct.pack(">I",zlib.crc32(k+d))
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,2,0,0,0))+chunk(b"IDAT",zlib.compress(rows))+chunk(b"IEND",b"")

with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":390,"height":844},has_touch=True)
    errors=[]
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.set_content('<html data-experimental="off" data-camera="on"><body><div id="host"></div></body></html>')
    for f in ["styles.css","battlefield-recon.css","battlefield-tracking.css"]:page.add_style_tag(path=str(ROOT/f))
    page.add_script_tag(path=str(ROOT/"camera-feed.js"))
    page.add_script_tag(path=str(ROOT/"battlefield-tracking.js"))
    # Simulate the same-origin camera bridge. No upload input is used.
    page.evaluate("""data => {window.cameraFrame=Uint8Array.from(atob(data), c=>c.charCodeAt(0));window.captureCount=0;window.fetch=async url=>{if(url!=='./api/camera/frame')throw Error('Unexpected request');captureCount++;return new Response(cameraFrame,{headers:{'Content-Type':'image/png'}})}}""",base64.b64encode(image()).decode())
    page.evaluate("() => {window.overlayLabels=[];window.overlayAnchors=[];const original=CanvasRenderingContext2D.prototype.fillText;CanvasRenderingContext2D.prototype.fillText=function(text,...args){overlayLabels.push(String(text));overlayAnchors.push([String(text),...args]);return original.call(this,text,...args)};}")
    page.evaluate("""window.reconConfig={defaultPerspective:0,token:{},turn:1,scanKey:'1',activated:[],ready:['n:a'],models:[{key:'n:a',side:'npo',name:'Warrior',base:32,ready:true,move:6,ap:2,canShoot:true,range:12,focus:'shoot',wounds:9},{key:'p:b',side:'player',name:'Gunner',base:32,order:'Engage',wounds:5}],valid:()=>true,actionOrder:()=>['Shoot','Reposition'],manual:()=>{window.manual=true},accept:(p,snapshot)=>{window.accepted=p;window.acceptedSnapshot=snapshot}}""")
    # Use the same existing reference assets as the app, not generated artwork.
    portraits=['data:image/webp;base64,'+base64.b64encode((ROOT/'Assets/Images/TombUI/NecronActivation/canoptek-tomb-crawler-1.webp').read_bytes()).decode(),
               'data:image/png;base64,'+base64.b64encode((ROOT/'Assets/Images/TombUI/Deathwatch/Deathwatch_gunner.png').read_bytes()).decode()]
    page.evaluate("(portraits)=>reconConfig.models.forEach((m,i)=>m.portrait=portraits[i])",portraits)
    # Reject genuinely missing metadata rather than guessing a base or making
    # the player enter it. The camera must remain idle for an invalid roster.
    assert page.evaluate("""()=>{try{TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,models:[{...reconConfig.models[0],base:null}]});return false}catch(e){return e.message.includes('base dimensions')&&captureCount===0}}""")
    page.evaluate("TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    assert page.locator('input[type=file]').count()==0
    page.get_by_text('Confirm Board Area',exact=True).wait_for()
    assert 'Perspective not corrected' in page.locator('.rt-status').inner_text()
    assert 'Manual crop' in page.locator('.rt-camera-state').inner_text()
    assert page.evaluate("captureCount>=3")
    # Mobile capture displays the photo directly below the compact refresh row.
    assert page.evaluate("""()=>{
        const box=q=>document.querySelector(q).getBoundingClientRect();
        const refresh=box('.rt-refresh'),connection=box('.rt-camera-settings'),photo=box('.recon-frame');
        return connection.x>=refresh.right&&Math.abs(refresh.top-connection.top)<6&&photo.top>=refresh.bottom;
    }""")
    # The settings stay open and provide immediate feedback on direct connection,
    # including a browser-blocked request, followed by a successful retry.
    page.evaluate("""()=>{window.fetch=async url=>{window.lastFeed=url;throw Error('Failed to fetch')}}""")
    assert page.locator('.rt-camera-settings').get_attribute('open') is None
    page.get_by_text('Camera Connection',exact=True).click()
    connection=page.locator('.rt-camera-settings')
    # Opening the complete connection panel must not put it ahead of the photo.
    page.wait_for_function("""()=>{
        const box=q=>document.querySelector(q).getBoundingClientRect();
        const refresh=box('.rt-refresh'),photo=box('.recon-frame'),controls=box('.rt-controls'),settings=box('.rt-camera-settings');
        return photo.top>=refresh.bottom&&photo.top-refresh.bottom<12&&settings.top>=controls.bottom&&photo.width>250;
    }""")
    feedback=connection.locator('.rt-camera-config-status')
    assert connection.locator('input[type=url]').input_value()=='http://10.10.10.1:8080/?action=snapshot&n=21'
    connection.locator('input[type=url]').fill('http://10.10.10.1/')
    page.get_by_text('Connect Directly',exact=True).click()
    page.wait_for_function("document.querySelector('.rt-camera-config-status').textContent.includes('Direct feed blocked or unreachable.')")
    assert connection.get_attribute('open') is not None
    assert page.evaluate("lastFeed==='http://10.10.10.1:8080/?action=snapshot&n=21'")
    page.evaluate("""()=>{window.fetch=async url=>{window.lastFeed=url;captureCount++;if(!window.feedReleased)await new Promise(r=>window.releaseFeed=r);return new Response(cameraFrame,{headers:{'Content-Type':'image/png'}})}}""")
    page.get_by_text('Connect Directly',exact=True).click()
    assert feedback.is_visible() and feedback.inner_text()=='Connecting to overhead camera…'
    page.evaluate("window.feedReleased=true;window.releaseFeed()")
    page.get_by_text('Confirm Board Area',exact=True).wait_for()
    assert feedback.is_visible() and feedback.inner_text()=='Camera connected. Stable image captured.'
    page.get_by_text('Use Camera Bridge',exact=True).click()
    page.get_by_text('Confirm Board Area',exact=True).wait_for()
    assert page.evaluate("lastFeed==='./api/camera/frame'")
    page.get_by_text('Camera Connection',exact=True).click()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")

    canvas=page.locator(".recon-frame canvas")
    def tap(x,y):
        b=canvas.bounding_box()
        canvas.click(position={"x":b["width"]*x/300,"y":b["height"]*y/300})
    assert page.get_by_text("Width (in)",exact=True).count()==0
    assert page.get_by_text("Height (in)",exact=True).count()==0
    # Drag a corner inward, move the frame, then rotate twice to restore orientation.
    b=canvas.bounding_box()
    page.mouse.move(b["x"]+b["width"]*.06,b["y"]+b["height"]*.18)
    page.mouse.down()
    page.mouse.move(b["x"]+b["width"]*.08,b["y"]+b["height"]*.20,steps=5)
    page.mouse.up()
    # A non-setup scan that needs board calibration also allows live positioning.
    # Reload the same fixture to restore the initial crop after exercising drag.
    before=page.evaluate('captureCount')
    page.get_by_text('Live Preview',exact=True).tap()
    page.get_by_text('Capture Board',exact=True).wait_for()
    page.locator('.rt-capture-preview img').wait_for(state='visible')
    page.wait_for_function(f'captureCount>={before+3}')
    assert page.get_by_text('Confirm Board Area',exact=True).is_hidden()
    page.get_by_text('Capture Board',exact=True).tap()
    page.get_by_text('Confirm Board Area',exact=True).wait_for()
    page.get_by_text("Confirm Board Area",exact=True).click()
    assert page.evaluate("document.querySelector('canvas').width===600&&document.querySelector('canvas').height===440")
    # Exercise the identification screen inside the actual production dialog.
    page.evaluate("""() => {
        const host=document.querySelector('#host'),dialog=document.createElement('dialog');
        dialog.id='modal';dialog.className='modal';
        dialog.innerHTML='<div id="modalBody"><div class="modal-inner"><h2 id="modalTitle">Battlefield Recon</h2></div></div>';
        document.body.append(dialog);dialog.querySelector('.modal-inner').append(host);dialog.showModal();
        document.documentElement.dataset.ui='tomb';
    }""")
    identity=page.locator('.rt-identify')
    progress=identity.locator('.rt-identify-progress')
    portrait=identity.locator('img')
    prev=identity.get_by_role('button',name='Previous miniature')
    next_model=identity.get_by_role('button',name='Next miniature')
    assert identity.is_visible() and progress.inner_text()=='0/2 identified'
    assert page.get_by_text('Base diameter (mm)',exact=True).count()==0
    assert page.locator('select[aria-label="Operative to identify"]').count()==0
    page.wait_for_function("document.querySelector('.rt-identify img').naturalWidth>0")
    assert portrait.get_attribute('alt')=='Warrior'
    assert prev.is_disabled()
    next_model.click()
    assert identity.get_attribute('data-model-key')=='p:b' and next_model.is_disabled()
    assert portrait.get_attribute('src')==portraits[1]
    assert progress.inner_text()=='0/2 identified'
    prev.click()
    assert portrait.get_attribute('src')==portraits[0]
    for height in [844,740]:
        page.set_viewport_size({"width":390,"height":height})
        assert page.evaluate("""()=>{
            const box=q=>document.querySelector(q).getBoundingClientRect();
            const portrait=box('.rt-identify-portrait'),photo=box('.recon-frame'),manual=box('.rt-manual');
            return portrait.height>=80&&portrait.bottom<=photo.top&&photo.width>260&&photo.bottom<=manual.top&&manual.bottom<=innerHeight&&document.documentElement.scrollWidth<=innerWidth;
        }"""), page.locator('#modal').bounding_box()
    page.set_viewport_size({"width":390,"height":844})
    # Blank floor and a near-base miss must leave the selection unchanged.
    for x,y in [(35,35),(105,73)]:
        tap(x,y)
        assert 'No miniature detected' in page.locator('.rt-status').inner_text()
        assert page.locator('.rt-identify').get_attribute('data-model-key')=='n:a'
        assert page.get_by_text('Confirm Operative Positions',exact=True).count()==0
    # Tap off-centre but within the actual base; rendered ring must fit the base.
    page.evaluate("() => {window.rings=[];const arc=CanvasRenderingContext2D.prototype.arc;CanvasRenderingContext2D.prototype.arc=function(x,y,r,...args){rings.push([x,y,r]);return arc.call(this,x,y,r,...args)};}")
    # Hold and slide on the actual touchscreen to aim at an operative. The
    # magnifier must stay out of the way and follow the finger without selecting
    # early, then select once at the release point using the existing rim fit.
    assert canvas.evaluate("el=>getComputedStyle(el).touchAction==='none'")
    selection_touch=page.context.new_cdp_session(page)
    selection_loupe=page.locator('.rt-drag-loupe')
    def selection_point(x,y):
        b=canvas.bounding_box()
        return {"x":b["x"]+b["width"]*x/300,"y":b["y"]+b["height"]*y/300}
    def selection_gesture(kind,x=None,y=None):
        selection_touch.send("Input.dispatchTouchEvent",{"type":kind,"touchPoints":[] if x is None else [selection_point(x,y)]})
    def check_selection_loupe(x,y):
        assert selection_loupe.is_visible()
        box=selection_loupe.bounding_box();finger=selection_point(x,y)
        assert box['width']>=100 and box['height']==box['width']
        assert box['x']>=0 and box['y']>=0 and box['x']+box['width']<=390 and box['y']+box['height']<=844
        assert not (box['x']-20<finger['x']<box['x']+box['width']+20 and box['y']-20<finger['y']<box['y']+box['height']+20)
        assert selection_loupe.evaluate("el=>getComputedStyle(el).pointerEvents==='none'")
        assert abs(float(selection_loupe.get_attribute('data-center-x'))-x*2)<2
        assert abs(float(selection_loupe.get_attribute('data-center-y'))-y*440/300)<2
        assert progress.inner_text()=='0/2 identified'
    before_captures=page.evaluate('captureCount')
    selection_gesture('touchStart',97,75);check_selection_loupe(97,75)
    selection_gesture('touchCancel')
    assert not selection_loupe.is_visible() and progress.inner_text()=='0/2 identified'
    # Release outside the board to cancel without accidentally assigning a base.
    selection_gesture('touchStart',97,75);check_selection_loupe(97,75)
    selection_gesture('touchMove',-8,75)
    assert not selection_loupe.is_visible()
    selection_gesture('touchEnd')
    assert progress.inner_text()=='0/2 identified'
    # Begin on blank floor and slide over the actual miniature.
    selection_gesture('touchStart',35,35);check_selection_loupe(35,35)
    selection_gesture('touchMove',97,75);check_selection_loupe(97,75)
    # Check actual miniature pixels are present in the enlarged photograph.
    assert selection_loupe.evaluate("""el=>{
        const data=el.getContext('2d').getImageData(0,0,el.width,el.height).data;
        let count=0;for(let i=0;i<data.length;i+=4)if(data[i+2]>data[i]+30&&data[i+2]>data[i+1]+30)count++;
        return count>10;
    }""")
    selection_gesture('touchEnd')
    assert not selection_loupe.is_visible() and page.evaluate('captureCount')==before_captures
    assert page.locator('.rt-identify').get_attribute('data-model-key')=='p:b'
    assert page.evaluate("rings.some(([x,y,r])=>Math.abs(x-186)<3&&Math.abs(y-107)<3&&r>=15&&r<=21)")
    assert progress.inner_text()=='1/2 identified'
    assert portrait.get_attribute('src')==portraits[1]
    tap(93,73)
    assert 'already identified' in page.locator('.rt-status').inner_text()
    assert progress.inner_text()=='1/2 identified'
    prev.click()
    assert identity.get_attribute('data-model-key')=='n:a'
    assert 'correct this miniature' in page.locator('.rt-status').inner_text()
    next_model.click()
    # A regular quick touch still selects exactly once.
    b=canvas.bounding_box()
    canvas.tap(position={"x":b["width"]*150/300,"y":b["height"]*73/300})
    assert not selection_loupe.is_visible() and progress.inner_text()=='2/2 identified'
    prev.click()
    tap(93,73)
    assert progress.inner_text()=='2/2 identified'
    assert page.get_by_text("Confirm Operative Positions",exact=True).is_visible()
    # Return the host to the original fixture before the remaining workflow tests.
    page.evaluate("()=>{const dialog=document.querySelector('#modal');dialog.close();document.body.append(document.querySelector('#host'));dialog.remove();delete document.documentElement.dataset.ui;}")
    page.get_by_text("Confirm Operative Positions",exact=True).click()
    page.locator(".rt-check input").check()
    page.get_by_text("Assess Battlefield",exact=True).click()
    assert 'Next:' not in page.locator('.rt-recommendation').inner_text()
    assert page.evaluate("overlayLabels.includes('2 ATTACK TARGET') && !overlayLabels.some(t=>t.includes('MOVE HERE'))")
    page.get_by_text("Resolve Shoot",exact=True).click()
    assert page.evaluate("window.accepted.id")=="shoot"
    assert page.evaluate("window.accepted.target")=="p:b"
    assert page.evaluate("window.accepted.movementConfirmed") is False
    assert '2 AP · 1 after Shoot' in page.locator('.rt-recommendation').inner_text()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    # A measurement-only scan uses the newly matched image without choosing an NPO.
    page.evaluate("""TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,measure:true,changedKeys:['p:b'],complete:snapshot=>window.measured=snapshot})""")
    page.wait_for_function("window.measured && measured['n:a'] && measured['p:b']")
    assert page.evaluate("TombWorldReconTracking.withinRange(measured,'n:a','p:b',2)") is False
    assert page.evaluate("TombWorldReconTracking.withinRange(measured,'n:a','p:b',8)") is True
    assert page.get_by_text("Resolve Shoot",exact=True).count()==0
    # New models must be identified rather than silently omitted from the scan.
    page.evaluate("data=>window.cameraFrame=Uint8Array.from(atob(data),c=>c.charCodeAt(0))",base64.b64encode(image(reinforcement=True)).decode())
    page.evaluate("""()=>{window.newNpoArrivals=[];window.reinforcedConfig={...reconConfig,measure:true,identifyAll:true,ready:['n:a','n:c'],changedKeys:['n:c'],onNewNpos:keys=>window.newNpoArrivals.push(keys),models:[...reconConfig.models,{...reconConfig.models[0],key:'n:c',name:'Reinforcement'}],complete:snapshot=>window.reinforced=snapshot};TombWorldReconTracking.open(document.querySelector('#host'),reinforcedConfig)}""")
    page.locator('.rt-identify').wait_for(state='visible')
    assert 'Reinforcement' in page.locator('.rt-identify-name').inner_text()
    assert page.locator('.rt-identify-progress').inner_text()=='2/3 identified'
    assert page.evaluate("window.reinforced===undefined")
    tap(207,73)
    if page.get_by_text('Confirm Miniature Position',exact=True).is_visible():
        page.get_by_text('Confirm Miniature Position',exact=True).click()
    page.get_by_text('Confirm Operative Positions',exact=True).click()
    page.wait_for_function("window.reinforced && reinforced['n:a'] && reinforced['p:b'] && reinforced['n:c']")
    assert page.evaluate("newNpoArrivals")==[['n:c']], 'Only the new NPO identity is reported'
    assert page.evaluate("""async()=>{
      const before=captureCount,signal=new AbortController().signal;
      const shot=await TombWorldReconTracking.prepareRecapCapture({token:reconConfig.token,arrivalKeys:['n:c','n:a']})(signal);
      const missing=await TombWorldReconTracking.prepareRecapCapture({token:reconConfig.token,arrivalKeys:['n:missing']})(signal);
      return shot.status==='confirmed'&&shot.photo.size>0&&shot.arrivals.length===2&&Math.abs(shot.arrivals[0].x-reinforced['n:c'].x/30)<.015&&Math.abs(shot.arrivals[1].x-reinforced['n:a'].x/30)<.015&&missing.status==='unavailable'&&captureCount===before;
    }"""), 'Arrival scenes reuse a confirmed photograph and cannot invent a position'

    # Shooting must also identify a previously unknown target before mapping it.
    page.evaluate("""()=>{TombWorldReconTracking.invalidatePosition(reconConfig.token,'n:c');TombWorldReconTracking.open(document.querySelector('#host'),{...reinforcedConfig,targeting:true,identifyAll:false,complete:(snapshot,control,targeting)=>window.reinforcedTargeting=targeting})}""")
    page.locator('.rt-identify').wait_for(state='visible')
    assert page.locator('.rt-identify-progress').inner_text()=='2/3 identified'
    assert page.evaluate("window.reinforcedTargeting===undefined")
    tap(207,73)
    if page.get_by_text('Confirm Miniature Position',exact=True).is_visible():
        page.get_by_text('Confirm Miniature Position',exact=True).click()
    page.get_by_text('Confirm Operative Positions',exact=True).click()
    page.wait_for_function("window.reinforcedTargeting?.positions['n:c']")
    assert page.evaluate('newNpoArrivals')==[['n:c']], 'A repeated scan must not create another arrival'
    page.evaluate("data=>window.cameraFrame=Uint8Array.from(atob(data),c=>c.charCodeAt(0))",base64.b64encode(image()).decode())
    page.evaluate("TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    # Repeat photo: skip crop and review, show the action and target.
    page.get_by_text("Resolve Shoot",exact=True).wait_for()
    assert page.locator('.rt-refresh').text_content()=='Refresh Camera'
    assert not page.locator('.rt-refresh').is_visible()
    assert page.get_by_text('Live Preview',exact=True).count()==0
    assert page.get_by_text("Confirm Board Area",exact=True).count()==0
    assert page.get_by_text("Review Terrain & Assess",exact=True).count()==0
    assert page.locator('.rt-recommendation').is_visible()
    for value in ['Warrior','Shoot','Gunner']:
        assert value in page.locator('.rt-recommendation').inner_text()
    assert page.locator('.rt-tactical-details').get_attribute('open') is None
    assert 'Tactical Intent' in page.locator('.rt-tactical-details').text_content()
    page.get_by_text("Review / Correct Models",exact=True).click()
    assert page.locator('.rt-identify').is_visible()
    assert page.locator('select[aria-label="Operative to identify"]').count()==0
    for name in ["Review Mission Layout","Adjust Board Crop","Clear Selected Marker"]:
        assert page.get_by_text(name,exact=True).count()==0
    page.get_by_text("Confirm Operative Positions",exact=True).click()
    page.get_by_text("Resolve Shoot",exact=True).wait_for()
    assert page.get_by_text("Review Mission Layout",exact=True).count()==0
    assert page.get_by_text("Resolve Shoot",exact=True).is_enabled()
    page.get_by_text("Use Manual Guide",exact=True).click()
    assert page.evaluate("window.manual")
    page.evaluate("reconConfig={...reconConfig,token:{},turn:0,setup:true,models:reconConfig.models.map(m=>({...m,portrait:''})),complete:()=>{window.setupDone=true}};TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.get_by_text("Confirm Board Area",exact=True).wait_for()
    assert page.locator(".rt-manual").count()==0
    assert page.get_by_text("Rotate 90°",exact=True).is_visible()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    page.get_by_text("Confirm Board Area",exact=True).click()
    assert page.locator('.rt-identify-portrait span').is_visible()
    assert not page.locator('.rt-identify-portrait img').is_visible()
    tap(93,73);tap(150,73)
    assert page.get_by_text('Current tabletop order',exact=True).count()==0
    page.get_by_text("Confirm Operative Positions",exact=True).click()
    page.locator(".rt-check input").check()
    page.get_by_text("Finish Recon Setup",exact=True).click()
    assert page.evaluate("window.setupDone===true")
    # Exercise the terrain magnifier in the production dialog, including
    # its scrolling and clipping rules rather than a bare photo fixture.
    page.evaluate("""() => {
        const host=document.querySelector('#host'),dialog=document.createElement('dialog');
        dialog.id='modal';dialog.className='modal';
        dialog.innerHTML='<div id="modalBody"><div class="modal-inner"><h2 id="modalTitle">Battlefield Recon</h2></div></div>';
        document.body.append(dialog);dialog.querySelector('.modal-inner').append(host);dialog.showModal();
        document.documentElement.dataset.ui='tomb';
    }""")
    # A real mission ID loads a geometry overlay rather than manual marking controls.
    page.evaluate("reconConfig={...reconConfig,token:{},missionNumber:'01'};TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.get_by_text('Confirm Board Area',exact=True).click()
    page.get_by_text('Lock Connected Walls',exact=True).wait_for()
    assert page.get_by_text('Confirm Mission Layout',exact=True).count()==0
    assert page.get_by_text('Mark Wall',exact=True).count()==0
    assert page.get_by_text('Mark Objective',exact=True).count()==0
    assert page.get_by_text('Review Player Orders',exact=True).count()==0
    assert page.locator('.rt-check input').count()==0
    assert page.get_by_text('Adjust mission alignment',exact=True).count()==0
    assert page.get_by_text('Rotate Mission Layout 90°',exact=True).count()==1
    assert page.get_by_text('Auto-align Mission Layout',exact=True).count()==0
    # Drag a mission corner and then translate the whole overlay on the photo.
    import json
    # Rotate refits the selected orientation automatically.
    page.get_by_text('Rotate Mission Layout 90°',exact=True).click()
    canvas.scroll_into_view_if_needed()
    def handles():
        return json.loads(canvas.get_attribute("data-alignment-handles"))
    def logical_size():
        return canvas.evaluate("(el)=>{const t=el.getContext('2d').getTransform();return [el.width/t.a,el.height/t.d]}")
    def screen_point(x,y):
        box=canvas.bounding_box();size=logical_size()
        return box["x"]+box["width"]*x/size[0],box["y"]+box["height"]*y/size[1]
    touch=page.context.new_cdp_session(page)
    loupe=page.locator('.rt-drag-loupe')
    def check_loupe(expected_center,px,py):
        assert loupe.is_visible()
        box=loupe.bounding_box()
        assert box['width']>=100 and box['height']==box['width']
        width,height=page.viewport_size['width'],page.viewport_size['height']
        assert box['x']>=0 and box['y']>=0 and box['x']+box['width']<=width and box['y']+box['height']<=height, box
        assert not (box['x']-20<px<box['x']+box['width']+20 and box['y']-20<py<box['y']+box['height']+20), (box,px,py)
        assert loupe.evaluate("(el)=>getComputedStyle(el).pointerEvents==='none'")
        x,y=expected_center()
        assert abs(float(loupe.get_attribute('data-center-x'))-x)<.01
        assert abs(float(loupe.get_attribute('data-center-y'))-y)<.01
        # A real image preview shows the wall/terrain overlay, not a blank popup.
        assert loupe.evaluate("""el=>{
            const p=el.getContext('2d').getImageData(0,0,el.width,el.height).data;
            let count=0;for(let i=0;i<p.length;i+=4)if(p[i]>150&&p[i+1]>100&&p[i+1]<p[i]&&p[i+2]<p[i+1]-20)count++;
            return count>3;
        }""")
    def drag_map(x,y,dx,dy,*,finger=False,expected_center=None):
        canvas.scroll_into_view_if_needed()
        px,py=screen_point(x,y);ex,ey=screen_point(x+dx,y+dy)
        if not finger:
            page.mouse.move(px,py);page.mouse.down()
            if expected_center: check_loupe(expected_center,px,py)
            else: assert not loupe.is_visible()
            page.mouse.move(ex,ey,steps=6)
            if expected_center: check_loupe(expected_center,ex,ey)
            page.mouse.up();assert not loupe.is_visible()
            return
        # Real Chromium touch input exercises pointer capture and click
        # suppression, not just the desktop mouse path.
        touch.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":px,"y":py}]})
        if expected_center: check_loupe(expected_center,px,py)
        else: assert not loupe.is_visible()
        for i in range(1,7):
            tx,ty=px+(ex-px)*i/6,py+(ey-py)*i/6
            touch.send("Input.dispatchTouchEvent",{"type":"touchMove","touchPoints":[{"x":tx,"y":ty}]})
            if expected_center: check_loupe(expected_center,tx,ty)
            else: assert not loupe.is_visible()
        touch.send("Input.dispatchTouchEvent",{"type":"touchEnd","touchPoints":[]})
        assert not loupe.is_visible()
    before=handles()
    assert len(before)==4 and canvas.evaluate("(el)=>getComputedStyle(el).touchAction")=="none"
    canvas.scroll_into_view_if_needed()
    drag_map(before[0][1],before[0][2],35,25)
    resized=handles()
    assert resized[0][1]>before[0][1] and resized[0][2]>before[0][2], (before,resized,canvas.bounding_box())
    assert abs(resized[2][1]-before[2][1])<1 and abs(resized[2][2]-before[2][2])<1
    assert page.locator('.rt-check input').count()==0
    import math
    def pieces():
        return json.loads(canvas.get_attribute('data-terrain-pieces'))
    def gap(p,a,b):
        dx,dy=b['x']-a['x'],b['y']-a['y']
        t=max(0,min(1,((p[0]-a['x'])*dx+(p[1]-a['y'])*dy)/(dx*dx+dy*dy)))
        return math.hypot(p[0]-a['x']-dx*t,p[1]-a['y']-dy*t)
    def free(p,layout,frame):
        return (all(math.hypot(p[0]-x,p[1]-y)>35 for _,x,y in frame)
                and all(math.hypot(p[0]-t['x'],p[1]-t['y'])>max(18,t['r']*.65+5) for t in layout['terrain'])
                and all(gap(p,w['a'],w['b'])>18 for w in layout['walls'] if w['floating']))
    cx,cy=next((resized[0][1]+fx*(resized[2][1]-resized[0][1]),resized[0][2]+fy*(resized[2][2]-resized[0][2]))
               for fx in [.5,.35,.65,.25,.75] for fy in [.3,.5,.65,.2,.8]
               if free((resized[0][1]+fx*(resized[2][1]-resized[0][1]),resized[0][2]+fy*(resized[2][2]-resized[0][2])),pieces(),resized))
    drag_map(cx,cy,20,10)
    translated=handles()
    assert translated[0][1]>resized[0][1] and translated[0][2]>resized[0][2]
    assert page.locator('.rt-check input').count()==0
    # Two explicit editing modes: the frame is adjustable before lock, and
    # neither a missed touch nor a touch near a former handle can resize it afterward.
    original=pieces()
    page.get_by_text('Lock Connected Walls',exact=True).tap()
    assert canvas.get_attribute('data-terrain-locked')=='true'
    assert canvas.get_attribute('data-alignment-handles') is None
    assert page.get_by_text('Unlock Connected Walls',exact=True).is_visible()
    assert page.get_by_text('Rotate Mission Layout 90°',exact=True).count()==0
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    assert pieces()==original
    canvas.scroll_into_view_if_needed()
    W,H=logical_size();reach=22*W/canvas.bounding_box()['width']
    def piece_miss(p,layout):
        return (all(math.hypot(p[0]-t['x'],p[1]-t['y'])>max(reach,t['r']*.65+reach*.5)+5 for t in layout['terrain'])
                and all(gap(p,w['a'],w['b'])>reach+5 for w in layout['walls'] if w['floating']))
    empty=next((W*fx,H*fy) for fy in [.2,.4,.6,.8] for fx in [.2,.4,.6,.8] if piece_miss((W*fx,H*fy),original))
    drag_map(*empty,25,15,finger=True)
    assert pieces()==original, 'An empty touch moved locked terrain'
    # Touch-drag the wall. The global fit and other terrain stay exactly the same.
    floating=next(w for w in original['walls'] if w['floating'])
    x=(floating['a']['x']+floating['b']['x'])/2
    y=(floating['a']['y']+floating['b']['y'])/2
    def wall_center():
        w=pieces()['walls'][floating['id']]
        return (w['a']['x']+w['b']['x'])/2,(w['a']['y']+w['b']['y'])/2
    drag_map(x,y,20,-15,finger=True,expected_center=wall_center)
    wall_adjusted=pieces()
    assert abs(wall_adjusted['walls'][floating['id']]['a']['x']-floating['a']['x'])>5, (floating,wall_adjusted)
    assert [w for w in wall_adjusted['walls'] if not w['floating']]==[w for w in original['walls'] if not w['floating']]
    assert wall_adjusted['terrain']==original['terrain'] and wall_adjusted['fit']==original['fit']
    # Deliberately start outside the old tiny hit region, but within the
    # larger phone-sized target of a scatter circle.
    targets=[]
    for t in wall_adjusted['terrain']:
        d=max(10,W/55,t['r']*.65+4)+3
        for sx,sy in [(1,0),(-1,0),(0,1),(0,-1)]:
            p=(t['x']+sx*d,t['y']+sy*d)
            if (d<max(reach,t['r']*.65+reach*.5) and 40<p[0]<W-40 and 40<p[1]<H-40
                and all(math.hypot(p[0]-q['x'],p[1]-q['y'])>max(reach,q['r']*.65+reach*.5) for q in wall_adjusted['terrain'] if q['id']!=t['id'])
                and all(gap(p,w['a'],w['b'])>reach for w in wall_adjusted['walls'] if w['floating'])):
                targets.append((t,p))
    assert targets, (reach,wall_adjusted)
    t,p=targets[0]
    def scatter_center():
        marker=pieces()['terrain'][t['id']]
        return marker['x'],marker['y']
    drag_map(*p,20,12,finger=True,expected_center=scatter_center)
    edited=pieces()
    assert abs(edited['terrain'][t['id']]['x']-t['x'])>5
    assert [q for q in edited['terrain'] if q['id']!=t['id']]==[q for q in wall_adjusted['terrain'] if q['id']!=t['id']]
    assert edited['walls']==wall_adjusted['walls'] and edited['fit']==original['fit']
    # A canceled touch also removes the magnifier without moving a marker.
    canvas.scroll_into_view_if_needed()
    xy=screen_point(*scatter_center())
    touch.send("Input.dispatchTouchEvent",{"type":"touchStart","touchPoints":[{"x":xy[0],"y":xy[1]}]})
    check_loupe(scatter_center,*xy)
    touch.send("Input.dispatchTouchEvent",{"type":"touchCancel","touchPoints":[]})
    assert not loupe.is_visible() and pieces()==edited
    # Hatchway taps still work when locked, including after a touch drag.
    door=next(d for d in edited['doors'] if 20<d['x']<W-20 and 20<d['y']<H-20)
    canvas.scroll_into_view_if_needed()
    page.touchscreen.tap(*screen_point(door['x'],door['y']))
    edited_with_door=pieces()
    assert edited_with_door['doors'][door['id']]['open']!=door['open']
    assert edited_with_door['walls']==edited['walls'] and edited_with_door['terrain']==edited['terrain']
    edited=edited_with_door
    # Unlock is reversible without changing local piece edits or global fit.
    page.get_by_text('Unlock Connected Walls',exact=True).tap()
    assert handles()==translated and pieces()==edited
    assert page.get_by_text('Confirm Mission Layout',exact=True).count()==0
    page.get_by_text('Lock Connected Walls',exact=True).tap()
    assert canvas.get_attribute('data-alignment-handles') is None and pieces()==edited
    # Confirmation is one click after adjustment, with no redundant checkbox.
    assert page.get_by_text("Adjust mission alignment",exact=True).count()==0
    assert page.get_by_text("← Left",exact=True).count()==0
    page.get_by_text('Confirm Mission Layout',exact=True).click()
    assert page.locator('.rt-identify').is_visible()
    assert page.locator('select[aria-label="Operative to identify"]').count()==0
    # Complete setup and reopen with the same token; corrections must survive scans.
    tap(93,73)
    if page.get_by_text('Confirm Miniature Position',exact=True).count(): page.get_by_text('Confirm Miniature Position',exact=True).click()
    tap(150,73)
    if page.get_by_text('Confirm Miniature Position',exact=True).count(): page.get_by_text('Confirm Miniature Position',exact=True).click()
    page.get_by_text('Confirm Operative Positions',exact=True).click()
    page.evaluate("TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.get_by_text('Confirm Board Area',exact=True).click()
    page.get_by_text('Finish Recon Setup',exact=True).wait_for()
    restored=pieces()
    assert canvas.get_attribute('data-terrain-locked')=='true'
    assert restored['walls']==edited['walls'] and restored['terrain']==edited['terrain'] and restored['doors']==edited['doors'], (restored,edited)
    page.evaluate("()=>{const dialog=document.querySelector('#modal');dialog.close();document.body.append(document.querySelector('#host'));dialog.remove();delete document.documentElement.dataset.ui;}")
    # A blocked assessment must explain its cause and allow direct roster correction.
    page.evaluate("reconConfig={...reconConfig,token:{},setup:false,turn:1,missionNumber:null,actionOrder:()=>['Overcharge']};TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.get_by_text("Confirm Board Area",exact=True).click()
    tap(93,73);tap(150,73)
    page.get_by_text("Confirm Operative Positions",exact=True).click()
    page.locator(".rt-check input").check()
    page.get_by_text("Assess Battlefield",exact=True).click()
    assert "Overcharge requires a tabletop rules check" in page.locator(".rt-plan").inner_text()
    assert page.get_by_text("Resolve Shoot",exact=True).count()==0
    assert page.get_by_text("End Activation",exact=True).count()==0  # No current actor.
    page.get_by_text("Review Operative Positions",exact=True).click()
    assert page.locator('.rt-identify').is_visible()
    assert page.locator('select[aria-label="Operative to identify"]').count()==0
    # Unsupported special actions do not become a pass, even for the active NPO.
    page.evaluate("reconConfig={...reconConfig,actorKey:'n:a',models:reconConfig.models.map(m=>m.side==='npo'?{...m,ap:1}:m),completedActions:['Shoot'],endActivation:verdict=>{window.ended=verdict;return true}};TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.get_by_text("Assessment results",exact=True).wait_for()
    assert page.evaluate("window.ended===undefined")
    assert page.get_by_text("End Activation",exact=True).count()==0
    assert page.get_by_text("Use Manual Guide",exact=True).is_visible()
    # A conclusive no-action assessment forfeits AP automatically.
    page.evaluate("reconConfig={...reconConfig,actionOrder:()=>[]};TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.wait_for_function("window.ended?.code==='actions' && window.ended.actor==='n:a'")
    assert page.get_by_text("End Activation",exact=True).count()==0
    # Restore unassigned-actor fixture.
    page.evaluate("reconConfig={...reconConfig,actorKey:null,endActivation:null,completedActions:[]}")
    # A skipped higher-priority Charge must not require a separate checkbox.
    page.evaluate("reconConfig={...reconConfig,token:{},setup:false,turn:1,missionNumber:null,actorKey:null,actionOrder:(m,c,planned=[])=>[...(m.ap===2?['Charge']:[]),'Reposition','Dash'].filter(x=>!planned.includes(x.toLowerCase())),models:reconConfig.models.map(m=>m.side==='npo'?{...m,canShoot:false,focus:'fight',move:2,ap:2}:m)};TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.get_by_text("Confirm Board Area",exact=True).click()
    tap(93,73);tap(150,73)
    page.get_by_text("Confirm Operative Positions",exact=True).click()
    page.locator(".rt-check input").check()
    page.get_by_text("Assess Battlefield",exact=True).click()
    page.get_by_text("Move Complete",exact=True).wait_for()
    assert '2 AP · 1 after Reposition' in page.locator('.rt-recommendation').inner_text()
    assert 'Next: Dash' not in page.locator('.rt-recommendation').inner_text()
    assert 'Higher-priority routes not found: Charge' in page.locator('.rt-tactical-details').text_content()
    assert page.locator('.rt-check input').count()==0
    assert page.get_by_text("Move Complete",exact=True).is_enabled()
    assert page.get_by_text("Review Mission Layout",exact=True).count()==0
    assert page.evaluate("['1 ACTING NPO','2 MOVE HERE'].every(label=>overlayLabels.includes(label))")
    # Strategic goals must not put unlabeled amber circles on the current
    # move. The amber highlight is retained for explicit position review.
    def has_amber_ring():
        return page.evaluate("""()=>{
            const c=document.querySelector('.recon-frame canvas'),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
            for(let i=0;i<p.length;i+=4)if(p[i]===240&&p[i+1]===198&&p[i+2]===106)return true;
            return false;
        }""")
    assert not has_amber_ring()
    assert 'Amber:' not in page.locator('.rt-tactical-details').text_content()
    # Move the actual model to a location different from the planned endpoint.
    def set_photo(x,y=100,turned=False):
        page.evaluate("data=>{window.cameraFrame=Uint8Array.from(atob(data),c=>c.charCodeAt(0))}",base64.b64encode(image(x,y,turned=turned)).decode())
    set_photo(110)
    page.evaluate("window.accepted=null;window.acceptedSnapshot=null")
    count=page.evaluate("captureCount")
    page.get_by_text("Move Complete",exact=True).click()
    review=page.get_by_text("Confirm New Position",exact=True)
    review.wait_for()
    assert page.evaluate("window.accepted===null"), 'Movement must wait for position confirmation'
    assert page.locator('.rt-recommendation').get_by_text('Warrior · New Position',exact=True).is_visible()
    assert has_amber_ring(), 'The detected moved miniature should remain highlighted during review'
    assert page.evaluate("captureCount")==count+1, 'A completed move should take one fresh photo'
    assert page.get_by_text('Use This Photo',exact=True).is_hidden()
    assert page.locator('.rt-identify').is_hidden()
    review.tap()
    page.wait_for_function("window.accepted?.movementConfirmed===true")
    assert page.evaluate("accepted.id")=="reposition"
    assert page.evaluate("accepted.confirmedFollowUp")==None
    # The result comes from the image, not the proposed destination.
    assert page.evaluate("Math.abs(acceptedSnapshot['n:a'].x-(110-18)/264*30)<0.4"), page.evaluate('acceptedSnapshot')
    assert page.evaluate("Math.abs(acceptedSnapshot['p:b'].x-15)<0.4")
    # The recap must use the already-confirmed physical movement photograph
    # and actual coordinates, without an additional camera refresh.
    assert page.evaluate("""async()=>{
      const before=captureCount;
      const shot=await TombWorldReconTracking.prepareRecapCapture({token:reconConfig.token,actorKey:'n:a',movement:true})(new AbortController().signal);
      return shot.status==='confirmed'&&shot.photo.size>0&&shot.beforePhoto?.size>0&&shot.origin.x<shot.actor.x&&Math.abs(shot.actor.x-acceptedSnapshot['n:a'].x/30)<.015&&before===captureCount;
    }""")
    # Shooting recording preserves the registered target, weapon and damage.
    assert page.evaluate("""async()=>{
      const shot=await TombWorldReconTracking.prepareRecapCapture({token:reconConfig.token,actorKey:'n:a',targetKeys:['p:b'],shotDetails:[{key:'p:b',weapon:'Gauss flayer',damage:6}]})(new AbortController().signal);
      return shot.photo?.size>0&&shot.shots?.length===1&&shot.shots[0].weapon==='Gauss flayer'&&shot.shots[0].damage===6&&Math.abs(shot.shots[0].target.x-acceptedSnapshot['p:b'].x/30)<.015;
    }""")
    # Capture a registered wall target and retain the before image; a later
    # unregistered target keeps its mission progress without guessed coordinates.
    assert page.evaluate("""async()=>{
      const capture=details=>TombWorldReconTracking.prepareRecapCapture({token:reconConfig.token,actorKey:'n:a',breachDetails:details})(new AbortController().signal);
      const wall=await capture({kind:'wall',target:{x:80,y:70}});
      const sarc=await capture({kind:'sarcophagus',before:6,after:13});
      return wall.photo?.size>0&&wall.beforePhoto?.size>0&&wall.breach.kind==='wall'&&wall.breach.target.x>0&&wall.breach.target.x<1&&sarc.breach.kind==='sarcophagus'&&sarc.breach.before===6&&sarc.breach.after===13&&sarc.breach.target===null;
    }""")
    count=page.evaluate("captureCount")
    page.evaluate("reconConfig={...reconConfig,actorKey:'n:a',completedActionIds:['reposition'],completedActions:['Reposition'],startingAp:2,models:reconConfig.models.map(m=>m.side==='npo'?{...m,ap:1}:m),actionOrder:()=>['Dash']};TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.get_by_text("Move Complete",exact=True).wait_for()
    assert 'tracked' in page.locator('.rt-camera-state').text_content()
    assert page.evaluate("captureCount")==count+1
    assert page.get_by_text('Use This Photo',exact=True).is_hidden()
    assert '1 AP · 0 after Dash' in page.locator('.rt-recommendation').inner_text()
    assert page.get_by_text("Confirm Board Area",exact=True).count()==0
    set_photo(125)
    page.evaluate("window.accepted=null")
    page.get_by_text("Move Complete",exact=True).click()
    review.wait_for()
    assert page.evaluate("window.accepted===null")
    review.tap()
    page.wait_for_function("window.accepted?.id==='dash'")
    assert page.evaluate("Math.abs(acceptedSnapshot['n:a'].x-(125-18)/264*30)<0.4"), page.evaluate('acceptedSnapshot')
    # Player movement uses the same single-identity capture without planning an NPO move.
    page.evaluate("data=>{window.cameraFrame=Uint8Array.from(atob(data),c=>c.charCodeAt(0))}",base64.b64encode(image(125,100,170,player_turned=True)).decode())
    page.evaluate("TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,measure:true,movingKey:'p:b',complete:snapshot=>window.playerMoved=snapshot})")
    review.wait_for()
    assert page.evaluate("window.playerMoved===undefined")
    assert page.locator('.rt-recommendation').get_by_text('Gunner · New Position',exact=True).is_visible()
    assert page.get_by_text('Use This Photo',exact=True).is_hidden()
    # Drag the highlighted marker with the existing magnifier. The final
    # coordinate is the reviewed marker, not the old or proposed location.
    page.locator('.recon-frame canvas').scroll_into_view_if_needed()
    box=page.locator('.recon-frame canvas').bounding_box()
    x=box['x']+box['width']*(170-18)/264
    y=box['y']+box['height']*(100-53.2)/193.6
    def touch_mark(kind,x,y):
        touch.send("Input.dispatchTouchEvent",{"type":kind,"touchPoints":[{"x":x,"y":y}] if kind in ('touchStart','touchMove') else []})
    touch_mark('touchStart',x,y)
    assert page.locator('.rt-drag-loupe').is_visible()
    original=float(page.locator('.rt-drag-loupe').get_attribute('data-center-x'))
    assert abs(original/600*30-(170-18)/264*30)<.4,original
    touch_mark('touchMove',x+box['width']*14/600,y)
    touch_mark('touchCancel',x,y)
    assert page.locator('.rt-drag-loupe').is_hidden()
    touch_mark('touchStart',x,y)
    assert abs(float(page.locator('.rt-drag-loupe').get_attribute('data-center-x'))-original)<.1
    touch_mark('touchMove',x+box['width']*14/600,y)
    adjusted=float(page.locator('.rt-drag-loupe').get_attribute('data-center-x'))
    assert abs(adjusted-original-14)<2
    touch_mark('touchEnd',x,y)
    assert page.locator('.rt-drag-loupe').is_hidden()
    assert page.evaluate("window.playerMoved===undefined")
    review.tap()
    page.wait_for_function("window.playerMoved!==undefined")
    assert abs(page.evaluate("playerMoved['p:b'].x")-adjusted/600*30)<.1
    assert page.evaluate("Math.abs(playerMoved['n:a'].x-(125-18)/264*30)<0.4"), page.evaluate('playerMoved')
    # A known mover that no longer resembles its prior appearance still gets
    # a reviewable position based on a compact change to the actual pixels.
    page.evaluate("data=>{window.cameraFrame=Uint8Array.from(atob(data),c=>c.charCodeAt(0))}",base64.b64encode(image(125,100,220,player_pixel_only=True)).decode())
    page.evaluate("TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,measure:true,movingKey:'p:b',complete:snapshot=>window.pixelMove=snapshot})")
    review.wait_for()
    assert page.locator('.rt-identify').is_hidden()
    assert page.evaluate("window.pixelMove===undefined")
    review.tap()
    page.wait_for_function("window.pixelMove!==undefined")
    assert page.evaluate("Math.abs(pixelMove['p:b'].x-(220-18)/264*30)<0.4"),page.evaluate('pixelMove')
    # Short overlapping moves of a low-rim-contrast miniature should also
    # produce a suggested marker, not another identity-selection workflow.
    page.evaluate("data=>{window.cameraFrame=Uint8Array.from(atob(data),c=>c.charCodeAt(0))}",base64.b64encode(image(125,100,224,player_pixel_only=True)).decode())
    page.evaluate("TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,measure:true,movingKey:'p:b',complete:snapshot=>window.shortPixelMove=snapshot})")
    review.wait_for()
    assert page.locator('.rt-identify').is_hidden()
    assert page.evaluate("window.shortPixelMove===undefined")
    review.tap()
    page.wait_for_function("window.shortPixelMove!==undefined")
    assert page.evaluate("Math.abs(shortPixelMove['p:b'].x-(224-18)/264*30)<0.4"),page.evaluate('shortPixelMove')
    # An independently untracked model must not disable single-actor movement
    # recovery. The known mover's appearance changes and it needs no manual
    # identification; only the truly missing stationary identity does.
    page.evaluate("TombWorldReconTracking.invalidatePosition(reconConfig.token,'n:a')")
    page.evaluate("data=>{window.cameraFrame=Uint8Array.from(atob(data),c=>c.charCodeAt(0))}",base64.b64encode(image(125,100,190,player_turned=True)).decode())
    page.evaluate("TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,measure:true,movingKey:'p:b',complete:snapshot=>window.incompleteRosterMove=snapshot})")
    page.locator('.rt-identify[data-model-key="n:a"]').wait_for(state="visible")
    assert page.locator('.rt-identify-progress').inner_text()=='1/2 identified'
    canvas=page.locator('.recon-frame canvas')
    box=canvas.bounding_box()
    canvas.tap(position={"x":box['width']*(125-18)/264,"y":box['height']*(100-53.2)/193.6})
    if page.get_by_text('Confirm Miniature Position',exact=True).is_visible():
        page.get_by_text('Confirm Miniature Position',exact=True).click()
    review.wait_for()
    review.tap()
    page.wait_for_function("window.incompleteRosterMove!==undefined")
    assert page.evaluate("Math.abs(incompleteRosterMove['p:b'].x-(190-18)/264*30)<0.4")
    # No detectable movement must ask for correction instead of inventing a new position.
    page.evaluate("TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,measure:true,movingKey:'p:b',complete:snapshot=>window.unchangedMove=snapshot,manual:()=>window.skippedMove=true})")
    page.locator('.rt-identify[data-model-key="p:b"]').wait_for(state="visible")
    assert page.evaluate("window.unchangedMove===undefined")
    page.get_by_text('Continue Without Tracking',exact=True).click()
    assert page.evaluate("window.skippedMove===true")
    set_photo(100)
    # Move then Shoot: use the actual production dialog sizing and a long model
    # name to verify a full photo, compact summary and visible controls on iPhone.
    page.evaluate("""() => {
        const host=document.querySelector('#host'),dialog=document.createElement('dialog');
        dialog.id='modal';dialog.className='modal';
        dialog.innerHTML='<div id="modalBody"><div class="modal-inner"><h2 id="modalTitle">Battlefield Recon</h2></div></div>';
        document.body.append(dialog);dialog.querySelector('.modal-inner').append(host);dialog.showModal();
        document.documentElement.dataset.ui='tomb';
    }""")
    page.evaluate("overlayLabels=[];reconConfig={...reconConfig,token:{},actorKey:null,reusePrevious:false,startingAp:null,completedActionIds:[],completedActions:[],models:reconConfig.models.map(m=>m.side==='npo'?{...m,ap:2,move:4,canShoot:true,range:4,focus:'shoot',name:'Canoptek Macrocyte Warrior 2'}:m),actionOrder:(m,c,done=[])=>['Shoot','Reposition'].filter(x=>!done.includes(x.toLowerCase()))};TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.get_by_text("Confirm Board Area",exact=True).click()
    tap(93,73);tap(150,73)
    page.get_by_text("Confirm Operative Positions",exact=True).click()
    page.locator(".rt-check input").check()
    page.get_by_text("Assess Battlefield",exact=True).click()
    page.get_by_text("Move Complete",exact=True).wait_for()
    assert page.evaluate("!overlayLabels.some(label=>label.includes('POTENTIAL TARGET'))")
    assert 'Potential shot' not in page.locator('.rt-recommendation').inner_text()
    assert 'Next: Shoot' not in page.locator('.rt-recommendation').inner_text()
    for height in (844,740):
        page.set_viewport_size({"width":390,"height":height})
        assert page.evaluate("""() => {
            const box=q=>document.querySelector(q).getBoundingClientRect();
            const photo=box('.recon-frame'),canvas=box('.recon-frame canvas'),summary=box('.rt-recommendation'),
                  confirm=box('.rt-controls .primary'),secondary=box('.rt-plan-actions'),modal=box('#modal');
            return summary.top>=box('#modalTitle').bottom &&
                summary.top-box('#modalTitle').bottom<25 &&
                summary.bottom<=photo.top && photo.bottom<=confirm.top &&
                confirm.bottom<=secondary.top && secondary.bottom<=Math.min(modal.bottom,innerHeight) &&
                Math.abs(canvas.width/canvas.height-600/440)<.02 &&
                Math.abs((canvas.left+canvas.right-photo.left-photo.right)/2)<2 &&
                canvas.top>=photo.top && canvas.bottom<=photo.bottom &&
                !document.querySelector('.rt-tactical-details').open;
        }"""), f"Decision photo and buttons should fit a 390×{height} dialog"
    page.set_viewport_size({"width":390,"height":844})
    page.get_by_text('Tactical Details',exact=True).click()
    assert page.locator('.rt-tactical-details').get_attribute('open') is not None
    assert page.get_by_text('Tactical Intent:',exact=True).is_visible()
    page.get_by_text('Tactical Details',exact=True).click()
    assert not page.locator('.rt-refresh').is_visible()
    assert not page.get_by_text('Recalibrate Camera',exact=True).is_visible()
    assert not page.get_by_text('Camera Connection',exact=True).is_visible()
    page.get_by_text('Camera Tools',exact=True).click()
    assert page.locator('.rt-refresh').is_visible()
    assert page.get_by_text('Recalibrate Camera',exact=True).is_visible()
    page.get_by_text('Camera Connection',exact=True).click()
    page.wait_for_function("""()=>document.querySelector('.rt-camera-settings').getBoundingClientRect().top>=document.querySelector('.rt-controls').getBoundingClientRect().bottom""")
    page.get_by_text('Camera Connection',exact=True).click()
    page.get_by_text('Camera Tools',exact=True).click()
    assert page.evaluate("['1 ACTING NPO','2 MOVE HERE'].every(label=>overlayLabels.includes(label))")
    # Follow the actual planned waypoint, with a small tabletop placement
    # error and substantially different miniature appearance after rotation.
    # Old 7×7 appearance matching alone cannot recognize this capture.
    _,px,py=page.evaluate("overlayAnchors.filter(([label])=>label==='2').at(-1)")
    actual_x=round(18+px*264/600)-2
    actual_y=round(53.2+py*193.6/440)+2
    set_photo(actual_x,actual_y,turned=True)
    page.evaluate("window.accepted=null;window.acceptedSnapshot=null")
    page.get_by_text("Move Complete",exact=True).click()
    review.wait_for()
    assert page.evaluate("window.accepted===null")
    for height in (844,740):
        page.set_viewport_size({"width":390,"height":height})
        assert page.evaluate("""
            ()=>{const box=q=>document.querySelector(q).getBoundingClientRect();
            const photo=box('.recon-frame'),summary=box('.rt-recommendation'),confirm=box('.rt-controls .primary');
            return photo.x>=0&&photo.right<=innerWidth&&photo.bottom<=summary.top&&summary.bottom<=confirm.top&&confirm.bottom<=innerHeight&&confirm.height>=44;}
        """), f"Position review should fit a 390×{height} dialog"
    page.set_viewport_size({"width":390,"height":844})
    review.tap()
    page.wait_for_function("window.accepted?.id==='reposition'")
    actual=page.evaluate("acceptedSnapshot['n:a']")
    assert abs(actual['x']-(actual_x-18)/264*30)<.4,actual
    assert abs(actual['y']-(actual_y-53.2)/193.6*22)<.4,actual
    assert page.evaluate("Math.abs(acceptedSnapshot['p:b'].x-15)<.4")
    assert page.evaluate("window.accepted.confirmedFollowUp")==None
    assert page.get_by_text("Current tabletop order",exact=True).count()==0
    # Reposition to Shoot: if the physical placement lands in control range,
    # the player may correct it without paying another AP, or accept a manual
    # tabletop Fight ruling. Both retain camera tracking and the original move.
    page.evaluate("window.controlBase=reconConfig")
    for choose_fight in (False,True):
        set_photo(100)
        page.evaluate("reconConfig={...controlBase,token:{},actorKey:null,turn:1,scanKey:'1:1::0',completedActionIds:[],completedActions:[],actionOrder:(m,c,done=[])=>['Fight','Shoot','Reposition'].filter(x=>!done.includes(x.toLowerCase()))};window.accepted=null;TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
        page.get_by_text('Confirm Board Area',exact=True).click()
        tap(93,73);tap(150,73)
        page.get_by_text('Confirm Operative Positions',exact=True).click()
        page.locator('.rt-check input').check()
        page.get_by_text('Assess Battlefield',exact=True).click()
        page.get_by_text('Move Complete',exact=True).wait_for()
        # At x132 the two 32mm bases are genuinely within 1 inch.
        set_photo(132,100,turned=True)
        page.get_by_text('Move Complete',exact=True).click()
        review.wait_for();review.tap()
        page.get_by_text('Correct Placement & Shoot',exact=True).wait_for()
        assert page.get_by_text('Fight From Here',exact=True).is_visible()
        assert page.evaluate('window.accepted===null'), 'do not commit AP before the placement decision'
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        if choose_fight:
            page.get_by_text('Fight From Here',exact=True).click()
        else:
            page.get_by_text('Correct Placement & Shoot',exact=True).click()
            page.get_by_text('Placement Corrected',exact=True).wait_for()
            assert page.evaluate('window.accepted===null')
            set_photo(124,100,turned=True)
            page.get_by_text('Placement Corrected',exact=True).click()
            review.wait_for();review.tap()
        page.wait_for_function("window.accepted?.id==='reposition' && accepted.movementConfirmed")
        assert page.evaluate("Math.abs(acceptedSnapshot['n:a'].x-("+str(132 if choose_fight else 124)+"-18)/264*30)<0.4")
        # The following decision is still the same activation with 1 AP.
        page.evaluate("reconConfig={...reconConfig,actorKey:'n:a',scanKey:'1:1:a:2',completedActionIds:['reposition'],completedActions:['Reposition'],startingAp:2,models:reconConfig.models.map(m=>m.side==='npo'?{...m,ap:1}:m),actionOrder:()=>['Fight','Shoot']};window.accepted=null;TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
        page.get_by_text('Resolve Fight' if choose_fight else 'Resolve Shoot',exact=True).wait_for()
        assert ('1 AP · 0 after Fight' if choose_fight else '1 AP · 0 after Shoot') in page.locator('.rt-recommendation').inner_text()
        page.get_by_text('Resolve Fight' if choose_fight else 'Resolve Shoot',exact=True).click()
        page.wait_for_function("window.accepted?.id==='"+('fight' if choose_fight else 'shoot')+"'")
    # Recover the reported case when Reposition was already committed and
    # the user returns to Recon with one AP. Correcting the base is not a
    # second movement action; the only accepted action is Shoot.
    set_photo(132)
    page.evaluate("reconConfig={...controlBase,token:{},actorKey:'n:a',scanKey:'1:2:a:2',completedActionIds:['reposition'],completedActions:['Reposition'],startingAp:2,models:controlBase.models.map(m=>m.side==='npo'?{...m,ap:1}:m),actionOrder:()=>['Fight','Shoot']};window.accepted=null;TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.get_by_text('Confirm Board Area',exact=True).click()
    tap(130,73);tap(150,73)
    page.get_by_text('Confirm Operative Positions',exact=True).click()
    page.locator('.rt-check input').check()
    page.get_by_text('Assess Battlefield',exact=True).click()
    page.get_by_text('Correct Placement & Shoot',exact=True).click()
    set_photo(124,100,turned=True)
    page.get_by_text('Placement Corrected',exact=True).click()
    review.wait_for();review.tap()
    assert page.evaluate('window.accepted===null')
    page.get_by_text('Resolve Shoot',exact=True).click()
    page.wait_for_function("window.accepted?.id==='shoot'")
    page.evaluate("reconConfig=controlBase")
    page.evaluate("document.querySelector('#modal').close();document.body.append(document.querySelector('#host'));document.querySelector('#modal').remove()")
    # Initial tagged capture explicitly confirms perspective; repeated scans reuse it.
    # An intentional tag swap after setup must instead require a new review.
    page.evaluate("""() => {
        window.tagFixture=(ids,angle=0,scale=1)=>{
            const src=document.createElement('canvas');src.width=800*scale;src.height=650*scale;
            const ctx=src.getContext('2d');ctx.scale(scale,scale);ctx.fillStyle='#303030';ctx.fillRect(0,0,800,650);
            ctx.fillStyle='#a0a0a0';ctx.fillRect(125,105,170,110);
            const codes=[0x231b,0x2ea5,0x346a,0x45b9];
            [[65,55],[735,55],[735,545],[65,545]].forEach(([x,y],i)=>{
                if(ids[i]===null)return;
                for(let r=0;r<8;r++)for(let c=0;c<8;c++){
                    const white=r===0||r===7||c===0||c===7||(r>=2&&r<=5&&c>=2&&c<=5&&(codes[ids[i]]>>(15-((r-2)*4+c-2)))&1);
                    ctx.fillStyle=white?'#f5f5f5':'#969696';ctx.fillRect(x-24+c*6,y-24+r*6,6,6);
                }
            });
            const dest=document.createElement('canvas');dest.width=angle===90?src.height:src.width;dest.height=angle===90?src.width:src.height;
            const d=dest.getContext('2d');
            if(angle===90){d.translate(src.height,0);d.rotate(Math.PI/2);}
            if(angle===180){d.translate(src.width,src.height);d.rotate(Math.PI);}
            d.drawImage(src,0,0);
            window.cameraFrame=Uint8Array.from(atob(dest.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
        };
        tagFixture([0,3,1,2],180);reconConfig={...reconConfig,defaultPerspective:undefined,token:{},setup:true,models:[],missionNumber:null,actorKey:null,complete:()=>window.tagsConfirmed=true};
        TombWorldReconTracking.open(document.querySelector('#host'),reconConfig);
    }""")
    page.get_by_text('Confirm Board Area',exact=True).wait_for()
    # The opposite-side camera is upside down, but tag 0 is already the far-left
    # corner after rectification. Applying another 180° would invert the board.
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    page.get_by_text('Confirm Board Area',exact=True).click()
    page.get_by_text('Confirm Operative Positions',exact=True).wait_for()
    assert '4 AprilTags detected' in page.locator('.rt-camera-state').inner_text()
    assert 'Perspective corrected' in page.locator('.rt-camera-state').inner_text()
    assert page.get_by_text('Live Preview',exact=True).is_visible()
    assert page.evaluate("document.querySelector('canvas').width===600&&document.querySelector('canvas').height===440")
    assert page.evaluate("document.querySelector('canvas').getContext('2d').getImageData(120,88,1,1).data[0]>130")
    page.get_by_text('Confirm Operative Positions',exact=True).click()
    page.locator('.rt-check input').check()
    page.get_by_text('Finish Recon Setup',exact=True).click()
    assert page.evaluate("window.tagsConfirmed")
    page.evaluate("tagFixture([0,3,1,2],90);reconConfig={...reconConfig,setup:false};TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.wait_for_function("document.querySelector('.rt-camera-state').textContent.includes('tracked')")
    assert page.get_by_text('Confirm Board Area',exact=True).count()==0
    assert page.evaluate("document.querySelector('canvas').width===600&&document.querySelector('canvas').height===440")
    # Missing tags in a combat scan must retain the prior perspective transform,
    # rather than sending the player back through setup.
    page.evaluate("tagFixture([null,3,1,2],90);TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,measure:true,complete:snapshot=>window.taggedMeasurement=snapshot})")
    page.wait_for_function("window.taggedMeasurement!==undefined")
    assert page.get_by_text('Confirm Board Area',exact=True).count()==0
    assert page.get_by_text('Lock Connected Walls',exact=True).count()==0
    # An incompatible scan must fall back to manual range checks, not setup.
    page.evaluate("tagFixture([null,3,1,2]);TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,measure:true,manual:()=>window.manualRange=true})")
    page.wait_for_function("document.querySelector('.rt-status').textContent.includes('could not be reliably aligned')")
    assert page.get_by_text('Confirm Board Area',exact=True).count()==0
    assert page.get_by_text('Recalibrate Camera',exact=True).count()==0
    page.get_by_text('Use Manual Guide',exact=True).click()
    assert page.evaluate('window.manualRange')
    page.evaluate("tagFixture([0,2,1,3]);TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.get_by_text('Recalibrate Camera',exact=True).wait_for()
    assert page.get_by_text('Confirm Board Area',exact=True).count()==0
    page.get_by_text('Recalibrate Camera',exact=True).click()
    page.get_by_text('Confirm Board Area',exact=True).wait_for()
    # Explicit recalibration in a resumed game must offer the same live preview.
    before=page.evaluate('captureCount')
    page.get_by_text('Live Preview',exact=True).tap()
    page.get_by_text('Capture Board',exact=True).wait_for()
    page.wait_for_function(f'captureCount>={before+3}')
    page.get_by_text('Capture Board',exact=True).tap()
    page.get_by_text('Confirm Board Area',exact=True).wait_for()
    # Compact calibration controls still perform the original actions.
    rotate=page.get_by_role('button',name='Rotate 90°',exact=True)
    original=page.get_by_role('button',name='Original View',exact=True)
    assert rotate.is_visible() and original.is_visible()
    assert abs(rotate.bounding_box()['y']-original.bounding_box()['y'])<2
    dimensions=page.evaluate("[document.querySelector('canvas').width,document.querySelector('canvas').height]")
    rotate.click()
    assert page.evaluate("[document.querySelector('canvas').width,document.querySelector('canvas').height]")==dimensions[::-1]
    original.click()
    assert page.evaluate("[document.querySelector('canvas').width,document.querySelector('canvas').height]")==[800,650]
    assert page.get_by_role('button',name='Original View',exact=True).count()==0
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
    # A high-resolution marked snapshot keeps the actual rectified detail and
    # uses the same tracker geometry, including when the camera is rotated.
    page.evaluate("tagFixture([2,0,1,3],0,2);reconConfig={...reconConfig,defaultPerspective:0,token:{},setup:true};TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.get_by_text('Confirm Board Area',exact=True).click()
    page.get_by_text('Confirm Operative Positions',exact=True).wait_for()
    assert page.evaluate("document.querySelector('canvas').width===1200&&document.querySelector('canvas').height===880")
    assert '1600 × 1300 px' in page.locator('.rt-camera-resolution').text_content()
    assert '1200 × 880 px' in page.locator('.rt-camera-resolution').text_content()
    page.get_by_text('Confirm Operative Positions',exact=True).click()
    page.locator('.rt-check input').check()
    page.get_by_text('Finish Recon Setup',exact=True).click()
    page.evaluate("tagFixture([2,0,1,3],90,2);reconConfig={...reconConfig,setup:false};TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    page.wait_for_function("document.querySelector('.rt-camera-state').textContent.includes('tracked')")
    assert page.evaluate("document.querySelector('canvas').width===1200&&document.querySelector('canvas').height===880")
    assert not errors,errors
    # Use a real HTTPS origin so localStorage survives full document reloads.
    # Reproduce the user's opposite-side camera and far-left tag 0 / far-right
    # tag 3 arrangement. A tagged view must not receive a second flip.
    orientation=browser.new_page(viewport={"width":390,"height":844},has_touch=True)
    orientation.on("pageerror",lambda e: errors.append(str(e)))
    orientation.route("https://orientation.test/**",lambda route:route.fulfill(status=200,content_type="text/html",body='<html data-experimental="off" data-camera="on"><body><div id="host"></div></body></html>'))
    orientation.goto("https://orientation.test/")
    fixture=page.evaluate("tagFixture.toString()")
    def orientation_capture(ids,reload=False):
        if reload:orientation.reload()
        for f in ["styles.css","battlefield-recon.css","battlefield-tracking.css"]:orientation.add_style_tag(path=str(ROOT/f))
        orientation.add_script_tag(path=str(ROOT/"camera-feed.js"))
        orientation.add_script_tag(path=str(ROOT/"battlefield-tracking.js"))
        orientation.evaluate("()=>{window.tagFixture="+fixture+";}")
        orientation.evaluate("""ids=>{
            tagFixture(ids,180);
            window.fetch=async()=>new Response(cameraFrame,{headers:{'Content-Type':'image/png'}});
            const config={token:{},turn:1,scanKey:'1',activated:[],ready:[],models:[],setup:true,valid:()=>true,actionOrder:()=>[],complete:()=>{}};
            TombWorldReconTracking.open(document.querySelector('#host'),config);
        }""",ids)
        orientation.get_by_text('Confirm Board Area',exact=True).wait_for()
        assert orientation.evaluate("document.documentElement.scrollWidth<=innerWidth")
    def confirm_orientation(flipped=False):
        orientation.get_by_text('Confirm Board Area',exact=True).tap()
        orientation.get_by_text('Confirm Operative Positions',exact=True).wait_for()
        assert orientation.evaluate("""flipped=>{
            const c=document.querySelector('canvas'),ctx=c.getContext('2d');
            const a=ctx.getImageData(c.width*.2,c.height*.2,1,1).data[0];
            const b=ctx.getImageData(c.width*.8,c.height*.8,1,1).data[0];
            return flipped?b>130&&a<100:a>130&&b<100;
        }""",flipped),"Board orientation must match the confirmed viewpoint"
    tags=[0,3,1,2]
    orientation_capture(tags)
    confirm_orientation()
    orientation_capture(tags,reload=True)
    # Manually change the perspective and confirm it; reopening must remember it.
    orientation.get_by_text('Flip Perspective 180°',exact=True).tap()
    confirm_orientation(flipped=True)
    orientation_capture(tags,reload=True)
    confirm_orientation(flipped=True)
    # Raw camera rotation stays 180° independently of the tag preference.
    orientation_capture([None]*4,reload=True)
    confirm_orientation()
    orientation_capture(tags,reload=True)
    orientation.get_by_text('Flip Perspective 180°',exact=True).tap()
    confirm_orientation()
    orientation_capture(tags,reload=True)
    confirm_orientation()
    assert orientation.evaluate("JSON.parse(localStorage.getItem('tombWorldSolo.reconPerspective.v1')).tagged===0&&JSON.parse(localStorage.getItem('tombWorldSolo.reconPerspective.v1')).raw===2")
    orientation.close()
    # Bright frame / dark interior can look like board edges, but not valid
    # AprilTags. The capture must retain all pixels and allow manual framing.
    page.evaluate("""() => {
        const src=document.createElement('canvas');src.width=800;src.height=600;
        const ctx=src.getContext('2d');ctx.fillStyle='#d5b3ec';ctx.fillRect(0,0,800,600);
        ctx.fillStyle='#30253a';ctx.fillRect(220,120,500,360);
        ctx.fillStyle='#03e5a0';ctx.fillRect(10,10,50,50);
        window.cameraFrame=Uint8Array.from(atob(src.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
        reconConfig={...reconConfig,token:{},setup:true};
        TombWorldReconTracking.open(document.querySelector('#host'),reconConfig);
    }""")
    page.get_by_text('Confirm Board Area',exact=True).wait_for()
    assert page.evaluate("[document.querySelector('canvas').width,document.querySelector('canvas').height]")==[800,600]
    # Confirm that the corner pixel survives, including after a full preview cycle.
    page.get_by_text('Live Preview',exact=True).click()
    page.get_by_text('Capture Board',exact=True).wait_for()
    page.locator('.rt-capture-preview img').wait_for(state='visible')
    page.get_by_text('Capture Board',exact=True).click()
    page.get_by_text('Confirm Board Area',exact=True).wait_for()
    assert page.evaluate("[document.querySelector('canvas').width,document.querySelector('canvas').height]")==[800,600]
    assert page.evaluate("document.querySelector('canvas').getContext('2d').getImageData(20,20,1,1).data[1]>100")
    # High-detail manual crop: retain real source pixels, not just an
    # interpolated 600x440 image. Verify touches and tactical marker positions.
    high=browser.new_page(viewport={"width":390,"height":844},has_touch=True)
    high.on("pageerror",lambda e: errors.append(str(e)))
    high.set_content('<html data-experimental="off" data-camera="on"><body><div id="host"></div></body></html>')
    for f in ["styles.css","battlefield-recon.css","battlefield-tracking.css"]:high.add_style_tag(path=str(ROOT/f))
    high.add_script_tag(path=str(ROOT/"camera-feed.js"))
    high.add_script_tag(path=str(ROOT/"battlefield-tracking.js"))
    high.evaluate("""async data=>{
        const im=new Image();im.src='data:image/png;base64,'+data;await im.decode();
        const src=document.createElement('canvas');src.width=1800;src.height=1800;
        const ctx=src.getContext('2d');ctx.imageSmoothingEnabled=false;ctx.drawImage(im,0,0,1800,1800);
        // Fine source-only lines in an unoccupied part of the board.
        for(let x=1300;x<1420;x+=2){ctx.fillStyle=x%4===0?'#e0e0e0':'#202020';ctx.fillRect(x,1300,2,100);}
        const blob=await new Promise(r=>src.toBlob(r,'image/png'));window.fetch=async()=>new Response(blob,{headers:{'Content-Type':'image/png'}});
        window.reconConfig={defaultPerspective:0,token:{},turn:1,scanKey:'1',activated:[],ready:['n:a'],models:[{key:'n:a',side:'npo',name:'Warrior',base:32,ready:true,move:6,ap:2,canShoot:true,range:12,focus:'shoot',wounds:9},{key:'p:b',side:'player',name:'Gunner',base:32,wounds:5}],valid:()=>true,actionOrder:()=>['Shoot','Reposition'],manual:()=>{},accept:p=>window.accepted=p};
        TombWorldReconTracking.open(document.querySelector('#host'),reconConfig);
    }""",base64.b64encode(image()).decode())
    high.get_by_text('Confirm Board Area',exact=True).click()
    assert high.evaluate("document.querySelector('canvas').width===1500&&document.querySelector('canvas').height===1100")
    assert high.evaluate("document.querySelector('canvas').getContext('2d').getTransform().a===2.5")
    assert '1800 × 1800 px · Display: 1500 × 1100 px' in high.locator('.rt-camera-resolution').text_content()
    assert 'Tracking detail: 1500 × 1100 px' in high.locator('.rt-camera-resolution').text_content()
    assert high.evaluate("""()=>{
        const c=document.querySelector('canvas'),ctx=c.getContext('2d');
        const row=ctx.getImageData(1144,956,69,1).data;
        const values=Array.from(row).filter((_,i)=>i%4===0);
        return Math.max(...values)-Math.min(...values)>100;
    }""")
    canvas_high=high.locator('.recon-frame canvas')
    def tap_high(x,y):
        b=canvas_high.bounding_box()
        canvas_high.tap(position={"x":b["width"]*x/300,"y":b["height"]*y/300})
    tap_high(35,35)
    assert 'No miniature detected' in high.locator('.rt-status').inner_text()
    tap_high(93,73)
    assert high.locator('.rt-identify-progress').inner_text()=='1/2 identified'
    tap_high(150,73)
    assert high.locator('.rt-identify-progress').inner_text()=='2/2 identified'
    high.get_by_text('Confirm Operative Positions',exact=True).click()
    high.locator('.rt-check input').check()
    high.get_by_text('Assess Battlefield',exact=True).click()
    high.get_by_text('Resolve Shoot',exact=True).click()
    assert high.evaluate("accepted.target==='p:b'")
    # Recap photos preserve the source crop rather than the 1500-pixel
    # tracking detail or the old 1280-pixel archive cap. Both pre-action
    # and newly captured photos use 98% JPEG without changing registration.
    assert high.evaluate("""async()=>{
        const original=HTMLCanvasElement.prototype.toBlob,qualities=[];
        HTMLCanvasElement.prototype.toBlob=function(cb,type,quality){
            if(type==='image/jpeg')qualities.push(quality);
            return original.call(this,cb,type,quality);
        };
        try{
            const shot=await TombWorldReconTracking.prepareRecapCapture({token:reconConfig.token,actorKey:'n:a',targetKeys:['p:b'],activationStart:true})(new AbortController().signal);
            const [before,after]=await Promise.all([createImageBitmap(shot.beforePhoto),createImageBitmap(shot.photo)]);
            const ok=shot.status==='captured'&&before.width>1500&&before.width<=1800&&before.width===after.width&&before.height===after.height&&qualities.length===2&&qualities.every(q=>q===.98);
            before.close();after.close();return ok;
        }finally{HTMLCanvasElement.prototype.toBlob=original;}
    }""")

    high.evaluate("TombWorldReconTracking.open(document.querySelector('#host'),reconConfig)")
    high.get_by_text('Resolve Shoot',exact=True).wait_for()
    assert high.evaluate("document.querySelector('canvas').width===1500&&document.querySelector('canvas').height===1100")
    assert high.evaluate("document.documentElement.scrollWidth<=innerWidth")
    # An actual visible body with no reliable circular rim must not leave
    # the player stuck: review the proposed centre, confirm, and auto-advance.
    # The proposal never counts as an identification, and a new tap or model
    # navigation cancels it.
    high.evaluate("""async data=>{
        const im=new Image();im.src='data:image/png;base64,'+data;await im.decode();
        const src=document.createElement('canvas');src.width=300;src.height=300;
        const ctx=src.getContext('2d');ctx.drawImage(im,0,0);
        ctx.fillStyle='#1e1e1e';ctx.fillRect(88,88,24,24);
        ctx.fillStyle='#e0e0e0';ctx.fillRect(97,97,6,6);
        const blob=await new Promise(r=>src.toBlob(r,'image/png'));window.highCaptureCount=0;window.fetch=async()=>{highCaptureCount++;return new Response(blob,{headers:{'Content-Type':'image/png'}});};
        reconConfig={...reconConfig,token:{}};
        TombWorldReconTracking.open(document.querySelector('#host'),reconConfig);
    }""",base64.b64encode(image()).decode())
    high.get_by_text('Confirm Board Area',exact=True).click()
    high.evaluate("""() => {
        const host=document.querySelector('#host'),dialog=document.createElement('dialog');
        dialog.id='modal';dialog.className='modal';
        dialog.innerHTML='<div id="modalBody"><div class="modal-inner"><h2 id="modalTitle">Battlefield Recon</h2></div></div>';
        document.body.append(dialog);dialog.querySelector('.modal-inner').append(host);dialog.showModal();
        document.documentElement.dataset.ui='tomb';
    }""")
    pending=high.get_by_text('Confirm Miniature Position',exact=True)
    tap_high(35,35)
    assert pending.count()==0
    assert high.locator('.rt-identify-progress').inner_text()=='0/2 identified'
    tap_high(93,73)
    assert pending.is_visible(),high.locator('.rt-status').inner_text()
    assert 'Base fit uncertain' in high.locator('.rt-status').inner_text()
    assert high.evaluate("""()=>{
        const button=[...document.querySelectorAll('.rt-controls button')].find(b=>b.textContent==='Confirm Miniature Position');
        return button.getBoundingClientRect().bottom<=innerHeight&&document.documentElement.scrollWidth<=innerWidth;
    }""")

    assert high.locator('.rt-identify-progress').inner_text()=='0/2 identified'
    capture_count=high.evaluate('highCaptureCount')
    # Adding/removing the proposal changes the dialog height. A touch must not
    # also produce a compatibility click that starts another camera capture.
    for _ in range(3):
        tap_high(35,35)
        assert pending.count()==0
        assert canvas_high.is_visible()
        assert high.evaluate('highCaptureCount')==capture_count
        tap_high(93,73)
        assert pending.is_visible()
        assert high.evaluate('highCaptureCount')==capture_count
    high.get_by_role('button',name='Next miniature').click()
    assert pending.count()==0
    assert high.locator('.rt-identify-progress').inner_text()=='0/2 identified'
    high.get_by_role('button',name='Previous miniature').click()
    tap_high(93,73)
    pending.click()
    assert pending.count()==0
    assert high.locator('.rt-identify-progress').inner_text()=='1/2 identified'
    tap_high(93,73)
    assert 'already identified' in high.locator('.rt-status').inner_text()
    assert pending.count()==0
    tap_high(150,73)
    assert high.locator('.rt-identify-progress').inner_text()=='2/2 identified'
    high.get_by_text('Confirm Operative Positions',exact=True).click()
    high.locator('.rt-check input').check()
    high.get_by_text('Assess Battlefield',exact=True).click()
    high.get_by_text('Resolve Shoot',exact=True).click()
    assert high.evaluate("accepted.target==='p:b'")
    assert not errors,errors
    # Launch in the Scriptable mode with simulated native JPEG delivery.
    native=browser.new_page(viewport={"width":390,"height":844},has_touch=True)
    native.on("pageerror",lambda e: errors.append(str(e)))
    native.route("https://example.test/**",lambda route:route.fulfill(status=200,content_type="text/html",body='<html data-experimental="off" data-camera="on"><body><div id="host"></div></body></html>'))
    native.goto("https://example.test/?camera=scriptable")
    for f in ["styles.css","battlefield-recon.css","battlefield-tracking.css"]:native.add_style_tag(path=str(ROOT/f))
    native.add_script_tag(path=str(ROOT/"camera-feed.js"))
    native.add_script_tag(path=str(ROOT/"battlefield-tracking.js"))
    native.evaluate("""()=>{
        const c=document.createElement('canvas');c.width=300;c.height=300;
        const ctx=c.getContext('2d');ctx.fillStyle='#303030';ctx.fillRect(0,0,300,300);
        const jpeg=c.toDataURL('image/jpeg').split(',')[1];
        window.nativeCount=0;window.fetch=()=>{throw Error('Native bridge must not fetch in browser');};
        window.nativeTimer=setInterval(()=>{
            const id=TombWorldCamera.takeNativeRequest();if(!id)return;
            nativeCount++;TombWorldCamera.finishNativeRequest(id,jpeg,window.nativeFailure);
        },50);
        window.reconConfig={defaultPerspective:0,token:{},turn:1,scanKey:'1',activated:[],ready:[],models:[],setup:true,valid:()=>true,actionOrder:()=>[],manual:()=>{},complete:()=>{}};
        TombWorldReconTracking.open(document.querySelector('#host'),reconConfig);
    }""")
    native.get_by_text('Confirm Board Area',exact=True).wait_for()
    assert native.evaluate('nativeCount>=3')
    assert native.locator('.rt-camera-settings').get_attribute('open') is None
    assert native.get_by_text('Source: iPhone Camera Bridge (Scriptable)',exact=True).is_hidden()
    native.get_by_text('Camera Connection',exact=True).click()
    assert native.get_by_text('Source: iPhone Camera Bridge (Scriptable)',exact=True).is_visible()
    assert native.locator('.rt-camera-config-status').inner_text()=='Camera connected. Stable image captured.'
    assert native.get_by_text('Connect Directly',exact=True).count()==0
    native.get_by_text('Camera Connection',exact=True).click()
    native.evaluate("window.nativeFailure='Camera unreachable'")
    native.locator('.rt-refresh').click()
    native.wait_for_function("document.querySelector('.rt-camera-config-status').textContent.includes('Camera unreachable')")
    assert native.locator('.rt-camera-settings').get_attribute('open') is None
    assert 'Camera unreachable' in native.locator('.rt-camera-state').inner_text()
    native.evaluate("window.nativeFailure=null")
    native.locator('.rt-refresh').click()
    native.get_by_text('Confirm Board Area',exact=True).wait_for()
    assert native.evaluate("document.documentElement.scrollWidth<=innerWidth")
    # Aborted native capture must discard late responses, including after a retry.
    assert native.evaluate("""async()=>{
        clearInterval(nativeTimer);const controller=new AbortController();
        const first=TombWorldCamera.frame(controller.signal).catch(e=>e.message);
        const id=TombWorldCamera.takeNativeRequest();controller.abort();
        return (await first).includes('cancelled')&&!TombWorldCamera.finishNativeRequest(id,'/9j/',null)&&TombWorldCamera.takeNativeRequest()===null;
    }""")
    assert not errors,errors
    # The physical-camera stability check must allow exposure oscillation, but
    # genuine movement must show a preview and require explicit photo selection.
    stability=browser.new_page(viewport={"width":390,"height":844},has_touch=True)
    stability.on("pageerror",lambda e: errors.append(str(e)))
    stability.set_content('<html data-experimental="off" data-camera="on"><body><div id="host"></div></body></html>')
    for f in ["styles.css","battlefield-recon.css","battlefield-tracking.css"]:stability.add_style_tag(path=str(ROOT/f))
    stability.add_script_tag(path=str(ROOT/"camera-feed.js"))
    stability.add_script_tag(path=str(ROOT/"battlefield-tracking.js"))
    stability.evaluate("""()=>{
        window.mode='exposure';window.samples=0;window.requestSizes=[];window.activeFrames=0;window.maxActiveFrames=0;
        TombWorldCamera.frame=async(signal,maxSize)=>{
            samples++;requestSizes.push(maxSize);activeFrames++;maxActiveFrames=Math.max(maxActiveFrames,activeFrames);
            await new Promise(r=>setTimeout(r,50));activeFrames--;
            if(mode==='failure'&&samples>1)throw Error('Camera unreachable');
            const c=document.createElement('canvas');c.width=640;c.height=480;
            const ctx=c.getContext('2d'),delta=mode==='exposure'&&samples%2?18:0;
            ctx.fillStyle=['rgb(',70+delta,',',80+delta,',',90+delta,')'].join('');ctx.fillRect(0,0,640,480);
            ctx.fillStyle='rgb('+String(160+delta)+','+String(170+delta)+','+String(180+delta)+')';
            ctx.fillRect(0,0,640,120);
            ctx.fillStyle='rgb('+String(210+delta)+','+String(90+delta)+','+String(45+delta)+')';
            ctx.beginPath();ctx.arc(mode==='moving'&&samples%2?260:220,230,16,0,Math.PI*2);ctx.fill();
            return c;
        };
        window.reconConfig={defaultPerspective:0,token:{},turn:1,scanKey:'1',activated:[],ready:[],models:[],setup:true,valid:()=>true,actionOrder:()=>[],manual:()=>{},complete:()=>{window.completed=true}};
        TombWorldReconTracking.open(document.querySelector('#host'),reconConfig);
    }""")
    stability.locator('.rt-capture-loading').wait_for(state='visible')
    assert stability.locator('.rt-capture-preview img').is_hidden()
    assert stability.get_by_text('Use This Photo',exact=True).is_hidden()
    stability.get_by_text('Confirm Board Area',exact=True).wait_for()
    assert stability.locator('.rt-capture-preview').is_hidden()
    assert stability.evaluate('samples===3')
    # Initial setup has a live preview instead of repeated one-shot refreshes.
    assert stability.get_by_text('Live Preview',exact=True).is_visible()
    stability.evaluate("mode='moving';samples=0;requestSizes=[]")
    stability.get_by_text('Live Preview',exact=True).tap()
    stability.get_by_text('Capture Board',exact=True).wait_for()
    stability.wait_for_function("samples>=2&&activeFrames===0")
    first=stability.locator('.rt-capture-preview img').get_attribute('src')
    stability.wait_for_function("samples>=5&&activeFrames===0")
    assert stability.locator('.rt-capture-preview img').get_attribute('src')!=first
    assert stability.locator('.rt-work').is_hidden()
    assert stability.get_by_text('Use This Photo',exact=True).is_hidden()
    assert stability.get_by_text('Confirm Board Area',exact=True).is_hidden()
    assert stability.evaluate("requestSizes.every(n=>n===720)&&maxActiveFrames===1")
    # Backgrounding must pause capture and leave the Relay idle.
    stability.evaluate("Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))")
    stability.wait_for_function("document.querySelector('.rt-camera-state').textContent==='Live preview paused'")
    before=stability.evaluate('samples')
    stability.wait_for_timeout(900)
    assert stability.evaluate('samples')==before
    stability.evaluate("delete document.hidden;mode='exposure';requestSizes=[]")
    stability.get_by_text('Capture Board',exact=True).tap()
    stability.locator('.rt-capture-loading').wait_for(state='visible')
    assert stability.locator('.rt-capture-preview img').is_hidden()
    stability.get_by_text('Confirm Board Area',exact=True).wait_for()
    assert stability.evaluate("requestSizes.length===3&&requestSizes.every(n=>n===2400)&&maxActiveFrames===1")
    before=stability.evaluate('samples')
    stability.wait_for_timeout(900)
    assert stability.evaluate('samples')==before
    # Exercise the two-minute idle limit without a two-minute test delay.
    stability.evaluate("window.realTimeout=window.setTimeout;window.setTimeout=(fn,ms,...args)=>realTimeout(fn,ms===120000?900:ms,...args)")
    stability.get_by_text('Live Preview',exact=True).tap()
    stability.wait_for_function("document.querySelector('.rt-camera-state').textContent==='Live preview paused'")
    stability.evaluate("window.setTimeout=realTimeout;requestSizes=[]")
    count=stability.evaluate('samples')
    stability.wait_for_timeout(600)
    assert stability.evaluate('samples')==count
    stability.get_by_text('Capture Board',exact=True).tap()
    stability.get_by_text('Confirm Board Area',exact=True).wait_for()
    assert stability.evaluate("requestSizes.length===3&&requestSizes.every(n=>n===2400)")
    # A still-moving board must not be auto-confirmed when stopping preview.
    stability.evaluate("mode='moving';samples=0;requestSizes=[]")
    stability.get_by_text('Live Preview',exact=True).tap()
    stability.wait_for_function("samples>=3")
    stability.get_by_text('Capture Board',exact=True).tap()
    stability.get_by_text('Use This Photo',exact=True).wait_for(timeout=15000)
    assert stability.evaluate("requestSizes.filter(n=>n===2400).length===12&&requestSizes.filter(n=>n===720).length>=3&&maxActiveFrames===1")
    assert 'Stability not confirmed' in stability.locator('.rt-camera-state').inner_text()
    assert stability.locator('.rt-work').is_hidden()
    assert stability.evaluate("document.querySelector('.rt-capture-preview img').naturalWidth>0")
    # An uncertain capture must keep connection settings collapsed by default.
    # Explicitly opening them still puts the photo and its confirmation first.
    assert stability.locator('.rt-camera-settings').get_attribute('open') is None
    assert stability.locator('.rt-camera-config-status').is_hidden()
    stability.get_by_text('Camera Connection',exact=True).click()
    stability.wait_for_function("""()=>{
        const box=q=>document.querySelector(q).getBoundingClientRect();
        return box('.rt-capture-preview').top>=box('.rt-refresh').bottom&&
            box('.rt-camera-settings').top>=box('.rt-capture-preview').bottom;
    }""")
    assert stability.evaluate("document.documentElement.scrollWidth<=innerWidth")
    stability.get_by_text('Camera Connection',exact=True).click()
    assert stability.locator('.rt-camera-settings').get_attribute('open') is None
    stability.get_by_text('Use This Photo',exact=True).click()
    stability.get_by_text('Confirm Board Area',exact=True).wait_for()
    assert stability.locator('.rt-capture-preview').is_hidden()
    assert stability.evaluate('!window.completed')
    stability.evaluate("mode='failure';samples=0")
    stability.locator('.rt-refresh').click()
    stability.wait_for_function("document.querySelector('.rt-camera-state').textContent.includes('Camera unreachable')")
    assert stability.get_by_text('Use This Photo',exact=True).is_hidden()
    assert stability.locator('.rt-capture-preview').is_hidden()
    assert stability.locator('.rt-work').is_hidden()
    assert stability.locator('.rt-camera-settings').get_attribute('open') is None
    stability.get_by_text('Camera Connection',exact=True).click()
    assert 'Camera unreachable' in stability.locator('.rt-camera-config-status').inner_text()
    stability.get_by_text('Camera Connection',exact=True).click()
    # Reopening or leaving the setup host must not keep polling the camera.
    stability.evaluate("mode='exposure';samples=0")
    stability.get_by_text('Refresh Camera',exact=True).tap()
    stability.get_by_text('Confirm Board Area',exact=True).wait_for()
    stability.get_by_text('Live Preview',exact=True).tap()
    stability.wait_for_function("samples>=5&&activeFrames===0")
    stability.evaluate("document.querySelector('#host').replaceChildren()")
    stopped=stability.evaluate('samples')
    stability.wait_for_timeout(1100)
    assert stability.evaluate('samples')==stopped
    assert not errors,errors

    # Use a synthetic camera to place a starting model and a new wave at the drawn targets.
    page=browser.new_page(viewport={"width":390,"height":844},has_touch=True)
    page.on("pageerror",lambda e: errors.append(str(e)))
    page.set_content('<html data-experimental="off" data-camera="on"><body><div id="host"></div></body></html>')
    for f in ["styles.css","battlefield-recon.css","battlefield-tracking.css"]:page.add_style_tag(path=str(ROOT/f))
    page.add_script_tag(path=str(ROOT/"camera-feed.js"))
    page.add_script_tag(path=str(ROOT/"battlefield-tracking.js"))
    # Simulate the same-origin camera bridge. No upload input is used.
    page.evaluate("""window.reconConfig={defaultPerspective:0,token:{},turn:1,scanKey:'1',activated:[],ready:['n:a'],models:[{key:'n:a',side:'npo',name:'Warrior',base:32,ready:true,move:6,ap:2,canShoot:true,range:12,focus:'shoot',wounds:9},{key:'p:b',side:'player',name:'Gunner',base:32,order:'Engage',wounds:5}],valid:()=>true,actionOrder:()=>['Shoot','Reposition'],manual:()=>{window.manual=true},accept:(p,snapshot)=>{window.accepted=p;window.acceptedSnapshot=snapshot}}""")
    page.set_default_timeout(8000)
    page.evaluate("""()=>{
      document.documentElement.dataset.experimental='on';
      const old=CanvasRenderingContext2D.prototype.strokeText;
      CanvasRenderingContext2D.prototype.strokeText=function(t,x,y){if(this.strokeStyle==='#06100c')window.target=[x,y];old.call(this,t,x,y)};
      window.photo=document.createElement('canvas');photo.width=600;photo.height=440;
      const ctx=photo.getContext('2d');ctx.fillStyle='#303030';ctx.fillRect(0,0,600,440);
      window.TombWorldCamera.frame=async()=>{const c=photo.cloneNode();c.getContext('2d').drawImage(photo,0,0);return c};
      reconConfig.models.length=1;
      TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,missionNumber:4,setup:true,guidePlacement:true,complete:()=>window.done=true});
    }""")
    def click(name):
        page.get_by_text(name,exact=True).first.click()

    click('Confirm Board Area')
    click('Lock Connected Walls')
    click('Confirm Mission Layout')
    page.evaluate("""()=>{const c=photo.getContext('2d');c.fillStyle='#444444';c.beginPath();c.arc(36+.88*(target[0]-12),26.4+.88*target[1],10,0,7);c.fill()}""")
    page.get_by_text('Confirm Operative Positions',exact=True).wait_for()
    click('Confirm Operative Positions')
    assert page.evaluate('window.done') and not errors
    assert page.evaluate('document.documentElement.scrollWidth<=390')
    page.evaluate('''()=>{
      window.done=false;
      document.querySelector('#host').replaceChildren();
      const key='n:wave';
      TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,missionNumber:4,measure:true,identifyAll:true,guidePlacement:true,openDoors:[1],token:{},
        models:[{...reconConfig.models[0],key}],guidedWave:[key],reinforcementKeys:[key],complete:()=>window.done=true});
    }''')
    click('Confirm Board Area')
    click('Lock Connected Walls')
    click('Confirm Mission Layout')
    page.evaluate('''()=>{const c=photo.getContext('2d');c.fillStyle='#55bbff';c.beginPath();c.arc(36+.88*target[0],26.4+.88*target[1],10,0,7);c.fill()}''')
    click('Confirm Operative Positions')
    assert page.evaluate('window.done') and not errors
    # A full wave with two offsets must freeze for acceptance. The player
    # roster only becomes selectable once the NPO positions are locked.
    page.evaluate("""()=>{
      window.done=false;
      document.querySelector('#host').replaceChildren();
      window.marks={};window.scans=0;
      const draw=CanvasRenderingContext2D.prototype.strokeText;
      CanvasRenderingContext2D.prototype.strokeText=function(t,x,y){
        if(this.strokeStyle==='#06100c')marks[t]=[x,y];
        draw.call(this,t,x,y);
      };
      const capture=TombWorldCamera.frame;
      TombWorldCamera.frame=async()=>{scans++;return capture()};
      const npos=Array.from({length:9},(_,i)=>({...reconConfig.models[0],key:'n:'+i}));
      const team=['Aegis','Gunner','Headtaker','Horde-Slayer','Sergeant'].map((name,i)=>({name,side:'player',key:'p:'+i,base:32}));
      TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,token:{},models:[...npos,...team],missionNumber:4,setup:true,guidePlacement:true,complete:()=>window.done=true});
    }""")
    click('Confirm Board Area')
    click('Lock Connected Walls')
    click('Confirm Mission Layout')
    assert page.evaluate('Object.keys(marks).length')==9
    page.evaluate("""()=>{
      const ctx=photo.getContext('2d');
      window.base=(x,y)=>{ctx.fillStyle='#bb7350';ctx.beginPath();ctx.arc(36+.88*x,26.4+.88*y,11,0,7);ctx.fill()};
      for(const [n,[x,y]] of Object.entries(marks))base(x,y+([3,8].includes(+n)?26:0));
    }""")
    page.get_by_text('Accept NPO Positions',exact=True).wait_for()
    assert 'red markers' in page.locator('.rt-status').inner_text()
    assert not page.get_by_text('Rescan Placement',exact=True).count()
    assert page.get_by_text('Refresh Camera',exact=True).is_visible()
    count=page.evaluate('scans')
    page.wait_for_timeout(1300)
    assert page.evaluate('scans')==count
    click('Accept NPO Positions')
    assert page.get_by_text('Identify Your Operatives',exact=True).is_visible()
    assert page.locator('.rt-prev-model').is_disabled()
    assert '0/5' in page.locator('.rt-identify-progress').inner_text()
    page.evaluate('[110,180,250,320,390].forEach(x=>base(x,422))')
    click('Refresh Camera')
    page.wait_for_function("!document.querySelector('.rt-refresh').disabled")
    box=page.locator('.recon-frame canvas').first.bounding_box()
    for i in range(5):
        assert page.locator('.rt-identify').get_attribute('data-model-key')=='p:'+str(i)
        x=box['x']+box['width']*(110+i*70)/600
        y=box['y']+box['height']*422/440
        page.mouse.move(x,y-24)
        page.mouse.down()
        page.mouse.move(x,y,steps=3)
        page.mouse.up()
        confirm=page.get_by_text('Confirm Miniature Position',exact=True)
        if confirm.is_visible():confirm.click()
    assert '5/5' in page.locator('.rt-identify-progress').inner_text()
    click('Confirm Operative Positions')
    assert page.evaluate('window.done') and not errors
    assert page.evaluate('document.documentElement.scrollWidth<=390')
    # A completed wave can coexist with unconfirmed positions elsewhere.
    page.evaluate("""()=>{
      document.querySelector('#host').replaceChildren();
      marks={};photo.getContext('2d').fillStyle='#303030';photo.getContext('2d').fillRect(0,0,600,440);
      const models=['Scarab Swarm','Necron Warrior','Crawler','Warrior'].map((name,i)=>({...reconConfig.models[0],name,key:'n:'+i}));
      const wave=['n:2','n:3'];
      TombWorldReconTracking.open(document.querySelector('#host'),{...reconConfig,missionNumber:4,measure:true,identifyAll:true,guidePlacement:true,openDoors:[1],token:{},
        models,guidedWave:wave,reinforcementKeys:wave,complete:()=>window.done=true});
    }""")
    click('Confirm Board Area')
    click('Lock Connected Walls')
    click('Confirm Mission Layout')
    page.evaluate("Object.values(marks).forEach(([x,y])=>base(x,y))")
    for attempt in range(2):
        page.wait_for_function("document.querySelector('.rt-status').textContent.includes('2/2 reinforcements placed')")
        status=page.locator('.rt-status').inner_text()
        assert 'couldn’t confirm' in status,status
        assert '#1 Scarab Swarm, #2 Necron Warrior' in status and 'base of #1' in status,status
        assert '2/4 identified on the battlefield' in page.locator('.rt-identify-progress').inner_text()
        assert not page.get_by_text('Rescan Placement',exact=True).count()
        assert page.evaluate('document.documentElement.scrollWidth<=390') and not errors
        if not attempt:
            click('Refresh Camera')
            assert 'Scanning automatically' in page.locator('.rt-status').inner_text()
    browser.close()
print("Tactical scan browser workflow passed.")
