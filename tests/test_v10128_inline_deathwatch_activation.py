"""Inline Deathwatch activation is shared across Standard and Experimental."""

from pathlib import Path
import subprocess

from versioning import CURRENT_APP_VERSION

ROOT = Path(__file__).resolve().parents[1]
APP = (ROOT / "app.js").read_text(encoding="utf-8")
INDEX = (ROOT / "index.html").read_text(encoding="utf-8")
CSS = (ROOT / "styles.css").read_text(encoding="utf-8")
WORKER = (ROOT / "service-worker.js").read_text(encoding="utf-8")
README = (ROOT / "README.md").read_text(encoding="utf-8")


def run_js(script):
    result = subprocess.run(["node", "-e", script], cwd=ROOT, text=True, capture_output=True)
    assert result.returncode == 0, result.stderr or result.stdout


def test_card_modes_and_existing_activation_paths():
    run_js(r"""
const fs=require('node:fs'),source=fs.readFileSync('app.js','utf8');
const block=(begin,end)=>source.slice(source.indexOf(begin),source.indexOf(end,source.indexOf(begin)));
const body=block('function nextStepCard(){','function missionStrategyPending()');
const recon=block('function reconTrackingEnabled(){','function showReconTracking(');
const create=new Function('ctx',`
const {state,setNextActivation,playerOperativesRemaining,activationSideName,
experimentalFeaturesEnabled,cameraEnabled,activePlayerActivation,playerName,
experimentalDeathwatchRosterMarkup,remainingPlayerOperatives,activationProgressLabel,
escapeHtml,skipRemainingActivationsControl,activationModelLabel,readyNpos,
isPvpMode,opponentSingularLabel,experimentalNecronRosterMarkup,document,window}=ctx;
${recon};
${body};
return nextStepCard;
`);
function card({experimental=false,team='Deathwatch',side='player',active=null,count=4,pvp=false,camera=true}={}){
  const state={completed:false,phase:'firefight',nextSide:side,playerActivated:1,
    npoActivated:1,initiative:'player'};
  return create({state,setNextActivation:()=>{},playerOperativesRemaining:()=>count,
    activationSideName:x=>x==='player'?team:'Necron',
    experimentalFeaturesEnabled:()=>experimental,cameraEnabled:camera,document:{documentElement:{dataset:{ui:'tomb'}}},activePlayerActivation:()=>active,
    playerName:id=>id,
    experimentalDeathwatchRosterMarkup:(ids,options)=>`<div id="experimentalInlineDeathwatchPicker">ROSTER ${ids.length},${options.inline}</div>`,
    remainingPlayerOperatives:()=>Array.from({length:count},(_,i)=>String(i)),
    activationProgressLabel:()=> 'ACTIVATION 2 OF 13',escapeHtml:String,
    skipRemainingActivationsControl:()=>'<button id="skipRemainingActivations">Skip Remaining</button>',
    activationModelLabel:()=> 'a Deathwatch Operative',readyNpos:()=>[{id:'n1'}],
    isPvpMode:()=>pvp,window:{TombWorldReconTracking:{}},opponentSingularLabel:()=> 'Necron',
    experimentalNecronRosterMarkup:(operatives,options)=>`<div id="experimentalInlineNecronPicker">NECRON ${operatives.length},${options.inline}</div>`
  })();
}
const check=(x,message)=>{if(!x)throw Error(message);};
const standard=card();
check(standard.includes('ROSTER 4,true')&&!standard.includes('id="playerActivation"'),
  'Standard mode must show the promoted inline portrait roster');
const inline=card({experimental:true});
check(inline.includes('ROSTER 4,true')&&inline.includes('id="skipRemainingActivations"')&&
  !inline.includes('id="playerActivation"'), 'Experimental Deathwatch card not consolidated');
check(card({experimental:true,count:1}).includes('ROSTER 1,true'), 'Single remaining operative excluded');
const resumed=card({experimental:true,active:{operativeId:'disruptor'}});
check(resumed.includes('Resume Activation')&&!resumed.includes('experimentalInlineDeathwatchPicker'),
  'An unfinished activation must resume, not start again');
check(card({experimental:true,team:'Kasrkin'}).includes('id="playerActivation"'),
  'Other Kill Teams changed');
const necron=card({experimental:true,side:'npo'});
check(necron.includes('id="experimentalInlineNecronPicker"')&&
  !necron.includes('experimentalInlineDeathwatchPicker'),
  'Necron activation should use its new inline preview, not Deathwatch');
check(card({experimental:false,side:'npo'}).includes('id="experimentalInlineNecronPicker"')&&
  !card({experimental:false,side:'npo'}).includes('id="npoActivation"'),
  'Combined Necron activation must now be standard');
check(!necron.includes('id="startReconTracking"'), 'Automatic Recon must not render a manual scan button');
check(!card({experimental:true,side:'npo',camera:false}).includes('id="startReconTracking"'), 'Camera off must hide NPO scan');
check(!card({experimental:false,side:'npo'}).includes('id="startReconTracking"'), 'Standard must not show scan');
check(!card({experimental:true,side:'npo',pvp:true}).includes('id="startReconTracking"'), 'PvP must not show scan');
""")


def test_shared_rail_in_inline_and_modal_modes_with_keyboard_selection():
    run_js(r"""
const fs=require('node:fs'),source=fs.readFileSync('app.js','utf8');
const block=(begin,end)=>source.slice(source.indexOf(begin),source.indexOf(end,source.indexOf(begin)));
const markup=block('function experimentalDeathwatchRosterMarkup(', 'function showExperimentalDeathwatchRosterRail(');
const binding=block('function bindExperimentalDeathwatchRosterRail(', 'function showPlayerActivation()');
const check=(x,message)=>{if(!x)throw Error(message);};
const createMarkup=new Function('warmDeathwatchPortraitImages','warmDeathKorpsPortraitImages',
  'selectedPlayerTeamName','escapeHtml','playerRosterPortraitMarkup','playerName',markup+
  ';return experimentalDeathwatchRosterMarkup');
const mk=createMarkup(()=>{},()=>{},()=> 'deathwatch',String,id=>'<svg>'+id+'</svg>',id=>id);
const inline=mk(['breacher','demolisher'],{inline:true});
const modal=mk(['breacher','demolisher']);
check(inline.includes('id="experimentalInlineDeathwatchPicker"')&&
  inline.includes('id="confirmExperimentalRosterSelection" disabled')&&
  !inline.includes('data-close>Close Guide'), 'Wrong inline roster actions');
check(modal.includes('data-close>Close Guide')&&
  !modal.includes('experimentalInlineDeathwatchPicker'), 'Existing modal markup changed');

const classes=()=>({add:()=>{},remove:()=>{},toggle:()=>{}});
let focused=null,begun=null,renders=0,resumes=0,active=false;
const buttons=['breacher','demolisher'].map(id=>({
  dataset:{rosterOperative:id},classList:classes(),tabIndex:0,
  querySelector:()=>({scrollHeight:10}),setAttribute(k,v){this[k]=v;},
  focus(){focused=this}
}));
const names=['#confirmExperimentalRosterSelection','#experimentalRosterDetailImage',
  '#experimentalRosterDetailName','#experimentalRosterDetailRole','#experimentalRosterStats'];
const elements=Object.fromEntries(names.map(x=>[x,{
  disabled:true,classList:classes(),removeAttribute:()=>{},innerHTML:'',textContent:''
}]));
const root={id:'experimentalInlineDeathwatchPicker',querySelector:key=>elements[key],querySelectorAll:key=>
  key==='[data-roster-operative]'?buttons:[]};
const bind=new Function('deps',`
const {$$,$,requestAnimationFrame,getComputedStyle,livePlayerOperative,playerDefinition,
 effectiveApl,playerCurrentWounds,playerRosterPortraitMarkup,
 playerName,escapeHtml,beginPlayerActivation,activePlayerActivation,
 resumeCheckpointedGameplayContext,render}=deps;
${binding}
return bindExperimentalDeathwatchRosterRail;
`)({
  $$:(selector,scope)=>[...scope.querySelectorAll(selector)],
  $:(selector,scope)=>scope.querySelector(selector),
  requestAnimationFrame:cb=>cb(),
  getComputedStyle:()=>({lineHeight:'10px'}),
  livePlayerOperative:id=>({id,role:'Veteran',move:6,save:3,wounds:13}),
  playerDefinition:id=>({id,role:'Veteran',apl:3,move:6,save:3,wounds:13}),
  effectiveApl:()=>3,playerCurrentWounds:()=>13,
  playerRosterPortraitMarkup:id=>'<svg>'+id+'</svg>',
  playerName:id=>id,escapeHtml:String,beginPlayerActivation:(id,{refreshPlayCard=false}={})=>{
    begun=id;active=true;if(refreshPlayCard)renders++;return true;
  },
  activePlayerActivation:()=>active?{operativeId:begun}:null,
  resumeCheckpointedGameplayContext:()=>{resumes++;},render:()=>{renders++;}
});
bind(root);
check(elements['#confirmExperimentalRosterSelection'].disabled,
  'Begin Activation must remain disabled until an operative is chosen');
buttons[0].onclick();
check(elements['#confirmExperimentalRosterSelection'].disabled===false &&
  elements['#experimentalRosterDetailName'].textContent==='breacher',
  'Selecting the first operative failed to update detail or confirmation');
buttons[0].onkeydown({key:'ArrowRight',preventDefault(){}});
check(focused===buttons[1] && elements['#experimentalRosterDetailName'].textContent==='demolisher',
  'Keyboard selection failed');
elements['#confirmExperimentalRosterSelection'].onclick();
check(begun==='demolisher'&&renders===1, 'Inline Begin did not start and replace the roster with Resume');
buttons[0].onclick();
elements['#confirmExperimentalRosterSelection'].onclick();
check(begun==='demolisher'&&resumes===1&&renders===1,
  'Reusing the stale picker overwrote an active operative instead of resuming');
""")


def test_inline_refresh_occurs_before_action_modal_updates_active_sidebar():
    begin = APP[APP.index("function beginPlayerActivation(") : APP.index("function playerHumanActionCatalog(")]
    assert "if(refreshPlayCard)render();" in begin
    assert begin.index("save();") < begin.index("if(refreshPlayCard)render();") < begin.index("renderHumanPlayerActionPicker();")
    assert "beginPlayerActivation(selectedId,{refreshPlayCard:root.id==='experimentalInlineDeathwatchPicker'});" in APP


def test_release_gate_and_mobile_layout():
    assert f"const APP_VERSION = '{CURRENT_APP_VERSION}';" in APP
    assert f"const APP_VERSION = '{CURRENT_APP_VERSION}';" in WORKER
    assert f'<div class="version">V{CURRENT_APP_VERSION}</div>' in INDEX
    assert README.startswith(f"# Tomb World Battle Guide v{CURRENT_APP_VERSION}\n\n## v{CURRENT_APP_VERSION}")
    assert "const STORAGE_KEY = 'tombWorldBattleGuide.v1';" in APP
    assert "['deathwatch','death korps'].includes(teamName.toLowerCase())&&document.documentElement.dataset.ui==='tomb'" in APP
    assert "if(inlineDeathwatchPicker)bindExperimentalDeathwatchRosterRail(inlineDeathwatchPicker);" in APP
    assert 'html[data-ui="tomb"] .experimental-inline-deathwatch-card' in CSS
    assert "@media(max-width:600px)" in CSS
    assert "experimentalDeathwatchRosterMarkup(remainingPlayerOperatives(),{inline:true})" in APP
    assert "showExperimentalDeathwatchRosterRail(candidates);" in APP
