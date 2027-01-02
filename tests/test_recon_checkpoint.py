"""A reload must compare a fresh camera image before trusting the saved board."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def test_recon_checkpoint():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width":390,"height":844},has_touch=True)
        page.set_default_timeout(5000)
        errors=[]
        page.on("pageerror",lambda e: errors.append(str(e)))
        page.route("https://board.test/**",lambda r:r.fulfill(content_type="text/html",body=
            '<html data-camera="on"><body><div id="host"></div></body></html>'))
        page.goto('https://board.test/')
        def open_scan(mode):
            page.reload()
            for f in ['styles.css','battlefield-tracking.css']:
                page.add_style_tag(path=str(ROOT/f))
            for f in ['camera-feed.js','battlefield-tracking.js']:
                page.add_script_tag(path=str(ROOT/f))
            page.evaluate("""mode=>{
              const token=JSON.parse(localStorage.getItem('game')||'{}');
              if(mode==='other')token.reconId='another-battle';
              if(mode==='storage-error')Object.defineProperty(window,'indexedDB',{get(){throw Error('Storage disabled')}});
              window.reads=0;
              TombWorldCamera.frame=async()=>{
                reads++;
                const c=document.createElement('canvas');c.width=600;c.height=440;
                const ctx=c.getContext('2d');
                ctx.fillStyle=mode==='changed'?'#eee':'#222';ctx.fillRect(0,0,600,440);
                if(mode==='hatch'){
                  ctx.fillStyle='#eee';ctx.fillRect(310,228,46,46);
                }
                const cx=['move','hatch'].includes(mode)?140:mode==='far'?250:100;
                for(let i=-10;i<=10;i++)for(let j=-10;j<=10;j++){
                  if(i*i+j*j>100)continue;
                  ctx.fillStyle='rgb('+(120+i*8)+','+(120+j*8)+',190)';
                  ctx.fillRect(cx+i,100+j,1,1);
                }
                return c;
              };
              TombWorldReconTracking.open(document.querySelector('#host'),{
                token,missionNumber:'13',scenarioNumber:'13',defaultPerspective:0,
                activated:[],ready:[],turn:1,scanKey:'1',openDoors:[],valid:()=>true,
                models:[{name:'Archivist',key:'A',base:50,side:'player',wounds:35}],
                persistBoard:()=>localStorage.setItem('game',JSON.stringify(token)),
                storageWarning:()=>window.failed=true,
                measure:true,identifyAll:!['move','far'].includes(mode),movingKey:['move','far'].includes(mode)?'A':null,moveRadius:3,
                validateMove:()=>window.offPath?'Follow the marked path.':'',
                terrainChanged:ids=>window.doors=ids,
                rescan:mode==='rescan',complete:positions=>window.result=positions,
                manual:()=>{},actionOrder:()=>[]
              });
            }""",mode)
        def click(label):
            page.get_by_text(label,exact=True).first.click()
        def confirm_board():
            click('Confirm Board Area')
            click('Lock Connected Walls')
            click('Confirm Mission Layout')
            canvas=page.locator('.recon-frame canvas')
            box=canvas.bounding_box()
            canvas.tap(position={'x':box['width']*64/528,'y':box['height']*73.6/387.2})
            if page.get_by_text('Confirm Miniature Position',exact=True).count():
                click('Confirm Miniature Position')
            click('Confirm Operative Positions')
            page.evaluate('TombWorldReconTracking.settleBoard()')
        try:
            open_scan('initial')
            confirm_board()
            assert page.evaluate("!!result.A && !window.failed && !!JSON.parse(localStorage.game).reconId")
            open_scan('other')
            page.get_by_text('Confirm Board Area',exact=True).first.wait_for()
            assert not page.evaluate('!!window.result')
            open_scan('same')
            page.wait_for_function('!!window.result')
            assert page.evaluate('reads===1 && !!result.A')
            open_scan('changed')
            page.get_by_text('Recalibrate Camera',exact=True).first.wait_for()
            assert not page.evaluate('!!window.result')
            open_scan('far')
            page.wait_for_function("reads && !document.querySelector('.rt-refresh').disabled")
            assert not page.get_by_text('Confirm New Position',exact=True).count()
            assert not page.evaluate('!!window.result')
            open_scan('move')
            confirm=page.get_by_text('Confirm New Position',exact=True)
            confirm.wait_for()
            canvas=page.locator('.recon-frame canvas')
            box=canvas.bounding_box()
            def place(x):
                canvas.tap(position={'x':box['width']*(x-36)/528,'y':box['height']*73.6/387.2})
            place(250)
            confirm.tap()
            assert not page.evaluate('!!window.result')
            assert '3″' in page.locator('.rt-recommendation').inner_text()
            place(140)
            assert '3″' not in page.locator('.rt-recommendation').inner_text()
            page.evaluate('window.offPath=true')
            confirm.tap()
            assert page.get_by_text('Follow the marked path.',exact=True).is_visible()
            assert not page.evaluate('!!window.result')
            page.evaluate('window.offPath=false')
            confirm.tap()
            page.wait_for_function('!!window.result')
            assert page.evaluate('result.A.x>5 && reads===1')
            page.evaluate('TombWorldReconTracking.settleBoard()')
            open_scan('hatch')
            confirm_positions=page.get_by_text('Confirm Positions',exact=True)
            confirm_positions.wait_for()
            canvas=page.locator('.recon-frame canvas')
            box=canvas.bounding_box()
            def point(x,y):
                return {'x':box['x']+box['width']*(x-36)/528,'y':box['y']+box['height']*(y-26.4)/387.2}
            # Toggle one hatch before dragging. A marker drag must preserve that state.
            page.touchscreen.tap(**point(333,251))
            box=canvas.bounding_box()
            session=page.context.new_cdp_session(page)
            def touch(kind,*points):
                session.send('Input.dispatchTouchEvent',{'type':'touch'+kind,'touchPoints':list(points)})
            touch('Start',point(140,100))
            touch('Move',point(180,160))
            page.locator('.rt-drag-loupe').wait_for(state="visible")
            touch('Move',point(240,230))
            touch('End')
            assert page.locator('.rt-drag-loupe').is_hidden()
            assert 'marker adjusted' in page.locator('.rt-status').inner_text()
            assert not page.evaluate('!!window.result')
            confirm_positions.tap()
            page.wait_for_function('!!window.result')
            assert page.evaluate('doors')==[7]
            assert page.evaluate('Math.abs(result.A.x-11.6)<0.4 && Math.abs(result.A.y-11.6)<0.4 && reads===1')
            open_scan('rescan')
            click('Confirm Board Area')
            page.get_by_text('Lock Connected Walls',exact=True).first.wait_for()
            open_scan('storage-error')
            confirm_board()
            assert page.evaluate('!!result.A && window.failed')
            assert not errors,errors
        except Exception:
            print(page.locator('body').inner_text(),errors)
            raise
        finally:
            browser.close()


if __name__=='__main__':
    test_recon_checkpoint()
