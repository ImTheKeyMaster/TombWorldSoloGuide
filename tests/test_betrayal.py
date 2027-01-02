"""Mobile setup, mission state and camera bridge for the Archivist."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

def test_betrayal():
    run_betrayal('shoot')

def test_betrayal_fight():
    run_betrayal('fight')

def run_betrayal(attack):
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(ROOT))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        page=browser.new_page(viewport={'width':390,'height':665},service_workers='block')
        page.set_default_timeout(5000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.add_init_script("localStorage.setItem('tombWorldSolo.experimentalFeatures.v1','on')")
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        # Compare the green marker outlines with the ten confirmed access sides on the setup map.
        page.add_script_tag(path=str(ROOT/'tools/render-battlefield.js'))
        sides=page.evaluate("""async()=>{
          const maps=mapCore(), source=new Image(), shipped=new Image();
          source.src='Assets/Maps/mission-02.png';
          shipped.src='Assets/Maps/mission-13.png';
          await shipped.decode();
          const canvas=await renderBattlefield(maps,'13',source);
          const ctx=canvas.getContext('2d');
          function readSides(){
            return maps.geometry('13',{x0:45,y0:45,x1:1035,y1:885,width:30,height:22}).doors.map(({x,y},i)=>{
              const horizontal=i===1||i===3;
              const offsets=horizontal?[[0,-19],[0,19]]:[[-19,0],[19,0]];
              const scores=offsets.map(([dx,dy])=>{
                const data=ctx.getImageData(Math.round(x+dx)-4,Math.round(y+dy)-4,9,horizontal?9:16).data;
                let score=0;
                for(let i=0;i<data.length;i+=4)if(data[i+1]>data[i+2]*1.45&&data[i+1]>45)score++;
                return score;
              });
              if(scores[0]===scores[1])return "ambiguous";
              return (horizontal?['top','bottom']:['left','right'])[scores[0]>scores[1]?0:1];
            });
          }
          const generated=readSides();
          ctx.drawImage(shipped,0,0);
          return [generated,readSides()];
        }""")
        expected=['left','top','right','top','left','left','left','left','left','right']
        assert sides==[expected,expected],sides
        assert page.evaluate("document.documentElement.scrollWidth<=390")
        for selector in ['#newGameBtn','[data-game-mode=solo]','[data-mission=betrayal]','#setupNext','#setupNext','[data-player-team=deathwatch]','#setupNext','#randomPlayerTeam','#setupNext']:
            page.click(selector)
        assert 'Weapon for all Necron Warriors' in page.locator('#gauss').locator('..').inner_text()
        rows=page.locator('.vault-deployment > label')
        assert rows.count()==3
        bounds=[row.bounding_box() for row in rows.all()]
        assert all(b['y']-a['y']-a['height']>=12 for a,b in zip(bounds,bounds[1:]))
        page.select_option('#gauss','reaper')
        page.check('#setupCameraEnabled')
        assert page.inner_text('.version')[1:] == page.locator('script[src^="app.js"]').get_attribute('src').split('?v=')[-1]
        assert 'yellow rings' in page.inner_text('#vaultInstructions')
        page.check('#deployCheck')
        page.uncheck('#setupCameraEnabled')
        assert page.is_disabled('#setupNext') and 'All operatives deployed' in page.inner_text('#deployLabel')
        page.check('#setupCameraEnabled')
        page.check('#deployCheck')
        page.evaluate("""()=>{
          window.TombWorldCamera.frame=async()=>document.createElement('canvas');
          window.TombWorldReconTracking.open=(host,c)=>{
            window.scan=[c.missionNumber,c.models.length,c.models.find(m=>m.key==='A').base];
            window.pendingScan=c;
          };
        }""")
        page.click('#setupNext')
        assert page.evaluate('window.scan')==['13',13,50],errors
        assert not page.locator('[data-roster-operative]').count()
        assert page.evaluate('pendingScan.setup && pendingScan.guidePlacement && !pendingScan.measure && !pendingScan.identifyAll')
        assert page.evaluate("pendingScan.models.filter(m=>m.side==='npo'&&m.portrait.includes('gauss-reaper')).length") == 7
        page.evaluate('''Promise.all(pendingScan.models.map(m=>{
            const image=new Image(); image.src=m.portrait; return image.decode();
        }))''')
        page.evaluate("pendingScan.complete({A:{x:1,y:2,r:1}},null,null,{A:{x:130,y:280}})")
        assert 'Strategy Phase' in page.inner_text('.next-card')
        page.click('#playerFirst')
        assert 'Firefight Phase' in page.inner_text('.next-card')
        page.click('#rescanVault')
        assert 'identify all miniatures again' in page.inner_text('dialog[open]')
        page.get_by_text('Cancel',exact=True).first.click()
        assert page.evaluate('pendingScan.setup')
        page.click('#rescanVault')
        page.click('#confirmVaultRescan')
        assert page.evaluate('pendingScan.rescan && !pendingScan.refreshOnly')
        page.evaluate('pendingScan.manual()')
        page.click('#scanVault')
        assert page.evaluate('pendingScan.refreshOnly && !pendingScan.rescan')
        assert page.evaluate('!pendingScan.setup && !pendingScan.guidePlacement && pendingScan.measure')
        page.evaluate('pendingScan.manual()')
        page.click('[data-roster-operative=A]')
        page.click('#confirmExperimentalRosterSelection')
        assert page.locator('.human-activation-shell').is_visible()
        assert 'undefined' not in page.inner_text('.human-activation-shell')
        page.get_by_role('button',name='Shoot,',exact=False).first.click()
        def select_attack(ammo=None):
            assert not page.locator('#vaultTarget,#vaultWeapon,#vaultRoll,#vaultMelee').count()
            if page.locator('#playerWeaponSelect option').count():
                page.select_option('#playerWeaponSelect',index=1)
            if ammo:
                page.select_option('#deathwatchAmmo',label=ammo)
            if page.locator('[data-player-combat-target]').count():
                page.locator('[data-player-combat-target]').first.click()
            elif page.locator('#combatTarget option').count():
                page.select_option('#combatTarget',index=1)
            page.click('#openCombatResolution')
        assert page.inner_text('#modalTitle')=='Resolve Shooting Attack'
        assert not page.locator('#deathwatchAmmo').count()
        select_attack()
        page.click('#continuePendingAttack')
        assert '4 / 5 AP' in page.inner_text('.human-activation-shell')
        def nearby(ids):
            page.evaluate("ids=>{TombWorldReconTracking.reachableDoors=()=>ids}",ids)
            page.click('[data-close]:visible')
            page.click('#resumeVault')
        def action(label):
            return page.locator('[data-human-action]').filter(has_text=label)
        nearby([0])
        assert 'Open Hatch to continue' in page.inner_text('.human-activation-shell')
        # After Reposition and Dash the path is relevant only for a usable hatch.
        page.evaluate("pendingScan.token.betrayal.used.push('Reposition','Dash')")
        nearby([])
        assert not page.locator('#pathGuide').count()
        nearby([0])
        assert page.is_visible('#pathGuide')
        page.evaluate("pendingScan.token.betrayal.used.splice(-2)")
        nearby([4])
        assert page.is_visible('#pathGuide')
        assert not page.locator('#pathGuide circle[stroke="#ffc451"]').count()
        action('Dash').click()
        assert not page.locator('#vaultDistance').count()
        assert not page.locator('#pathPreview circle[stroke="#ffc451"]').count()
        page.click('#moveVault')
        assert page.evaluate('pendingScan.moveRadius>0 && pendingScan.moveRadius<=3')
        page.evaluate('pendingScan.manual()')
        assert not page.locator('#vaultDistance').count()
        box=page.locator('#pathPreview svg').bounding_box()
        page.locator('#pathPreview svg').click(position={'x':box['width']*149/1070,'y':box['height']*263/930})
        assert page.inner_text('#pathFeedback').startswith('Move ')
        page.click('#cancelPath')
        assert action('Open Hatch').is_enabled() and action('Breach').is_disabled()
        assert 'South B3' not in page.inner_text('.human-activation-shell')
        nearby([2,3])
        action('Breach').click()
        assert page.locator('.vault-pin').count()==2
        assert page.locator('#door2').inner_text()=='Breach 1'
        page.click('#cancelVaultAccess')
        assert '4 / 5 AP' in page.inner_text('.human-activation-shell')
        page.evaluate("TombWorldReconTracking.reachableDoors=()=>[2]")
        page.click('[data-close]:visible')
        page.click('#resumeVault')
        page.locator('[data-human-action]').filter(has_text='Breach').click()
        assert '3 / 5 AP' in page.inner_text('.human-activation-shell')
        assert page.locator('[data-human-action]').filter(has_text='Open Hatch').is_disabled()
        page.evaluate("TombWorldReconTracking.reachableDoors=()=>[0,1]")
        page.click('[data-close]:visible')
        page.click('#resumeVault')
        page.locator('[data-human-action]').filter(has_text='Open Hatch').click()
        assert page.locator('button[id^=door]').count()==2
        assert page.locator('.vault-pin').count()==2
        assert page.evaluate("document.querySelector('.vault-access-map img').naturalWidth===1070")
        assert page.evaluate("document.querySelector('.vault-access-options').scrollWidth<=window.innerWidth")
        page.click('.vault-pin[data-access="0"]')
        assert page.evaluate('pendingScan.token.betrayal.open.includes(0)')
        assert '2 / 5 AP' in page.inner_text('.human-activation-shell')
        page.locator('[data-human-action]').filter(has_text='Fight').click()
        select_attack()
        def finish_fight():
            page.click('#continueFightResolution')
            for _ in range(12):
                if page.locator('#continueFightResult').count():
                    break
                page.locator('[data-fight-strike]').first.click()
                confirm=page.locator('#confirmExperimentalFightChoice')
                if confirm.count():
                    confirm.click()
            page.click('#continueFightResult')
        finish_fight()
        assert '1 / 5 AP' in page.inner_text('.human-activation-shell')
        page.click('#endHumanActivation')
        assert page.is_visible('#blockedPath')
        page.click('#returnPath')
        action('Reposition').click()
        assert page.is_visible('#pathPreview svg')
        assert not page.locator('#vaultDistance').count()
        page.click('#moveVault')
        assert page.evaluate("pendingScan.movingKey==='A' && pendingScan.moveRadius===6 && !!pendingScan.validateMove({x:280,y:420})")
        assert not page.evaluate("pendingScan.validateMove({x:300,y:263})")
        page.evaluate("pendingScan.complete({A:{x:8,y:6,r:1}},null,null,{A:{x:300,y:263}})")
        assert page.evaluate('pendingScan.token.betrayal.bossMoves>4 && pendingScan.token.betrayal.bossMoves<6')
        # Force a Warrior draw and follow both camera-planned actions.
        page.evaluate('''()=>{
          const deck=pendingScan.token.betrayal.deck;
          const i=deck.indexOf(1);
          [deck[i],deck[12]]=[deck[12],deck[i]];
        }''')
        page.click('#drawCard')
        assert page.evaluate('!pendingScan.measure && !pendingScan.actorKey')
        page.evaluate('''()=>{
          const unit=pendingScan.models.find(m=>m.side==='npo'&&m.ready&&!m.stun);
          window.warriorKey=unit.key;
          pendingScan.accept({actor:unit.key,id:'reposition',action:'Reposition',distance:4,movementConfirmed:true},{});
        }''')
        page.wait_for_function('pendingScan.actorKey===warriorKey')
        assert page.evaluate('pendingScan.models.find(m=>m.key===warriorKey).ap')==1
        if attack=='fight':
            page.evaluate("pendingScan.accept({actor:warriorKey,id:'fight',action:'Fight',target:'A'}, {})")
            assert not page.locator('#vaultTarget,#vaultWeapon,#vaultRoll,#reconTargetMap').count()
            assert page.evaluate("pendingScan.token.fightState.attacker.side==='npo'")
            finish_fight()
        else:
            page.evaluate("""()=>{
              const snapshot={[warriorKey]:{x:2,y:3,r:.63},A:{x:8,y:6,r:1}};
              const original=TombWorldReconTracking.confirmedCover;
              TombWorldReconTracking.confirmedCover=(token,number,positions,from,to)=>{
                TombWorldReconTracking.confirmedCover=original;
                return number==='13' && positions===snapshot && from===warriorKey && to==='A';
              };
              pendingScan.accept({actor:warriorKey,id:'shoot',action:'Shoot',target:'A',closestValidTarget:true},snapshot);
            }""")
            assert page.inner_text('#modalTitle')=='Resolve Combat'
            assert page.inner_text('#combatAttackerName').startswith('Warrior ')
            assert page.inner_text('#combatDefenderName')=='Archivist'
            assert not page.locator('#vaultTarget,#vaultWeapon,#vaultRoll,#vaultCover,#accurateVault,#reconTargetMap').count()
            assert page.evaluate('pendingScan.token.betrayal.shot.cover && pendingScan.token.betrayal.shot.profile.accurate===1')
            page.wait_for_function('!!pendingScan.token.betrayal.shot.defense')
            assert page.evaluate('pendingScan.token.betrayal.shot.defense.some(d=>d.cover)')
            assert page.evaluate('pendingScan.token.betrayal.shot.attack.some(d=>d.automatic==="Accurate 1")')
            page.click('#applyCombat')
        page.click('[data-roster-operative="p:sergeant"]')
        page.click('#confirmExperimentalRosterSelection')
        page.locator('[data-human-action][aria-label^="Reposition,"]').click()
        page.click('#moveVault')
        assert page.evaluate('pendingScan.movingKey')=='p:sergeant'
        page.evaluate("pendingScan.complete({'p:sergeant':{x:1,y:2,r:1}},null,null,{})")
        page.wait_for_selector('.human-activation-shell')
        assert '2 / 3 AP' in page.inner_text('.human-activation-shell')
        assert page.locator('[data-human-action][aria-label^="Reposition,"]').is_disabled()
        assert page.evaluate('document.documentElement.scrollWidth<=390')
        nearby([0,1])
        action('Operate Hatch').click()
        assert page.inner_text('#door0')=='Close Hatch 1'
        assert page.inner_text('#door1')=='Open Hatch 2'
        page.click('#cancelVaultAccess')
        nearby([0])
        action('Close Hatch').click()
        assert '1 / 3 AP' in page.inner_text('.human-activation-shell')
        assert not page.evaluate('pendingScan.token.betrayal.open.includes(0)')
        action('Shoot').click()
        assert page.inner_text('#modalTitle')=='Resolve Shooting Attack'
        assert page.locator('#deathwatchAmmo').count()
        page.click('#cancelPendingAttack')
        assert '1 / 3 AP' in page.inner_text('.human-activation-shell')
        page.evaluate("""()=>{
          const models=pendingScan.models;
          const frame=document.createElement('canvas');
          frame.width=600;frame.height=440;
          const positions=Object.fromEntries(models.map((m,i)=>[m.key,{x:100+i*6,y:120}]));
          TombWorldReconTracking.currentScene=()=>({models,frame,positions,mapped:true,walls:[],
            board:{x0:0,y0:0,x1:600,y1:440,width:30,height:22}});
        }""")
        action('Shoot').click()
        assert page.is_visible('#reconTargetMap canvas')
        assert page.evaluate('document.documentElement.scrollWidth<=390')
        ammo='Severe' if attack=='shoot' else 'Blast 1"'
        select_attack(ammo)
        if attack=='fight':
            page.locator('[data-weapon-rule-target][value^="n:"]').first.check()
            page.check('#tabletopCheckConfirmed')
            page.click('#confirmSecondaryTargets')
            page.click('#continuePendingAttack')
            page.wait_for_selector('#continuePendingAttack:enabled')
        assert page.inner_text('#combatAttackerName')=='Sergeant'
        page.click('#continuePendingAttack')
        if attack=='fight':
            page.click('#continueMultiTargetSummary')
        assert page.evaluate("rule=>Object.values(pendingScan.token.eventState.transactions).some(t=>t.used && t.rule===rule)",ammo)
        page.reload()
        page.wait_for_selector('.vault')
        assert '12 remaining' in page.text_content('.vault')
        page.click('#gameMenuBtn')
        page.click('#menuAbout')
        assert page.locator('#aboutUpdate').is_hidden()
        page.click('#aboutBack')
        page.click('[data-game-view=play]')
        page.evaluate("""()=>{
          TombWorldReconTracking.open=(host,c)=>c.manual();
          for(let i=0;i<600;i++){
            const b=document.querySelector('dialog[open] #endHumanActivation,dialog[open] #blockedPath,dialog[open] #skipPriority')||document.querySelector('#confirmExperimentalRosterSelection:enabled')||
              document.querySelector('[data-roster-operative],#resumeVault,#drawCard,#nextTurn,#playerFirst,#scoreVault');
            if(!b)break;
            b.click();
          }
        }""")
        assert 'DEFEAT' in page.inner_text('.mission-outcome'),errors
        assert not errors,errors
        browser.close()
        server.shutdown()
