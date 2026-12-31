"""Run with Playwright against the actual solo setup and generation code."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
HOOK = """
window.difficultyTest = {
  selectMission:(mode="solo")=>{
    state=initialState();
    Object.assign(state,{screen:'setup',gameMode:mode});
    setGameAudioEnabled(false);
    render();
  },
  resume:()=>{
    state=normalizeState(JSON.parse(localStorage.getItem(STORAGE_KEY)));
    render();
    return [mission().number,battlefieldNumber(),currentSetupStepId()];
  },
  ready:()=>window.fixtureLoaded && missions?.length && playerManifest?.teams?.length,
  options:async(mode='solo')=>{
    state=initialState();
    Object.assign(state,{gameMode:mode,screen:'setup',missionId:'destroy-sarcophagus',playerTeamId:'deathwatch'});
    await loadPlayerTeamData('deathwatch');
    state.setupStep=activeSetupSteps().indexOf('options');
    render();
  },
  toggle:setExperimentalFeatures,
  check:()=>{
    const original=Math.random;
    try {
      const dice=[.18,.7,.9,0];
      Math.random=()=>dice.shift()??0;
      const result=rollAvailableNpo(()=>true);
      const generation=startingNpoRoll();
      state.turningPoint=1;
      const first=strategyEventCount({grade:0});
      state.turningPoint=2;
      state.restlessTombEnabled=true;
      const second=strategyEventCount({grade:1});
      const high=strategyEventCount({grade:3,suggestedInitiative:'npo'});
      return [result.total,generation.missionRoll,first,second,high];
    } finally {Math.random=original;}
  },
  fallback:()=>{
    const original=Math.random;
    try{
      const dice=[.18,.7,.9,0];
      Math.random=()=>dice.shift()??0;
      return rollAvailableNpo(row=>row.max<=10).total;
    }finally{Math.random=original;}
  },
  wave:(count,grade)=>{
    state.roster=[];
    const generation=startingNpoRoll();
    generation.missionRoll=count;
    if(!generateRoster(generation))throw Error('Invalid roster');
    state.startingNpoGeneration=generation;
    state.turningPoint=2;
    state.threat=grade===1?2:12;
    state.strategyData={grade};
    state.strategyPipeline={current:'reinforcement',completed:[]};
    processReinforcementStage();
    return [activeNpos().length,state.strategyData.actualReinforcements];
  },
  level:()=>normalizeState(JSON.parse(localStorage.getItem(STORAGE_KEY))).difficulty,
  roster:()=>state.roster.length
};
"""

def test_difficulty():
    source=(ROOT/'app.js').read_text().rstrip()
    assert source.endswith('})();')
    patched=source[:-5].rstrip().removesuffix(';')+'.finally(()=>window.fixtureLoaded=true);'+HOOK+'})();'
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(ROOT))) as server, sync_playwright() as p:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        page=browser.new_page(viewport={'width':390,'height':844},service_workers='block')
        errors=[]
        page.on('pageerror',lambda error:errors.append(str(error)))
        page.on('console',lambda msg:errors.append(msg.text) if msg.type=='error' and not msg.text.startswith('Failed to load resource') else None)
        page.route('**/app.js?*',lambda r:r.fulfill(content_type='application/javascript',body=patched))
        page.route('**/analytics.js?*',lambda r:r.fulfill(content_type='application/javascript',body=''))
        page.goto(f'http://127.0.0.1:{server.server_port}/index.html')
        page.wait_for_function('window.difficultyTest?.ready()')
        page.evaluate('difficultyTest.options()')
        control=page.locator('#battleDifficulty')
        assert control.input_value()=='normal'
        page.evaluate('difficultyTest.toggle(true)')
        assert control.input_value()=='normal'
        for level,expected in [('normal',[7,7,0,1,2]),('hard',[11,7,0,1,2]),('extreme',[11,8,1,2,3])]:
            control.select_option(level)
            assert page.evaluate('difficultyTest.check()')==expected
            assert page.evaluate('document.documentElement.scrollWidth<=390')
            if level!='normal':
                assert page.evaluate('difficultyTest.level()')==level
        assert page.evaluate('difficultyTest.fallback()')==8
        page.locator('#setupNext').click()
        assert page.evaluate('difficultyTest.roster()')==10
        page.locator('#setupBack').click()
        assert control.input_value()=='extreme'
        assert page.evaluate('difficultyTest.wave(3,1)')==[3,2]
        assert page.evaluate('difficultyTest.wave(9,3)')==[9,1]
        control.select_option('hard')
        assert page.evaluate('difficultyTest.roster()')==0
        page.evaluate('difficultyTest.toggle(false)')
        assert control.input_value()=='hard'
        page.evaluate("difficultyTest.options('pvp')")
        page.evaluate('difficultyTest.toggle(true)')
        assert not control.count()
        for mode,experimental in [('solo',False),('pvp',False),('solo',True),('pvp',True)]:
            page.evaluate('difficultyTest.toggle',experimental)
            page.evaluate('difficultyTest.selectMission',mode)
            page.locator('[data-mission="destroy-sarcophagus"]').click()
            page.locator('#setupNext').click()
            if experimental:
                assert page.locator('[data-battlefield]').count()==12
                assert page.evaluate('document.documentElement.scrollWidth<=390')
                assert page.get_by_role('button',name='Expand Map 04').count()==1
                # First manual pick keeps the tile and its screen position.
                last=page.locator('[data-battlefield="12"]')
                page.evaluate('window.scrollTo(0,document.documentElement.scrollHeight)')
                original=last.element_handle()
                top=original.bounding_box()['y']
                last.click()
                page.wait_for_function('Array.from(document.querySelectorAll("[data-battlefield] img")).every(i=>i.complete)')
                assert abs(original.bounding_box()['y']-top)<1
                assert last.get_attribute('aria-pressed')=='true'
                # Force the bottom row, including a repeat pick, from the top.
                if mode=='pvp':
                    page.locator('[data-battlefield="11"]').click()
                page.emulate_media(reduced_motion='reduce' if mode=='pvp' else 'no-preference')
                page.evaluate("""()=>{
                  window.scrollTo(0,0);
                  const random=Math.random;
                  try{Math.random=()=>.999;document.querySelector('#randomMap').click();}
                  finally{Math.random=random;}
                }""")
                page.wait_for_function("""()=>{
                  const selected=document.querySelector('[data-battlefield="12"][aria-pressed="true"]');
                  const footer=document.querySelector('#setupNext').parentElement;
                  const rect=selected?.getBoundingClientRect();
                  return rect?.top>=0 && rect.bottom<=Math.min(innerHeight,footer.getBoundingClientRect().top);
                }""")
                assert page.locator('#setupNext').inner_text()=='Use 2025 Map 06'
                assert page.get_by_role('button',name='Expand 2025 Map 06').count()==1
                page.set_viewport_size({'width':390,'height':665})
                page.locator('[data-battlefield="06"]').click()
                page.evaluate('window.scrollTo(0,document.documentElement.scrollHeight)')
                page.get_by_role('button',name='Expand Map 06').click()
                preview=page.locator('body > dialog.battlefield-preview[open]')
                assert preview.bounding_box()==dict(x=0,y=0,width=390,height=665)
                assert preview.locator('button').bounding_box()['y']>=0
                assert 'mission-06.png' in preview.locator('img').get_attribute('src')
                preview.locator('button').click()
                assert page.locator('[data-battlefield="06"]').get_attribute('aria-pressed')=='true'
                page.set_viewport_size({'width':390,'height':844})
                page.locator('[data-battlefield="02"]').click()
                assert page.locator('#previewMap').count()==1
                expand=page.get_by_role('button',name='Expand Map 02')
                icon=expand.bounding_box()
                thumb=page.locator('[data-battlefield="02"] img').bounding_box()
                assert icon['width']>=44 and icon['height']>=44
                assert abs(icon['y']-thumb['y'])<8
                assert abs(icon['x']+icon['width']-thumb['x']-thumb['width'])<8
                expand.click()
                assert 'mission-02.png' in page.locator('.battlefield-preview img').get_attribute('src')
                assert page.locator('.battlefield-preview').is_visible()
                page.locator('.battlefield-preview button').click()
                page.locator('[data-battlefield="12"]').click()
                page.get_by_role('button',name='Expand 2025 Map 06').click()
                assert 'mission-12.png' in preview.locator('img').get_attribute('src')
                preview.locator('button').click()
                page.locator('#setupNext').click()
            number='12' if experimental else '04'
            assert page.evaluate('difficultyTest.resume()')==['04',number,'killzone']
            assert f'mission-{number}.png' in page.locator('.official-map-card img').get_attribute('src')
        # Feed the existing Map 02 camera coordinates into the diagram renderer.
        page.add_script_tag(path=str(ROOT/'tools/render-battlefield.js'))
        result=page.evaluate("""async()=>{
          const source=new Image();source.src='Assets/Maps/mission-02.png';
          const maps=mapCore();
          const canvas=await renderBattlefield(maps,'02',source,[
            ['-A1'],['A4','B1','-B2'],['B1','B2','-B3','A2'],['-B4','-B3'],
            ['B4','-A2','-A4'],['-A1'],['-A3','-A3']
          ]);
          const ctx=canvas.getContext('2d');
          const terrain=maps.geometry('02',{x0:45,y0:45,x1:1035,y1:885,width:30,height:22}).terrain;
          const before=terrain.map(t=>ctx.getImageData(t.x-10,t.y-10,20,20).data);
          ctx.drawImage(source,0,0);
          const aligned=terrain.every((t,i)=>{
            const pixels=ctx.getImageData(t.x-10,t.y-10,20,20).data;
            return pixels.every((v,j)=>Math.abs(v-before[i][j])<=1);
          });
          return [canvas.width,canvas.height,terrain.length,aligned];
        }""")
        assert result==[1070,930,7,True],result
        # On 2025 Map 04, the corners of the old rectangular crops must
        # match the bare board, including the area above Charlie 4.
        assert page.evaluate("""async()=>{
          const source=new Image();source.src='Assets/Maps/mission-02.png';
          const maps=mapCore();
          const bare={...maps,geometry:(...args)=>({...maps.geometry(...args),terrain:[]})};
          const [full,floor]=await Promise.all([maps,bare].map(async m=>
            (await renderBattlefield(m,'10',source)).getContext('2d')));
          return [[167,301],[220,304],[881,225],[875,273],[228,497]].every(([x,y])=>{
            const expected=floor.getImageData(x,y,4,4).data;
            return full.getImageData(x,y,4,4).data.every((v,i)=>v===expected[i]);
          });
        }""")
        assert not errors,errors
        browser.close()
        server.shutdown()

if __name__=='__main__':
    test_difficulty()
