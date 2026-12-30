/* ════════════════════════════════════════════════════════════
   출항 전 점검 등록 (목포 · 2027년 1월부터 진도)
   - 현장업무 지정표(근무형태별 선박) + 월별 근무편성표(엑셀 업로드)
   - KOMSA 운항정보(Supabase 함수 mokpo-voyages)로 실제 선박·통제 여부 매칭
   - 체크한 항목은 이 컴퓨터에 저장된 이름으로 기록 → 개인·선박 집계 자동 계산
   ════════════════════════════════════════════════════════════ */
(function(){
'use strict';

/* 센터마다 하나씩 만든다. C = 센터 설정 (맨 아래 createDuty 호출 참고) */
function createDuty(C){
var K = C.center+'_';   /* 서버 키 앞부분: mokpo_insp_…, jindo_insp_… */
var IS_JINDO = C.center==='jindo';
var FN_URL = SB_URL + '/functions/v1/mokpo-voyages';
var FAST_SHIPS = ['썬라이즈','뉴엔젤','뉴돌핀','뉴퀸'];   /* 초쾌속선 순환 선박 */
var DOW = ['일','월','화','수','목','금','토'];
var LS_ME = K+'my_name';
var LS_PLAN = K+'plan_cache';

var DEFAULT_PLAN_TEXT = [
'# 운항관리센터 현장업무 지정표 (동절기 · 2026.12.1.)',
'# [근무명 | 출근시간 | 근무표 칸 | 요일]  다음 줄부터  시간 | 장소 | 선명 | 조건',
'# 근무표 칸: A, B, C, D, D1, E, 정상, 연장A, 연장B1, 연장B2   /  조건: 월~금, 토·일, 익일',
'# 초쾌속선 = 썬라이즈·뉴엔젤·뉴돌핀·뉴퀸 중 그 시간·항로에 운항하는 선박으로 자동 표시',
'',
'[조출 A/C | 04:30 / 05:00 | A, C]',
'05:30 | 5호물양장 | 천사1호',
'05:40 | 5호물양장 | 천사3호',
'06:00 | 5호잔교 | 퍼스트엔젤',
'07:00 | 4호물양장 | 우도랜드1',
'07:50 | 1/2호잔교 | 초쾌속선',
'08:30 | 5호물양장 | 섬사랑10호(13호) | 월~금',
'',
'[조출 B | 05:00 | B]',
'06:30 | 송공 | 뉴드림',
'06:50 | 송공 | 슬로시티5',
'08:35 | 북항 | 도초카훼리',
'10:40 | 가룡 | 슬로시티6',
'',
'[조출 D | 05:30 | D | 월~금]',
'07:00 | 우수영 | 해진고속카페리',
'10:30 | 4호물양장 | 우도랜드1',
'12:30 | 1/2호잔교 | 초쾌속선',
'14:00 | 5호잔교 | 퍼스트엔젤',
'',
'[조출 D1 | 08:00 | D1 | 토·일]',
'08:30 | 5호물양장 | 섬사랑10호(13호)',
'10:30 | 4호물양장 | 우도랜드1',
'12:30 | 1/2호잔교 | 초쾌속선',
'14:00 | 5호잔교 | 퍼스트엔젤',
'',
'[조출 E | 07:00 | E]',
'08:30 | 국제터미널 | 퀸제누비아2',
'10:30 | 5호물양장 | 천사3호',
'13:30 | 4호물양장 | 우도랜드1',
'',
'[정상 | 09:00 | 정상]',
'12:00 | 5호물양장 | 천사1호',
'14:00 | 1/2호잔교 | 뉴퀸',
'15:10 | 5호물양장 | 천사3호',
'17:30 | 5호물양장 | 천사1호',
'',
'[연장 A | 10:00 | 연장A]',
'11:50 | 4호물양장 | 섬사랑6호',
'14:00 | 국제터미널 | 퀸메리',
'15:30 | 1/2호잔교 | 초쾌속선',
'16:00 | 4호물양장 | 우도랜드1',
'',
'[연장 B | 16:15 / 18:30 | 연장B1, 연장B2]',
'01:00 | 국제터미널 | 퀸제누비아 | 익일'
].join('\n');

/* 개인 집계·엑셀·이름 선택에 쓰는 목포 운항관리센터 직원 순서
   (센터장 → 차석 → 책임 → 선임 → 주임 → 운항관리자 → 통신직 → 부장) */
var STAFF_ORDER = C.staff || [
  '정일영','김한주','정병희','김진환','송의연','박수진','김주인','공석표','장수호','임현우',
  '권혁','정주용','차문태','손다윗','정진일','서종성','정채석','홍성욱',
  '박상현','정제상','진충열','황지연','박종훈','송광원','강인석','김상초'
];
/* 명단에 있는 이름은 명단 순서, 없는 이름은 그 뒤에 근무표 순서 → 가나다순 */
function sortByStaffOrder(names, rosterNames){
  var rank=function(n){
    var i=STAFF_ORDER.indexOf(n); if(i>=0) return i;
    var j=rosterNames.indexOf(n); return j>=0 ? 1000+j : 100000;
  };
  return uniq(names).sort(function(a,b){ return rank(a)-rank(b) || a.localeCompare(b,'ko'); });
}

/* ── 상태 ── */
var S = {
  date: clampDate(startOfDay(new Date())),
  tab: 'reg',
  planText: '',
  plan: [],
  variant: {},       /* 'YYYYMMDD' → 고른 지정표 이름 (진도 3인 근무) */
  excel: {}, roster: {},        /* 'YYYY_MM' → payload | null */
  voy: {},           /* 'YYYYMMDD' → {items, fetchedAt} | {error} */
  recs: {},          /* 'YYYYMMDD' → {rowId: payload} */
  extra: {},         /* 'YYYYMMDD' → {extraKey: payload} (추가 선박) */
  month: {},         /* 'YYYYMM' → {rowKey: payload} (집계용) */
  open: {},          /* 펼친 근무형태 */
  rowIndex: {},
  me: localStorage.getItem(LS_ME) || '',
  loading: false
};

/* ── 유틸 ── */
function pad(n){ return (n<10?'0':'')+n; }
function startOfDay(d){ return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
/* 시작일(진도 2027.1.1.) 전 날짜는 보여 주지 않는다 */
function clampDate(d){ return C.start && d<C.start ? new Date(C.start) : d; }
function addDays(d,n){ var x=new Date(d); x.setDate(x.getDate()+n); return startOfDay(x); }
function ymd(d){ return d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate()); }
function ymKey(d){ return d.getFullYear()+'_'+pad(d.getMonth()+1); }
function isWeekend(d){ var w=d.getDay(); return w===0||w===6; }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];}); }
function uniq(a){ var o=[],s={}; a.forEach(function(x){ if(!s[x]){s[x]=1;o.push(x);} }); return o; }
function baseName(n){ return String(n||'').replace(/\s/g,'').replace(/호$/,''); }
function toMin(t){ t=String(t||'').replace(':','').padStart(4,'0'); return (+t.slice(0,2))*60 + (+t.slice(2,4)); }
function fmtTm(t){ t=String(t||'').replace(':','').padStart(4,'0'); return t.slice(0,2)+':'+t.slice(2,4); }
function toast(msg){ if(typeof showToast==='function') showToast(msg); else alert(msg); }
function sbHeaders(){ return {'apikey':SB_KEY,'Authorization':'Bearer '+SB_KEY}; }

/* ── 지정표 파싱 ── */
function parseCond(s){
  s = String(s||'');
  var c = {next:false, days:'all'};
  if(/익일/.test(s)){ c.next = true; s = s.replace(/익일/g,''); }
  if(/월\s*~\s*금|평일/.test(s)) c.days='weekday';
  else if(/토|주말|일요/.test(s)) c.days='weekend';
  return c;
}
function parsePlan(text){
  var groups=[], g=null;
  String(text||'').split(/\r?\n/).forEach(function(line){
    var l=line.trim();
    if(!l || l.charAt(0)==='#') return;
    var m=l.match(/^\[(.*)\]$/);
    if(m){
      var p=m[1].split('|').map(function(x){return x.trim();});
      var codes=(p[2]||'').split(/[,\s·]+/).map(function(x){return x.trim();}).filter(Boolean);
      g={label:p[0]||'근무', time:p[1]||'', codes:codes, days:parseCond(p[3]).days, rows:[]};
      g.key=codes.join('-')||g.label.replace(/\s/g,'');
      groups.push(g); return;
    }
    if(!g) return;
    var f=l.split('|').map(function(x){return x.trim();});
    if(!/^\d{1,2}:?\d{2}$/.test(f[0]||'')) return;
    var c=parseCond(f[3]);
    g.rows.push({time:fmtTm(f[0]), place:f[1]||'', ship:f[2]||'', days:c.days, next:c.next, cond:f[3]||''});
  });
  return groups;
}

/* 진도 지정표: [시기 | 인원] 아래에 '근무 | 시간 | 출근지 | 일일 업무', 그 아래 '- 시간 | 장소 | 선명' */
function parseJindoPlan(text){
  var out=[], t=null, g=null;
  String(text||'').split(/\r?\n/).forEach(function(line){
    var l=line.trim();
    if(!l || l.charAt(0)==='#') return;
    var m=l.match(/^\[(.*)\]$/);
    if(m){
      var p=m[1].split('|').map(function(x){return x.trim();});
      var r=(p[0]||'').match(/(\d+)\s*\.\s*(\d+)\s*\.?\s*~\s*(\d+)\s*(?:월\s*말|\.\s*(\d+))/), n=(p[1]||'').match(/(\d+)\s*인/);
      g=null; t=null;
      if(!r || !n) return;
      t={season:p[0], name:p[1], n:+n[1], from:+r[1]*100+ +r[2], to:+r[3]*100+(r[4]?+r[4]:31), groups:[]};
      out.push(t); return;
    }
    if(!t) return;
    if(l.charAt(0)==='-'){
      var f=l.slice(1).split('|').map(function(x){return x.trim();});
      if(g && /^\d{1,2}:?\d{2}$/.test(f[0]||'') && f[2]) g.rows.push({time:fmtTm(f[0]), place:f[1]||'', ship:f[2], days:'all', next:false, cond:''});
      return;
    }
    var q=l.split('|').map(function(x){return x.trim();});
    g={label:q[0], time:q[1]||'', depart:q[2]||'', duty:q[3]||'', codes:[q[0].replace(/\s/g,'').replace(/^조출/,'')], days:'all', key:q[0].replace(/\s/g,''), rows:[]};
    t.groups.push(g);
  });
  return out.filter(function(x){ return x.groups.length; });
}
/* 그날 쓸 수 있는 진도 지정표들 (시기 + 근무 인원). 근무표와 근무 이름이 가장 많이 맞는 것이 앞 */
function jindoChoices(d){
  var md=(d.getMonth()+1)*100+d.getDate(), rd=rosterDay(d)||{};
  var codes=Object.keys(rd).map(function(c){ return c.replace(/^정상.*/,'정상'); });
  var people=uniq([].concat.apply([],Object.keys(rd).map(function(c){return rd[c];})));
  var list=S.plan.filter(function(t){ return t.from<=t.to ? (md>=t.from&&md<=t.to) : (md>=t.from||md<=t.to); });
  if(!list.length) return [];
  var ns=list.map(function(t){return t.n;}), want=Math.min(Math.max(people.length,Math.min.apply(null,ns)),Math.max.apply(null,ns));
  var hint=((S.roster[ymKey(d)]||{}).hints||{})[String(d.getDate())]||'';   /* 근무표에 우수영B/쉬미B로 적힌 날은 그 지정표를 먼저 */
  var fit=function(t){ return t.groups.filter(function(g){ return codes.indexOf(g.codes[0])>=0; }).length*2 + (hint && t.name.indexOf(hint)>=0 ? 1 : 0); };
  return list.filter(function(t){ return t.n===want; }).map(function(t,i){ return {t:t,i:i,f:fit(t)}; })
    .sort(function(a,b){ return b.f-a.f || a.i-b.i; }).map(function(x){ return x.t; });
}
function jindoTemplate(d){
  var list=jindoChoices(d), v=S.variant[ymd(d)];
  return list.filter(function(t){ return t.name===v; })[0] || list[0] || null;
}
/* 지정표 근무에 사람을 맞춘다. 이름이 같은 근무부터, 남은 사람은 빈 근무 → 정상 순 */
function jindoGroups(t, d){
  if(!t) return [];
  var rd=rosterDay(d)||{};
  var gs=t.groups.map(function(g){ return Object.assign({},g,{people:[]}); }), rest=[];
  ['A','B','정상A','정상B'].concat(Object.keys(rd)).filter(function(c,i,a){ return a.indexOf(c)===i && rd[c]; }).forEach(function(c){
    var base=c.replace(/^정상.*/,'정상'), g=gs.filter(function(x){ return x.codes[0]===base; })[0];
    if(g && !g.people.length) g.people=rd[c].slice(); else rest.push(rd[c]);
  });
  rest.forEach(function(ps){
    var g=gs.filter(function(x){ return !x.people.length; })[0] || gs.filter(function(x){ return x.codes[0]==='정상'; })[0] || gs[gs.length-1];
    g.people=uniq(g.people.concat(ps));
  });
  return gs;
}
/* 그날의 지정표 근무 목록 */
function planGroups(d){ return IS_JINDO ? jindoGroups(jindoTemplate(d), d) : weekendGroups(d); }
/* 근무표에 토·일도 'D'로 적힌 날(2027년 1월부터): D는 요일 구분 없이 평일과 같은 시간·배로 보고 D1은 뺀다.
   D1에만 있던 배는 평일에 그 배를 맡는 근무로 보낸다(없으면 D에 남긴다).
   근무표에 D1로 적힌 날(2026년 12월)은 지정표 그대로 */
function weekendGroups(d){
  var rd=rosterDay(d);
  if(!isWeekend(d) || !rd) return S.plan;
  var out=S.plan;
  S.plan.forEach(function(g){
    if(g.days!=='weekday' || g.codes.length!==1 || !peopleFor(g,rd).length) return;
    var w=S.plan.filter(function(x){ return x.days==='weekend' && x.codes.length===1 && x.codes[0]===g.codes[0]+'1'; })[0];
    if(!w || peopleFor(w,rd).length) return;
    var same=function(a){ return function(b){ return a.time===b.time && baseName(a.ship)===baseName(b.ship); }; };
    out=out.filter(function(x){ return x!==w; });
    w.rows.filter(function(r){ return !g.rows.some(same(r)); }).forEach(function(r){
      var moved=false;
      out=out.map(function(x){
        if(moved || !x.rows.some(function(b){ return b.days==='weekday' && same(r)(b); })) return x;
        moved=true;
        return Object.assign({},x,{rows:x.rows.map(function(b){ return same(r)(b) ? Object.assign({},b,{days:'all'}) : b; })});
      });
      if(!moved) out=out.map(function(x){ return x.key===g.key ? Object.assign({},x,{rows:x.rows.concat([r])}) : x; });
    });
  });
  return out;
}
/* 점검 기록 번호. 진도는 지정표를 바꿔도 같은 배의 기록이 이어지도록 근무 이름을 넣지 않는다 */
function rowId(g, r){ return (IS_JINDO?'':g.key+'_')+r.time.replace(':','')+'_'+baseName(r.ship); }
async function setVariant(name){
  var d=S.date, ds=ymd(d), old=S.variant[ds], recs=S.recs[ds]||{};
  var cur=jindoTemplate(d), next=jindoChoices(d).filter(function(t){ return t.name===name; })[0];
  if(!next || next===cur) return;
  var ids={}; next.groups.forEach(function(g){ g.rows.forEach(function(r){ ids[rowId(g,r)]=true; }); });
  var lost=[]; cur.groups.forEach(function(g){ g.rows.forEach(function(r){ var x=recs[rowId(g,r)]; if(x && !x.deleted && !ids[rowId(g,r)]) lost.push(r.time+' '+r.ship); }); });
  if(lost.length){ toast('바꾸면 빠지는 배에 점검 체크가 있습니다. 먼저 해제해 주세요: '+lost.join(', ')); return; }
  S.variant[ds]=name; render();
  var ok=await cloudUpsert(K+'shift_'+ds, {date:ds, variant:name, by:S.me||'', at:new Date().toISOString()});
  if(!ok){ S.variant[ds]=old; render(); toast('저장 실패 — 인터넷 연결을 확인해 주세요'); }
}
async function loadVariant(ds){
  if(!IS_JINDO) return;
  var row=await cloudFetch(K+'shift_'+ds);
  if(row && row.payload) S.variant[ds]=row.payload.variant;
}

/* ── 매칭 ── */
function aliases(ship){
  var s=String(ship||'').replace(/\s/g,'');
  if(s==='초쾌속선') return FAST_SHIPS.slice();
  var m=s.match(/^(\D+?)(\d+)호?\((\d+)호?\)$/);
  if(m) return [m[1]+m[2], m[1]+m[3]];
  return [baseName(s)];
}
function portOf(place){
  var p=String(place||'');
  if(/북항/.test(p)) return '목포(북항)';
  if(/물양장|잔교|국제|여객터미널|목포/.test(p)) return '목포';
  return p.replace(/\s/g,'');
}
function portOk(op, port){
  op=String(op||'');
  if(port==='목포') return op.indexOf('목포')===0;
  return op===port || op.indexOf(port)===0;
}
function matchRow(row, voy){
  if(!voy || voy.error) return {kind:'nodata'};
  var items=voy.items||[];
  var names=aliases(row.ship), port=portOf(row.place), tm=toMin(row.time);
  var isNamed=function(v){ return names.indexOf(baseName(v.nm))>=0; };
  var routes=uniq(items.filter(function(v){ return isNamed(v)&&portOk(v.op,port); }).map(function(v){return v.rt;}));
  if(!routes.length) routes=uniq(items.filter(isNamed).map(function(v){return v.rt;}));
  if(!routes.length) return {kind:'none'};
  var pool=items.filter(function(v){ return routes.indexOf(v.rt)>=0 && portOk(v.op,port); });
  var exact=pool.filter(function(v){ return toMin(v.tm)===tm; });
  var pickOne=function(list){
    list.sort(function(a,b){ return (isNamed(b)?1:0)-(isNamed(a)?1:0) || Math.abs(toMin(a.tm)-tm)-Math.abs(toMin(b.tm)-tm); });
    return list[0];
  };
  var v, kind;
  if(exact.length){ v=pickOne(exact); kind='exact'; }
  else {
    var near=pool.filter(function(x){ return Math.abs(toMin(x.tm)-tm)<=60; });
    if(!near.length) return {kind:'none', route:routes.join(', ')};
    v=pickOne(near); kind='near';
  }
  var st=v.st==='비운'?'비운항':v.st;
  return {kind:kind, ship:v.nm, time:fmtTm(v.tm), route:v.rt, port:v.op, st:st, rs:v.rs,
          changed:!isNamed(v), blocked:/통제|비운/.test(v.st)};
}

/* 통제·비운항 사유: "기타/장기계선" → "기타(장기계선)", "선박검사" → "선박검사" */
function reasonText(rs){
  var parts=String(rs||'').split('/').map(function(s){ return s.trim(); }).filter(Boolean);
  if(!parts.length) return '';
  var main=parts[0], detail=parts.slice(1).join(', ');
  return detail ? main+'('+detail+')' : main;
}

/* ── 추가 선박 ── */
var EXTRA_G={key:'추가', label:'추가', time:'', codes:[], rows:[]};
function extraRows(ds){
  var e=S.extra[ds]||{};
  return Object.keys(e).filter(function(k){ return e[k] && !e[k].deleted; }).map(function(k){
    var p=e[k]; return {time:p.time, place:p.place||'', ship:p.ship, route:p.route, extraKey:k, days:'', next:false};
  }).sort(function(a,b){ return toMin(a.time)-toMin(b.time); });
}
/* 추가 행은 고른 운항(시간+선명+항로)을 그대로 찾아 현재 상태를 보여 줌 */
function matchExtra(r, voy){
  if(!voy || voy.error) return {kind:'nodata'};
  var v=(voy.items||[]).filter(function(x){ return toMin(x.tm)===toMin(r.time) && baseName(x.nm)===baseName(r.ship) && x.rt===r.route; })[0];
  if(!v) return {kind:'none', route:r.route};
  return {kind:'exact', ship:v.nm, time:fmtTm(v.tm), route:v.rt, port:v.op, st:v.st==='비운'?'비운항':v.st, rs:v.rs,
          changed:false, blocked:/통제|비운/.test(v.st)};
}
/* 센터 담당 항로 (목포: Supabase centers.selected_routes) — 못 불러오면 아래 기본값 */
var MOKPO_ROUTES_DEFAULT=C.routes || ['우수영-상태동리','진도-서거차','진도-제주','진도-죽도','율목-진도','계마-안마','남강-가산','도초-목포','도초-우이',
  '목포-상태동리','목포-상태서리','목포-외달','목포-율목','목포-홍도','목포-제주','북강-북강','송공-병풍','송공-흑산','송도-병풍',
  '쉬미-가사','웅곡-신도','증도-자은','진리-재원','하의-도초','향화-낙월','향화-송이'];
async function loadMokpoRoutes(){
  if(S.routes) return S.routes;
  if(C.routes) return S.routes=C.routes.slice();
  try{
    var res=await fetch(SB_URL+'/rest/v1/centers?select=selected_routes&center_name=eq.'+encodeURIComponent('목포센터'),{headers:sbHeaders()});
    var j=await res.json();
    var list=(j && j[0] && j[0].selected_routes) || [];
    S.routes=list.length ? list : MOKPO_ROUTES_DEFAULT.slice();
  }catch(e){ S.routes=MOKPO_ROUTES_DEFAULT.slice(); }
  S.routes.sort(function(a,b){ return a.localeCompare(b,'ko'); });
  return S.routes;
}
function routeMatches(q){
  q=String(q||'').replace(/\s/g,'');
  var all=S.routes||MOKPO_ROUTES_DEFAULT;
  return q ? all.filter(function(r){ return r.replace(/\s/g,'').indexOf(q)>=0; }) : all.slice();
}
/* 입력할 때마다 항로 목록을 바로 걸러서 보여 줌 */
function showRouteSug(){
  var inp=document.getElementById('mkXRoute'), box=document.getElementById('mkXSug'); if(!inp||!box) return;
  var list=routeMatches(inp.value);
  box.innerHTML=list.length ? list.map(function(r){ return '<button type="button" class="mk-sug-i" data-act="x-pick" data-r="'+esc(r)+'">'+esc(r)+'</button>'; }).join('')
                            : '<div class="mk-sug-none">일치하는 '+C.name+' 항로가 없습니다</div>';
  box.style.display='block';
}
function hideRouteSug(){ var box=document.getElementById('mkXSug'); if(box) box.style.display='none'; }
function voyagesForRoute(text){
  var voy=S.voy[ymd(S.date)], items=(voy&&voy.items)||[];
  var q=String(text||'').replace(/\s/g,''); if(!q) return [];
  var allowed=S.routes||MOKPO_ROUTES_DEFAULT;
  items=items.filter(function(v){ return allowed.indexOf(v.rt)>=0; });   /* 담당 항로만 */
  var list=items.filter(function(v){ return v.rt===q; });
  if(!list.length) list=items.filter(function(v){ return String(v.rt||'').replace(/\s/g,'').indexOf(q)>=0; });
  return list.slice().sort(function(a,b){ return toMin(a.tm)-toMin(b.tm) || String(a.rt).localeCompare(String(b.rt),'ko'); });
}
function fillVoySelect(){
  var inp=document.getElementById('mkXRoute'), sel=document.getElementById('mkXVoy'); if(!inp||!sel) return;
  var list=voyagesForRoute(inp.value);
  S._xList=list;
  sel.innerHTML = !inp.value.trim() ? '<option value="">항로를 먼저 입력하세요</option>' :
    (list.length ? '<option value="">시간·선박 선택 ('+list.length+'건)</option>'+list.map(function(v,i){
      return '<option value="'+i+'">'+fmtTm(v.tm)+'  '+esc(v.nm)+'  · '+esc(v.rt)+' · '+esc(v.op)+(v.st&&v.st!=='정상'?' ['+esc(v.st==='비운'?'비운항':v.st)+']':'')+'</option>';
    }).join('') : '<option value="">그 항로의 운항이 없습니다</option>');
}
async function addExtra(){
  if(!S.me){ askName(); return; }
  var sel=document.getElementById('mkXVoy'), pl=document.getElementById('mkXPlace');
  var v=(S._xList||[])[+sel.value];
  if(sel.value==='' || !v){ toast('시간·선박을 선택해 주세요'); return; }
  var place=pl.value.trim();
  if(!place){ toast('장소를 입력해 주세요'); pl.focus(); return; }
  var ds=ymd(S.date), k=String(v.tm).replace(':','').padStart(4,'0')+'_'+baseName(v.nm);
  var ex=S.extra[ds]=S.extra[ds]||{};
  if(ex[k] && !ex[k].deleted){ toast('이미 추가된 선박입니다'); return; }
  var p={date:ds, time:fmtTm(v.tm), ship:v.nm, route:v.rt, op:v.op, place:place, by:S.me, at:new Date().toISOString()};
  var cur=ex[k]; ex[k]=p; S.open['추가']=true; render();
  var ok=await cloudUpsert(K+'extra_'+ds+'_'+k, p);
  if(!ok){ ex[k]=cur; render(); toast('추가 실패 — 인터넷 연결을 확인해 주세요'); return; }
  toast('추가됨: '+fmtTm(v.tm)+' '+v.nm);
}
async function delExtra(k){
  var ds=ymd(S.date), ex=S.extra[ds]||{}, cur=ex[k]; if(!cur) return;
  var id='추가_'+k, rec=(S.recs[ds]||{})[id];
  if(rec && !rec.deleted){ toast('점검 체크를 먼저 해제해 주세요'); return; }
  if(!confirm(cur.time+' '+cur.ship+' 을(를) 추가 목록에서 뺄까요?')) return;
  var next=Object.assign({},cur,{deleted:true, delBy:S.me||'', delAt:new Date().toISOString()});
  ex[k]=next; render();
  var ok=await cloudUpsert(K+'extra_'+ds+'_'+k, next);
  if(!ok){ ex[k]=cur; render(); toast('삭제 실패 — 인터넷 연결을 확인해 주세요'); }
}

/* ── 서버 ── */
async function fetchLike(prefix){
  var out=[], offset=0;
  while(true){
    var url=SB_URL+'/rest/v1/vessel_inspection_sync?key=like.'+encodeURIComponent(prefix+'*')+
            '&select=key,payload,updated_at&order=key.asc&limit=1000&offset='+offset;
    var res=await fetch(url,{headers:sbHeaders()});
    if(!res.ok) throw new Error('조회 실패 '+res.status);
    var rows=await res.json();
    out=out.concat(rows);
    if(rows.length<1000) break;
    offset+=1000;
  }
  return out;
}
async function loadPlan(){
  var row=null;
  try{ row=await cloudFetch(K+'plan'); }catch(e){}
  if(row && row.payload && row.payload.text){
    S.planText=row.payload.text;
    try{ localStorage.setItem(LS_PLAN, S.planText); }catch(e){}
  } else {
    S.planText=localStorage.getItem(LS_PLAN) || (IS_JINDO ? '' : DEFAULT_PLAN_TEXT);
  }
  S.plan=IS_JINDO ? parseJindoPlan(S.planText) : parsePlan(S.planText);
}
/* 근무 공유 앱에서 이 센터의 근무를 읽는다. 1분 안에는 다시 받지 않는다 */
var SHARED_SITE=C.site, _shared=null;
async function loadShared(){
  if(_shared && Date.now()-_shared.at<60*1000) return _shared;
  try{
    var res=await fetch(SB_URL+'/rest/v1/work_widget_states?workspace_id=eq.default&state_type=in.(core,users)&select=state_type,data,updated_at',{headers:sbHeaders()});
    if(!res.ok) throw new Error('HTTP '+res.status);
    var o={at:Date.now()};
    (await res.json()).forEach(function(r){ o[r.state_type]=r.data; if(r.state_type==='users') o.updatedAt=r.updated_at; });
    if(o.core && o.users) _shared=o;
  }catch(e){ console.warn('공유 앱 근무 조회 실패', e); }
  return _shared;   /* 실패하면 직전에 받은 것을 쓴다 */
}
/* 공유 앱 근무 → {days:{'1':{A:[이름]}}}. 휴무·연가·출장·공가는 현장 근무가 아니므로 뺀다 */
function sharedRoster(o, d){
  if(!o) return null;
  var code={}, order=[], hintOf={}, hints={};
  (o.core.workTypes||[]).forEach(function(w){
    if(w.dispatchSiteId!==SHARED_SITE) return;
    var l=String(w.label||'').replace(/\s/g,''), c=null;
    if(/^조출.+/.test(l)) c=l.slice(2);
    else if(IS_JINDO && /^(우수영|쉬미)B$/.test(l)){ c='B'; hintOf[w.id]=l; }   /* 2027: 조출B를 출근지(우수영/쉬미)로 나눠 적는다. 지정표 근무는 그대로 B */
    else if(l==='정상' || /^연장.+/.test(l) || (IS_JINDO && /^(정상|연장)/.test(l))) c=l;
    if(c){ code[w.id]=c; order.push(c); }
  });
  var pre=d.getFullYear()+'-'+pad(d.getMonth()+1)+'-', days={}, names=[], used={};
  var prof=o.users.userProfiles||{}, sch=o.users.userSchedules||{};
  Object.keys(sch).forEach(function(k){
    var n=String((prof[k]&&prof[k].name)||k.split('::')[1]||'').trim();
    if(!isPersonName(n)) return;
    Object.keys(sch[k]||{}).forEach(function(ds){
      var c=ds.indexOf(pre)===0 && code[sch[k][ds]];
      if(!c) return;
      var day=String(+ds.slice(8)), rec=days[day]=days[day]||{};
      rec[c]=rec[c]||[]; if(rec[c].indexOf(n)<0) rec[c].push(n);
      if(hintOf[sch[k][ds]]) hints[day]=hintOf[sch[k][ds]];
      used[c]=true; if(names.indexOf(n)<0) names.push(n);
    });
  });
  if(!names.length) return null;
  return {days:days, names:names, hints:hints, codes:uniq(order).filter(function(c){return used[c];}), updatedAt:o.updatedAt};
}
/* 공유 앱 근무가 우선. 공유 앱에 근무가 하나도 없는 날만 올린 엑셀로 채운다 */
async function loadRoster(d){
  var k=ymKey(d), shared=sharedRoster(await loadShared(), d);
  if(!IS_JINDO && !S.excel.hasOwnProperty(k)){
    try{ var row=await cloudFetch(K+'roster_'+k); S.excel[k]=(row && row.payload) ? cleanRoster(row.payload) : null; }catch(e){}
  }
  var ex=S.excel[k]||null, r=ex;
  if(shared){
    r=Object.assign({year:d.getFullYear(), month:d.getMonth()+1, shared:true, sharedDays:Object.keys(shared.days).length}, shared);
    if(ex) Object.keys(ex.days||{}).forEach(function(x){
      if(r.days[x]) return;
      r.days[x]=ex.days[x];
      Object.keys(ex.days[x]).forEach(function(c){
        if(r.codes.indexOf(c)<0) r.codes.push(c);
        ex.days[x][c].forEach(function(n){ if(r.names.indexOf(n)<0) r.names.push(n); });
      });
    });
  }
  S.roster[k]=r;
  return r;
}
async function loadVoyages(ds, force){
  if(!force && S.voy[ds] && !S.voy[ds].error && (Date.now()-S.voy[ds].loadedAt)<5*60*1000) return S.voy[ds];
  try{
    var res=await fetch(FN_URL+'?ymd='+ds,{headers:sbHeaders()});
    var j=await res.json();
    if(!j.ok) throw new Error(j.error||('HTTP '+res.status));
    S.voy[ds]={items:j.items, fetchedAt:j.fetchedAt, loadedAt:Date.now()};
  }catch(e){
    S.voy[ds]={error:String(e.message||e), loadedAt:Date.now()};
  }
  return S.voy[ds];
}
async function loadDayRecs(ds){
  var rows=await fetchLike(K+'insp_'+ds+'_');
  var m={};
  rows.forEach(function(r){ m[r.key.slice((K+'insp_'+ds+'_').length)]=r.payload; });
  S.recs[ds]=m;
  return m;
}
/* 지정표 외에 그날 추가한 선박 (한 행 = 한 키) */
async function loadExtras(ds){
  var pre=K+'extra_'+ds+'_';
  var rows=await fetchLike(pre);
  var m={};
  rows.forEach(function(r){ if(r.key.indexOf(pre)===0) m[r.key.slice(pre.length)]=r.payload; });
  S.extra[ds]=m;
  return m;
}
async function loadMonthRecs(d){
  var mk=d.getFullYear()+pad(d.getMonth()+1);
  var rows=await fetchLike(K+'insp_'+mk);
  var m={};
  rows.forEach(function(r){ m[r.key]=r.payload; });
  S.month[mk]=m;
  return m;
}

/* ── 근무표 ── */
function rosterDay(d){
  var r=S.roster[ymKey(d)];
  return (r && r.days && r.days[String(d.getDate())]) || null;
}
function peopleFor(g, rd){
  if(g.people) return g.people;   /* 진도는 지정표를 고를 때 이미 맞춰 둠 */
  if(!rd) return [];
  var out=[];
  g.codes.forEach(function(c){ (rd[c]||[]).forEach(function(n){ if(out.indexOf(n)<0) out.push(n); }); });
  return out;
}
function dayOk(days, d){
  if(days==='weekday') return !isWeekend(d);
  if(days==='weekend') return isWeekend(d);
  return true;
}
function groupVisible(g, d, rd){
  if(peopleFor(g, rd).length) return true;
  return dayOk(g.days, d);
}

/* 근무편성표 엑셀 파싱 */
function excelSerialToDate(v){
  if(typeof v==='number') return new Date(Math.round((v-25569)*86400000));
  var m=String(v||'').match(/(\d{4})\D+(\d{1,2})/);
  return m ? new Date(+m[1], +m[2]-1, 1) : null;
}
function splitNames(v){
  return String(v==null?'':v).split(/[\n\r,\/·]+/).map(function(x){return x.replace(/\(.*?\)/g,'').trim();})
    .filter(isPersonName);
}
/* 사람 이름은 한글 2~5자만 인정 (O, ok 같은 표시 문자 제외) */
function isPersonName(x){ return /^[가-힣]{2,5}$/.test(String(x||'').trim()); }
function cleanRoster(p){
  if(!p) return p;
  p.names=(p.names||[]).filter(isPersonName);
  Object.keys(p.days||{}).forEach(function(d){ var rec=p.days[d]||{};
    Object.keys(rec).forEach(function(c){ rec[c]=(rec[c]||[]).filter(isPersonName); if(!rec[c].length) delete rec[c]; }); });
  return p;
}
function parseRosterWorkbook(wb, fileName){
  var ws=wb.Sheets[wb.SheetNames[0]];
  var aoa=XLSX.utils.sheet_to_json(ws,{header:1, raw:true, defval:''});
  (ws['!merges']||[]).forEach(function(mg){
    if(mg.s.r>3) return; /* 머리글 영역만 병합 채우기 */
    var v=(aoa[mg.s.r]||[])[mg.s.c];
    for(var r=mg.s.r;r<=mg.e.r;r++){ aoa[r]=aoa[r]||[]; for(var c=mg.s.c;c<=mg.e.c;c++){ if(aoa[r][c]===''||aoa[r][c]==null) aoa[r][c]=v; } }
  });
  var hr=-1;
  for(var i=0;i<Math.min(aoa.length,10);i++){ if(String(aoa[i][0]).replace(/\s/g,'')==='날짜'){ hr=i; break; } }
  if(hr<0) throw new Error('"날짜" 머리글을 찾지 못했습니다.');
  var grp=aoa[hr]||[], sub=aoa[hr+1]||[];
  var colCode={};
  for(var c=2;c<Math.max(grp.length,sub.length);c++){
    var g=String(grp[c]||'').replace(/\s/g,''), s=String(sub[c]||'').replace(/\s/g,'');
    var paren=(s.match(/\(([^)]*)\)/)||[])[1]||'';
    if(/조기출근|조출/.test(g) && paren) colCode[c]=paren;
    else if(/정상/.test(s)) colCode[c]='정상';
    else if(/연장/.test(g+s) && paren) colCode[c]='연장'+paren;
  }
  if(!Object.keys(colCode).length) throw new Error('근무 칸(조출·정상·연장)을 찾지 못했습니다.');
  var d0=null;
  for(var t=0;t<hr && !d0;t++){ for(var cc=0;cc<(aoa[t]||[]).length && !d0;cc++){ var x=aoa[t][cc]; if(typeof x==='number' && x>40000) d0=excelSerialToDate(x); } }
  if(!d0){ var mm=String(fileName||'').match(/(\d{4})년\s*(\d{1,2})월/); if(mm) d0=new Date(+mm[1],+mm[2]-1,1); }
  if(!d0) throw new Error('근무표의 연·월을 찾지 못했습니다.');
  var days={}, names=[];
  for(var r=hr+2;r<aoa.length;r++){
    var row=aoa[r]||[], day=row[0];
    if(typeof day!=='number' || day<1 || day>31) { if(String(day).trim()==='' ) continue; else if(Object.keys(days).length) break; else continue; }
    var rec={};
    for(var cx=2;cx<row.length;cx++){
      var nm=splitNames(row[cx]);
      nm.forEach(function(n){ if(names.indexOf(n)<0) names.push(n); });
      var code=colCode[cx];
      if(code && nm.length){ rec[code]=(rec[code]||[]).concat(nm); }
    }
    days[String(day)]=rec;
  }
  return {year:d0.getFullYear(), month:d0.getMonth()+1, days:days, names:names,
          codes:uniq(Object.keys(colCode).map(function(k){return colCode[k];})), fileName:fileName||'', uploadedAt:new Date().toISOString()};
}

/* ── 렌더 공통 ── */
function root(){ return document.getElementById(C.page); }
function render(){
  var el=root(); if(!el) return;
  var d=S.date;
  var html='<div class="shell mk">'+
    '<div class="page-header">'+
      '<div><div class="page-title">여객선 출항 전 점검 등록</div>'+
      '<div class="page-meta">'+C.name+' 운항관리센터 · 현장업무 지정표 기준</div></div>'+
      '<div class="mk-me">'+(S.me?'이 컴퓨터: <b>'+esc(S.me)+'</b>':'<span class="mk-warn">이 컴퓨터 이름 미등록</span>')+
      ' <button class="btn btn-surface mk-sm" data-act="name">'+(S.me?'변경':'등록')+'</button></div>'+
    '</div>'+
    '<div class="mk-bar">'+
      '<div class="mk-tabs">'+
        tabBtn('reg','등록')+tabBtn('person','개인 집계')+tabBtn('ship','선박 집계')+tabBtn('set','설정')+
      '</div>'+
      '<div class="mk-datenav">'+
        '<button class="btn btn-surface mk-sm" data-act="prev">◀</button>'+
        '<span class="mk-date">'+(S.tab==='reg' ? d.getFullYear()+'. '+(d.getMonth()+1)+'. '+d.getDate()+'. ('+DOW[d.getDay()]+')' : d.getFullYear()+'년 '+(d.getMonth()+1)+'월')+'</span>'+
        '<button class="btn btn-surface mk-sm" data-act="next">▶</button>'+
        '<button class="btn btn-surface mk-sm" data-act="today">오늘</button>'+
      '</div>'+
    '</div>'+
    '<div id="mkBody">'+(S.loading?'<div class="mk-empty">불러오는 중…</div>':body())+'</div>'+
  '</div>';
  el.innerHTML=html;
}
function tabBtn(k,label){ return '<button class="month-tab'+(S.tab===k?' active':'')+'" data-act="tab" data-tab="'+k+'">'+label+'</button>'; }
function body(){
  if(S.tab==='reg') return regBody();
  if(S.tab==='person') return personBody();
  if(S.tab==='ship') return shipBody();
  return setBody();
}

/* ── 등록 화면 ── */
function regBody(){
  var d=S.date, ds=ymd(d), rd=rosterDay(d), recs=S.recs[ds]||{};
  var voy=S.voy[ds];
  /* '익일' 출항(연장 B 01:00)은 그 출항 날짜 화면 맨 위에, 전날 근무자로 표시 */
  var rdPrev=rosterDay(addDays(d,-1));
  var isPrevShift=function(g){ return g.rows.length>0 && g.rows.every(function(r){ return r.next; }); };
  S.rowIndex={};
  var info=[];
  if(!S.roster[ymKey(d)]) info.push('<span class="mk-warn">'+(d.getMonth()+1)+'월 근무표가 없습니다 — '+(IS_JINDO?'근무표 작성에서 저장하면 나옵니다.':'설정에서 근무편성표 엑셀을 올려 주세요.')+'</span>');
  if(voy && voy.error) info.push('<span class="mk-warn">운항정보를 불러오지 못했습니다 ('+esc(voy.error)+') — 지정표 선명으로 표시합니다.</span>');
  else if(voy && voy.fetchedAt){ var fa=new Date(voy.fetchedAt); info.push('운항정보 '+pad(fa.getHours())+':'+pad(fa.getMinutes())+' 기준'); }
  var pg=dayProgress(dayRows(d));
  var html='<div class="mk-info">'+info.join(' · ')+' <button class="btn btn-surface mk-sm" data-act="refresh">↻ 새로고침</button>'+
    ' <span class="mk-prog'+(pg.complete?' full':'')+'">전체 '+pg.done+' / '+pg.total+'</span>'+
    ' <button class="btn btn-surface mk-sm" data-act="print">🖨 보고서 출력</button></div>';
  var choices=IS_JINDO ? jindoChoices(d) : [], tpl=IS_JINDO ? jindoTemplate(d) : null;
  if(tpl) html+='<div class="mk-info">지정표 '+esc(tpl.season)+' · '+(choices.length>1
    ? choices.slice().sort(function(a,b){ return S.plan.indexOf(a)-S.plan.indexOf(b); }).map(function(t){ return '<button class="month-tab'+(t===tpl?' active':'')+'" data-act="variant" data-v="'+esc(t.name)+'">'+esc(t.name)+'</button>'; }).join('')+
      '<span class="mk-dim">가사페리 쉬미 07:00편을 점검하는 날은 (쉬미B)를 고르세요</span>'
    : '<b>'+esc(tpl.name)+'</b>')+'</div>';
  var groups=planGroups(d).filter(function(g){ return groupVisible(g,d,isPrevShift(g)?rdPrev:rd); });
  groups=groups.filter(isPrevShift).concat(groups.filter(function(g){ return !isPrevShift(g); }));
  if(!groups.length) return html+'<div class="mk-empty">지정표가 비어 있습니다.</div>';
  groups.forEach(function(g){
    var prevShift=isPrevShift(g);
    var people=peopleFor(g, prevShift?rdPrev:rd);
    var mine=S.me && people.indexOf(S.me)>=0;
    var rows=g.rows.filter(function(r){ return dayOk(r.days,d); });
    var done=0, total=0;
    var rowsHtml=rows.map(function(r){
      var id=rowId(g,r);
      var m=matchRow(r, voy);
      S.rowIndex[id]={g:g,r:r,m:m};
      var rec=recs[id]; var checked=rec && !rec.deleted;
      if(!(m.blocked)) total++;
      if(checked) done++;
      return rowHtml(id,r,m,rec,checked);
    }).join('');
    var isOpen = S.open.hasOwnProperty(g.key) ? S.open[g.key] : mine;
    html+='<div class="mk-card'+(mine?' mine':'')+'">'+
      '<div class="mk-card-hd" data-act="toggle" data-g="'+esc(g.key)+'">'+
        '<span class="mk-caret">'+(isOpen?'▾':'▸')+'</span>'+
        '<span class="mk-gl">'+esc(g.label)+'</span>'+
        '<span class="mk-gt">'+esc(g.time)+(g.depart?'<br><span class="mk-dim">'+esc(g.depart)+' 출근</span>':'')+(prevShift?'<br><span class="mk-dim">'+(addDays(d,-1).getMonth()+1)+'/'+addDays(d,-1).getDate()+' 근무</span>':'')+'</span>'+
        '<span class="mk-people">'+(people.length?people.map(function(p){return '<span class="mk-p'+(p===S.me?' me':'')+'">'+esc(p)+'</span>';}).join(''):'<span class="mk-dim">근무자 없음</span>')+'</span>'+
        '<span class="mk-prog'+(total&&done>=total?' full':'')+'">'+done+' / '+total+'</span>'+
      '</div>'+
      (isOpen && g.duty?'<div class="mk-duty">일일 업무: '+esc(g.duty)+'</div>':'')+
      (isOpen?'<div class="mk-tw"><table class="mk-tbl"><colgroup><col class="c-tm"><col class="c-pl"><col><col class="c-rt"><col class="c-st"><col class="c-ck"><col class="c-rp"><col class="c-nt"></colgroup>'+
        '<thead><tr><th>시간</th><th>장소</th><th>선박</th><th>항로</th><th>운항</th><th>점검</th><th>보고서</th><th>비고</th></tr></thead><tbody>'+rowsHtml+'</tbody></table></div>':'')+
    '</div>';
  });
  html+=extraCard(d, recs, voy);
  return html;
}
/* '추가' 근무: 그날 지정표 외 선박을 항로 → 시간·선박 선택 → 장소 입력으로 추가 */
function extraCard(d, recs, voy){
  var ds=ymd(d), rows=extraRows(ds), done=0, total=0;
  var rowsHtml=rows.map(function(r){
    var id='추가_'+r.extraKey, m=matchExtra(r, voy);
    S.rowIndex[id]={g:EXTRA_G, r:r, m:m};
    var rec=recs[id], checked=rec && !rec.deleted;
    if(!m.blocked) total++;
    if(checked) done++;
    return rowHtml(id,r,m,rec,checked,r.extraKey);
  }).join('');
  if(!S.open.hasOwnProperty('추가')) S.open['추가']=rows.length>0;
  var isOpen = S.open['추가'];
  return '<div class="mk-card mk-xcard">'+
    '<div class="mk-card-hd" data-act="toggle" data-g="추가">'+
      '<span class="mk-caret">'+(isOpen?'▾':'▸')+'</span>'+
      '<span class="mk-gl">추가</span><span class="mk-gt"></span>'+
      '<span class="mk-people"><span class="mk-dim">지정표 외 선박 · 누구나 추가 가능</span></span>'+
      '<span class="mk-prog'+(total&&done>=total?' full':'')+'">'+done+' / '+total+'</span>'+
    '</div>'+
    (isOpen ?
      (rows.length?'<div class="mk-tw"><table class="mk-tbl"><colgroup><col class="c-tm"><col class="c-pl"><col><col class="c-rt"><col class="c-st"><col class="c-ck"><col class="c-rp"><col class="c-nt"></colgroup>'+
        '<thead><tr><th>시간</th><th>장소</th><th>선박</th><th>항로</th><th>운항</th><th>점검</th><th>보고서</th><th>비고</th></tr></thead><tbody>'+rowsHtml+'</tbody></table></div>':'')+
      '<div class="mk-add">'+
        '<span class="mk-xwrap"><input id="mkXRoute" placeholder="항로 입력 (예: '+C.routeEx+')" autocomplete="off">'+
        '<div id="mkXSug" class="mk-sug"></div></span>'+
        '<select id="mkXVoy"><option value="">항로를 먼저 입력하세요</option></select>'+
        '<input id="mkXPlace" placeholder="장소 (직접 입력)" maxlength="30" autocomplete="off">'+
        '<button class="btn btn-surface mk-sm" data-act="x-add">＋ 추가</button>'+
        (voy && voy.error ? '<span class="mk-warn">운항정보가 없어 추가할 수 없습니다</span>' : '')+
      '</div>'
    : '')+
  '</div>';
}
function rowHtml(id,r,m,rec,checked,extraKey){
  var shipName = (m.kind==='exact'||m.kind==='near') ? m.ship : r.ship;
  var sub='';
  if(m.kind==='exact'||m.kind==='near'){
    if(baseName(m.ship)!==baseName(r.ship) && (m.changed || aliases(r.ship).length>2)) sub+='<div class="mk-sub">지정표: '+esc(r.ship)+'</div>';
    if(m.kind==='near') sub+='<div class="mk-sub mk-warn">실제 출항 '+esc(m.time)+'</div>';
  }
  var st;
  if(m.kind==='nodata') st='<span class="mk-dim">-</span>';
  else if(m.kind==='none') st='<span class="mk-badge gray" title="그 시간·항로에 등록된 출항 없음">계획없음</span>';
  var nonOp = m.blocked && /비운/.test(m.st||'');
  var why = m.blocked ? reasonText(m.rs) : '';
  if(m.kind==='nodata'||m.kind==='none'){ /* 위에서 정함 */ }
  else if(nonOp) st='<span class="mk-badge green">비운항</span>'+(why?'<div class="mk-sub">[사유:'+esc(why)+']</div>':'');
  else if(m.blocked) st='<span class="mk-badge red">통제</span>'+(why?'<div class="mk-sub">[사유:'+esc(why)+']</div>':'');
  else st='<span class="mk-badge green">'+esc(m.st||'정상')+'</span>';
  var chk, rep;
  if(m.blocked && !checked){
    chk='<span class="mk-dim">'+(nonOp?'비운항':'통제')+'</span>'; rep='';
  } else {
    chk='<label class="mk-chk"><input type="checkbox" data-act="check" data-id="'+esc(id)+'"'+(checked?' checked':'')+'>'+
        (checked?'<span class="mk-by'+(rec.by===S.me?' me':'')+'">'+esc(rec.by)+'</span>':'')+'</label>';
    rep=checked?'<button class="mk-rep'+(rec.report===0?' no':'')+'" data-act="report" data-id="'+esc(id)+'">'+(rec.report===0?'무':'유')+'</button>':'';
  }
  return '<tr class="'+(m.blocked?(nonOp?'nonop':'blocked'):'')+(checked?' done':'')+'">'+
    '<td class="mk-tm">'+esc(r.time)+'</td>'+
    '<td>'+esc(r.place)+(extraKey&&!checked?'<button class="mk-x" data-act="x-del" data-k="'+esc(extraKey)+'" title="추가 목록에서 빼기">✕</button>':'')+'</td>'+
    '<td><b>'+esc(shipName)+'</b>'+sub+'</td>'+
    '<td class="mk-dim">'+esc(m.route||'')+'</td>'+
    '<td>'+st+'</td><td>'+chk+'</td><td>'+rep+'</td>'+
    '<td><input class="mk-note" data-act="note" data-id="'+esc(id)+'" value="'+esc(rec&&rec.note||'')+'" placeholder="미점검 사유" maxlength="100"'+
      (rec&&rec.note&&rec.noteBy?' title="'+esc(rec.noteBy)+' 작성"':'')+'></td></tr>';
}
/* 체크·비고 기록의 공통 항목 (지정표 + 체크 순간의 실제 운항정보) */
function baseRec(ds, info){
  var m=info.m, r=info.r, hasM=(m.kind==='exact'||m.kind==='near');
  return {date:ds, group:info.g.label, planTime:r.time, planShip:r.ship, place:r.place,
          ship:hasM?m.ship:r.ship, time:hasM?m.time:r.time, route:hasM?m.route:'', next:!!r.next};
}
async function saveNote(id, el){
  var ds=ymd(S.date), info=S.rowIndex[id];
  if(!info) return;
  var text=el.value.trim();
  var recs=S.recs[ds]=S.recs[ds]||{};
  var cur=recs[id];
  if((cur&&cur.note||'')===text) return;
  if(!S.me){ el.value=cur&&cur.note||''; askName(); return; }
  var next = cur ? Object.assign({},cur) : Object.assign(baseRec(ds,info),{deleted:true});
  next.note=text; next.noteBy=S.me; next.noteAt=new Date().toISOString();
  recs[id]=next;
  var ok=await cloudUpsert(K+'insp_'+ds+'_'+id, next);
  if(!ok){ recs[id]=cur; el.value=cur&&cur.note||''; toast('비고 저장 실패 — 인터넷 연결을 확인해 주세요'); return; }
  el.title=S.me+' 작성';
  toast('비고 저장됨');
  maybeAutoPrint();
}

/* 보고서를 오전·오후 한 번씩만 받는 배 (선명: 평소 오전·오후 첫 항차).
   첫 항차가 통제·비운항이면 그다음에 운항하는 항차에서 받는다 */
var HALF_DAY_REPORT = C.center==='mokpo' ? {'우도랜드1':['07:00','13:30'], '슬로시티6':['07:20','13:40']} : {};
/* 체크할 때 넣을 보고서 기본값: 1=유, 0=무 */
/* 진도: 정해진 시각 항차에서만 보고서를 받는 배 (그 외 선박은 전 항차 유) */
var REPORT_TIMES = IS_JINDO ? {'새섬두레':['10:30'], '가사페리':['07:00','11:30','15:30']} : {};
function defaultReport(ds, info){
  var m=info.m, hasM=(m.kind==='exact'||m.kind==='near');
  var ship=baseName(hasM ? m.ship : info.r.ship), firsts=HALF_DAY_REPORT[ship];
  var fixed=REPORT_TIMES[ship];
  if(fixed){
    var t0=toMin(hasM ? m.time : info.r.time);
    return fixed.some(function(x){ return toMin(x)===t0; }) ? 1 : 0;
  }
  if(!firsts) return 1;
  var tm=toMin(hasM ? m.time : info.r.time), pm=tm>=720, voy=S.voy[ds];
  if(!hasM || !voy || voy.error) return tm<=toMin(firsts[pm?1:0]) ? 1 : 0;
  return (voy.items||[]).some(function(v){
    var t=toMin(v.tm);
    return baseName(v.nm)===ship && v.op===m.port && (t>=720)===pm && t<tm && !/통제|비운/.test(v.st);
  }) ? 0 : 1;
}

async function toggleCheck(id, el){
  var ds=ymd(S.date), info=S.rowIndex[id];
  if(!info) return;
  if(!S.me){ el.checked=false; askName(); return; }
  var recs=S.recs[ds]=S.recs[ds]||{};
  var cur=recs[id], next;
  if(cur && !cur.deleted){
    if(cur.by!==S.me && !confirm(cur.by+'님이 체크한 항목입니다. 해제할까요?')){ el.checked=true; return; }
    next=Object.assign({},cur,{deleted:true, at:new Date().toISOString(), changedBy:S.me});
  } else {
    next=Object.assign(baseRec(ds,info),{by:S.me, report:defaultReport(ds,info), at:new Date().toISOString()});
    if(cur && cur.note){ next.note=cur.note; next.noteBy=cur.noteBy; next.noteAt=cur.noteAt; }
  }
  recs[id]=next; render();
  var ok=await cloudUpsert(K+'insp_'+ds+'_'+id, next);
  if(!ok){ recs[id]=cur; render(); toast('저장 실패 — 인터넷 연결을 확인해 주세요'); return; }
  maybeAutoPrint();
}
async function toggleReport(id){
  var ds=ymd(S.date), recs=S.recs[ds]||{}, cur=recs[id];
  if(!cur || cur.deleted) return;
  var next=Object.assign({},cur,{report:cur.report===0?1:0, at:new Date().toISOString(), changedBy:S.me||cur.by});
  recs[id]=next; render();
  var ok=await cloudUpsert(K+'insp_'+ds+'_'+id, next);
  if(!ok){ recs[id]=cur; render(); toast('저장 실패 — 인터넷 연결을 확인해 주세요'); }
}

/* ── 일일 보고서 (출항 전 여객선 안전점검 보고서) ── */
/* 보고서에 '(전산화)'로 표시할 선박 (호 제외 선명) */
var ELEC_SHIPS=['퀸제누비아','퀸제누비아2','천사1','천사3','퍼스트엔젤','뉴드림','슬로시티5','섬사랑6','섬사랑10','섬사랑13','해진고속카페리','퀸메리','뉴퀸'];
/* 등록 화면과 같은 기준으로 그날의 행 목록을 만든다 (01:00 익일 출항 먼저, 나머지는 시간순) */
function dayRows(d){
  var ds=ymd(d), recs=S.recs[ds]||{}, voy=S.voy[ds], rd=rosterDay(d), rdPrev=rosterDay(addDays(d,-1));
  var isPrevShift=function(g){ return g.rows.length>0 && g.rows.every(function(r){ return r.next; }); };
  var out=[], seq=0;
  planGroups(d).forEach(function(g){
    var prev=isPrevShift(g);
    if(!groupVisible(g,d,prev?rdPrev:rd)) return;
    g.rows.filter(function(r){ return dayOk(r.days,d); }).forEach(function(r){
      var id=rowId(g,r);
      var rec=recs[id];
      out.push({id:id,g:g,r:r,m:matchRow(r,voy),rec:rec,checked:!!(rec&&!rec.deleted),prev:prev,seq:seq++});
    });
  });
  extraRows(ds).forEach(function(r){
    var id='추가_'+r.extraKey, rec=recs[id];
    out.push({id:id,g:EXTRA_G,r:r,m:matchExtra(r,voy),rec:rec,checked:!!(rec&&!rec.deleted),prev:false,seq:seq++});
  });
  out.sort(function(a,b){ return (b.prev-a.prev) || (toMin(a.r.time)-toMin(b.r.time)) || (a.seq-b.seq); });
  return out;
}
/* 완료 = 모든 행이 체크됐거나, 통제·비운항이거나, 비고(미점검 사유)가 적혀 있음 */
function dayProgress(rows){
  var done=rows.filter(function(x){ return x.checked || x.m.blocked || (x.rec && x.rec.note); }).length;
  return {done:done, total:rows.length, complete:rows.length>0 && done>=rows.length};
}
function reportShipLabel(x){
  var m=x.m, hasM=(m.kind==='exact'||m.kind==='near');
  var real=baseName(x.checked && x.rec.ship ? x.rec.ship : (hasM ? m.ship : x.r.ship));
  var plan=x.r.ship;
  var label;
  if(aliases(plan).length>2 && !/^섬사랑/.test(plan)) label=baseName(plan)+' - '+(hasM||x.checked ? real : '');   /* 초쾌속선 - 썬라이즈 */
  else label=real + (ELEC_SHIPS.indexOf(real)>=0 ? '(전산화)' : '');
  return label;
}
function reportHtml(d){
  var rows=dayRows(d), cnt={};
  var trs=rows.map(function(x,i){
    var o='', xx='';
    if(x.checked){
      var by=x.rec.by||'(미상)'; cnt[by]=(cnt[by]||0)+1;
      var s=esc(by)+'('+cnt[by]+')';
      if(x.rec.report===0) xx=s; else o=s;
    }
    var docs='<td>'+o+'</td><td>'+xx+'</td>';
    if(!x.checked && !x.m.blocked && x.rec && x.rec.note){   /* 점검 안 한 행: 미점검(비고) */
      docs='<td colspan="2" class="mi">미점검('+esc(x.rec.note)+')</td>';
    }
    if(x.m.blocked && !x.checked){
      var nonOp=/비운/.test(x.m.st||'');   /* 비운항 = 초록, 통제 = 빨강 */
      var why=reasonText(x.m.rs);
      docs='<td colspan="2" class="'+(nonOp?'nv':'ct')+'">'+(nonOp?'비운항':'통제')+(why?' <span class="rs">[사유:'+esc(why)+']</span>':'')+'</td>';
    }
    var ctl = x.m.blocked && !/비운/.test(x.m.st||''), nvr = x.m.blocked && !ctl;   /* 통제 = 연한 빨강, 비운항 = 연한 초록 */
    return '<tr'+(ctl?' class="ctl"':nvr?' class="nvr"':'')+'><td>'+(i+1)+'</td><td>'+esc(x.r.time)+'</td><td class="sh">'+esc(reportShipLabel(x))+'</td>'+docs+'</tr>';
  });
  for(var i=rows.length;i<Math.max(30,rows.length);i++) trs.push('<tr><td>'+(i+1)+'</td><td></td><td></td><td></td><td></td></tr>');
  return '<!doctype html><html><head><meta charset="utf-8"><title>출항 전 여객선 안전점검 보고서 '+ymd(d)+'</title><style>'+
    '@page{size:A4 portrait;margin:14mm 16mm}'+
    'body{font-family:"Malgun Gothic","맑은 고딕",sans-serif;color:#000;margin:0}'+
    'h1{text-align:center;font-size:24pt;letter-spacing:6px;margin:3mm 0 7mm;text-decoration:underline;text-underline-offset:6px}'+
    '.dt{text-align:right;font-size:17pt;font-weight:bold;margin:0 4mm 4mm 0}'+
    'table{width:100%;border-collapse:collapse;table-layout:fixed}'+
    'th,td{border:1px solid #000;text-align:center;font-size:11.5pt;height:6.4mm;padding:0 2px;white-space:nowrap;overflow:hidden}'+
    'th{font-weight:normal;font-size:13pt}td.sh{font-size:11pt}'+
    'tr.ctl td{background:#fde4e4}tr.nvr td{background:#e3f6e8}td.ct{color:#d00000;font-weight:bold}'+
    'td.ct,td.nv,td.mi{white-space:normal;line-height:1.15}td.mi{font-size:10pt}td .rs{font-size:9.5pt;font-weight:normal}td.nv{color:#008a2e;font-weight:bold}'+
    '*{-webkit-print-color-adjust:exact;print-color-adjust:exact}'+
    '.ft{text-align:center;font-size:17pt;font-weight:bold;margin-top:6mm}'+
    'body,table{page-break-inside:avoid}'+
    '</style></head><body>'+
    '<h1>출항 전 여객선 안전점검 보고서</h1>'+
    '<div class="dt">'+d.getFullYear()+'년 '+(d.getMonth()+1)+'월 '+d.getDate()+'일</div>'+
    '<table><colgroup><col style="width:9%"><col style="width:16%"><col style="width:33%"><col style="width:21%"><col style="width:21%"></colgroup>'+
    '<thead><tr><th rowspan="2">연번</th><th rowspan="2">시간</th><th rowspan="2">선박</th><th colspan="2">출항 전 점검 서류</th></tr>'+
    '<tr><th>O</th><th>X</th></tr></thead><tbody>'+trs.join('')+'</tbody></table>'+
    '<div class="ft">'+C.name+'운항관리센터</div></body></html>';
}
function printReport(d){
  var old=document.getElementById('mkPrintFrame'); if(old) old.remove();
  var f=document.createElement('iframe');
  f.id='mkPrintFrame'; f.style.cssText='position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(f);
  var doc=f.contentWindow.document; doc.open(); doc.write(reportHtml(d)); doc.close();
  setTimeout(function(){ try{ f.contentWindow.focus(); f.contentWindow.print(); }catch(e){ toast('인쇄 창을 열지 못했습니다'); } }, 300);
}
/* 이 컴퓨터에서 한 체크·비고로 그날이 모두 끝나면 한 번 자동 출력 */
function maybeAutoPrint(){
  var d=S.date, ds=ymd(d);
  if(ds < ymd(addDays(startOfDay(new Date()),-1))) return;   /* 지난 날짜를 고칠 때는 자동 출력 안 함 */
  if(!dayProgress(dayRows(d)).complete) return;
  var k=K+'printed_'+ds;
  try{ if(localStorage.getItem(k)) return; localStorage.setItem(k,new Date().toISOString()); }catch(e){}
  toast('오늘 점검이 모두 끝났습니다 — 보고서를 출력합니다');
  printReport(d);
}

/* ── 집계 ── */
function monthStats(){
  var d=S.date, mk=d.getFullYear()+pad(d.getMonth()+1), m=S.month[mk]||{};
  var nDays=new Date(d.getFullYear(), d.getMonth()+1, 0).getDate();
  var person={}, ship={};
  Object.keys(m).forEach(function(k){
    var p=m[k]; if(!p || p.deleted) return;
    var day=+String(p.date||k.slice(11,19)).slice(6,8);
    var who=p.by||'(미상)';
    person[who]=person[who]||{};
    var c=person[who][day]=person[who][day]||{y:0,n:0};
    if(p.report===0) c.n++; else c.y++;
    var sn=p.ship||p.planShip||'(미상)';
    ship[sn]=ship[sn]||{};
    ship[sn][day]=(ship[sn][day]||0)+1;
  });
  var r=S.roster[ymKey(d)];
  var people=sortByStaffOrder(Object.keys(person), (r&&r.names)||[]);
  return {nDays:nDays, person:person, people:people, ship:ship, ships:Object.keys(ship).sort(function(a,b){return a.localeCompare(b,'ko');})};
}
function personBody(){
  var s=monthStats();
  if(!s.people.length) return '<div class="mk-empty">이번 달 등록된 점검이 없습니다.</div>';
  var h='<div class="mk-info"><button class="btn btn-surface mk-sm" data-act="xls-person">⬇ 엑셀 다운로드</button></div><div class="mk-scroll"><table class="mk-agg"><thead><tr><th class="mk-sticky">이름</th>';
  for(var i=1;i<=s.nDays;i++) h+='<th>'+i+'</th>';
  h+='<th>유</th><th>무</th><th>합계</th></tr></thead><tbody>';
  var ty=0,tn=0;
  s.people.forEach(function(p){
    var y=0,n=0; h+='<tr><td class="mk-sticky"><b>'+esc(p)+'</b></td>';
    for(var i=1;i<=s.nDays;i++){
      var c=s.person[p][i];
      if(c){ y+=c.y; n+=c.n; h+='<td>'+(c.y||'')+(c.n?'<span class="mk-no">무'+c.n+'</span>':'')+'</td>'; } else h+='<td></td>';
    }
    ty+=y; tn+=n;
    h+='<td><b>'+y+'</b></td><td class="mk-no">'+(n||'')+'</td><td><b>'+(y+n)+'</b></td></tr>';
  });
  h+='</tbody><tfoot><tr><td class="mk-sticky">합계</td>';
  for(var j=1;j<=s.nDays;j++){
    var dy=0,dn=0; s.people.forEach(function(p){ var c=s.person[p][j]; if(c){dy+=c.y;dn+=c.n;} });
    h+='<td>'+((dy+dn)||'')+'</td>';
  }
  h+='<td>'+ty+'</td><td>'+tn+'</td><td>'+(ty+tn)+'</td></tr></tfoot></table></div>';
  return h;
}
function shipBody(){
  var s=monthStats();
  if(!s.ships.length) return '<div class="mk-empty">이번 달 등록된 점검이 없습니다.</div>';
  var h='<div class="mk-info"><button class="btn btn-surface mk-sm" data-act="xls-ship">⬇ 엑셀 다운로드</button></div><div class="mk-scroll"><table class="mk-agg"><thead><tr><th class="mk-sticky">선박</th>';
  for(var i=1;i<=s.nDays;i++) h+='<th>'+i+'</th>';
  h+='<th>계</th></tr></thead><tbody>';
  var grand=0;
  s.ships.forEach(function(sn){
    var t=0; h+='<tr><td class="mk-sticky"><b>'+esc(sn)+'</b></td>';
    for(var i=1;i<=s.nDays;i++){ var c=s.ship[sn][i]||0; t+=c; h+='<td>'+(c||'')+'</td>'; }
    grand+=t; h+='<td><b>'+t+'</b></td></tr>';
  });
  h+='</tbody><tfoot><tr><td class="mk-sticky">합계</td>';
  for(var j=1;j<=s.nDays;j++){ var dt=0; s.ships.forEach(function(sn){ dt+=s.ship[sn][j]||0; }); h+='<td>'+(dt||'')+'</td>'; }
  h+='<td>'+grand+'</td></tr></tfoot></table></div>';
  return h;
}
function exportPerson(){
  var s=monthStats(), d=S.date, mo=d.getMonth()+1;
  var r1=[mo+'월'], r2=['보고서'];
  s.people.forEach(function(p){ r1.push(p,''); r2.push('유','무'); });
  r1.push('합계','',''); r2.push('유','무','계');
  var aoa=[r1,r2];
  var tot=s.people.map(function(){return {y:0,n:0};});
  for(var i=1;i<=s.nDays;i++){
    var row=[i+'일'], dy=0, dn=0;
    s.people.forEach(function(p,pi){ var c=s.person[p][i]||{y:0,n:0}; row.push(c.y||'',c.n||''); dy+=c.y; dn+=c.n; tot[pi].y+=c.y; tot[pi].n+=c.n; });
    row.push(dy,dn,dy+dn); aoa.push(row);
  }
  var last=['계'], ty=0, tn=0;
  tot.forEach(function(t){ last.push(t.y,t.n); ty+=t.y; tn+=t.n; });
  last.push(ty,tn,ty+tn); aoa.push(last);
  writeXlsx(aoa, d.getFullYear()+'년 '+mo+'월(개인)', d.getFullYear()+'년_'+mo+'월_출항전점검_개인집계_'+C.name+'.xlsx');
}
function exportShip(){
  var s=monthStats(), d=S.date, mo=d.getMonth()+1;
  var head=[mo+'월']; for(var i=1;i<=s.nDays;i++) head.push(i+'일'); head.push('계');
  var aoa=[head], colTot=new Array(s.nDays+1).fill(0);
  s.ships.forEach(function(sn){
    var row=[sn], t=0;
    for(var i=1;i<=s.nDays;i++){ var c=s.ship[sn][i]||0; row.push(c||''); t+=c; colTot[i]+=c; }
    row.push(t); aoa.push(row);
  });
  var last=['합계'], g=0; for(var j=1;j<=s.nDays;j++){ last.push(colTot[j]); g+=colTot[j]; } last.push(g); aoa.push(last);
  writeXlsx(aoa, d.getFullYear()+'년 '+mo+'월(선박)', d.getFullYear()+'년_'+mo+'월_출항전점검_선박집계_'+C.name+'.xlsx');
}
function writeXlsx(aoa, sheetName, fileName){
  var wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), sheetName.slice(0,31));
  XLSX.writeFile(wb, fileName);
}

/* ── 설정 ── */
function setBody(){
  var d=S.date, r=S.roster[ymKey(d)];
  var h='<div class="mk-set">';
  h+='<div class="mk-set-sec"><div class="section-title">근무편성표 ('+d.getFullYear()+'년 '+(d.getMonth()+1)+'월)</div>';
  if(r){
    var up=new Date(r.shared?r.updatedAt:r.uploadedAt);
    h+='<div class="mk-info">'+(r.shared?'근무 공유 앱의 '+C.name+'센터 근무 '+r.sharedDays+'일':'올린 엑셀 · '+esc(r.fileName))+' · '+Object.keys(r.days).length+'일 · '+r.names.length+'명 · '+
       up.getFullYear()+'.'+(up.getMonth()+1)+'.'+up.getDate()+' '+pad(up.getHours())+':'+pad(up.getMinutes())+(r.shared?' 변경':' 업로드')+'</div>';
    h+='<div class="mk-dim" style="margin-bottom:8px">인식한 근무 칸: '+esc(r.codes.join(', '))+'</div>';
  } else h+='<div class="mk-info mk-warn">이 달 근무표가 없습니다.</div>';
  if(IS_JINDO) h+='<div class="mk-dim"><b>근무표 작성</b>에서 저장한 근무가 근무 공유 앱(진도센터)을 거쳐 그대로 나옵니다. 여기서 따로 올릴 것은 없습니다.</div></div>';
  else h+='<label class="btn btn-dl mk-sm" style="cursor:pointer">⬆ 근무편성표 엑셀 올리기<input type="file" accept=".xlsx,.xls,.xlsm" data-act="roster" style="display:none"></label>'+
     '<div class="mk-dim" style="margin-top:6px">"운항관리센터 근무 편성표(센터)" 엑셀을 그대로 올리면 됩니다. 연·월은 파일 안 날짜로 정해지며, 같은 달은 덮어씁니다.<br>화면에는 <b>근무 공유 앱의 목포센터 근무</b>가 먼저 나옵니다. 올린 엑셀은 공유 앱에 근무가 없는 날에만 쓰입니다.</div></div>';
  h+='<div class="mk-set-sec"><div class="section-title">현장업무 지정표</div>'+
     '<div class="mk-ai-help"><b>지정표가 바뀌었을 때 (AI로 고치기)</b>'+
     '<ol><li>아래 <b>AI용 프롬프트 복사</b>를 누릅니다. 지금 저장된 지정표가 프롬프트에 함께 들어갑니다.</li>'+
     '<li>ChatGPT·Claude 등 쓰는 AI에 <b>새 지정표 그림(사진·캡처)</b>을 첨부하고, 복사한 프롬프트를 붙여넣어 보냅니다.</li>'+
     '<li>AI가 준 코드 블록의 글을 복사해 아래 칸의 내용을 모두 지우고 붙여넣은 뒤 <b>저장</b>을 누릅니다.</li>'+
     '<li>AI가 "확인 필요"라고 적은 곳은 그림과 비교해 직접 고칩니다. 저장 후 등록 화면에서 근무별 배가 맞게 나오는지 확인합니다.</li></ol>'+
     '<button class="btn btn-surface mk-sm" data-act="plan-prompt">📋 AI용 프롬프트 복사</button></div>'+
     '<textarea id="mkPlanText" class="mk-plan" spellcheck="false">'+esc(S.planText)+'</textarea>'+
     '<div style="display:flex;gap:8px;margin-top:8px"><button class="btn btn-save mk-sm" data-act="plan-save">저장</button>'+
     (IS_JINDO?'':'<button class="btn btn-surface mk-sm" data-act="plan-reset">12월 1일자 기본값으로</button>')+'</div>'+
     '<div class="mk-dim" style="margin-top:6px">저장하면 모든 컴퓨터에 같은 지정표가 적용됩니다.</div></div>';
  h+='</div>';
  return h;
}
async function uploadRoster(file){
  try{
    var buf=await file.arrayBuffer();
    var wb=XLSX.read(buf,{type:'array'});
    var p=parseRosterWorkbook(wb, file.name);
    var k=p.year+'_'+pad(p.month);
    if(!confirm(p.year+'년 '+p.month+'월 근무표 ('+Object.keys(p.days).length+'일, '+p.names.length+'명)를 저장할까요?')) return;
    var ok=await cloudUpsert(K+'roster_'+k, p);
    if(!ok) throw new Error('서버 저장 실패');
    S.excel[k]=p;
    var now=await loadRoster(new Date(p.year,p.month-1,1));
    toast(p.year+'년 '+p.month+'월 근무표 저장 완료'+(now && now.shared ? ' — 화면에는 공유 앱의 목포센터 근무가 먼저 나옵니다' : ''));
    S.date=startOfDay(new Date(p.year,p.month-1, (S.date.getMonth()+1===p.month && S.date.getFullYear()===p.year)?S.date.getDate():1));
    render();
  }catch(e){ toast('근무표 읽기 실패: '+(e.message||e)); }
}
/* 새 지정표 그림을 AI에 넣어 지정표 글로 바꾸게 하는 프롬프트 (현재 저장된 지정표 포함) */
function planPrompt(){
  if(IS_JINDO) return [
'첨부한 그림은 새 "진도운항관리센터 현장업무 지정표"입니다.',
'아래 [현재 지정표 글]을 이 그림 내용에 맞게 고쳐서, 고친 전체 글만 코드 블록 하나로 주세요. 설명은 그 뒤에 "바뀐 점"으로 짧게 적어 주세요.',
'',
'[작성 규칙]',
'1. 형식은 반드시 그대로 지킵니다.',
'   - 묶음 시작: [시기 | 인원]  예: [12. 1.~2월 말 | 3인 (쉬미)]',
'   - 그 아래 근무 줄: 근무 | 시간 | 출근지 | 일일 업무',
'   - 근무 줄 아래 한 줄에 배 하나: - 출항시간 | 장소 | 선명',
'   - 칸 구분은 " | ", 시각은 07:00처럼 두 자리:두 자리',
'2. 근무 이름은 조출A, 조출B, 정상, 연장만 씁니다. 일일 업무가 없으면 칸을 비워 둡니다.',
'3. 시기와 인원(2인, 3인, 3인 (쉬미))마다 묶음을 하나씩 만듭니다. 그림에 없는 시기의 묶음은 [현재 지정표 글] 그대로 둡니다.',
'4. 배가 아닌 줄(통신업무 등)은 넣지 않습니다.',
'5. 선명과 장소는 [현재 지정표 글]에 있는 이름과 같게 씁니다. 새로 생긴 배만 그림에 적힌 대로 씁니다.',
'6. 맨 위 # 줄은 시행일만 그림에 맞게 바꾸고 나머지는 그대로 둡니다.',
'7. 그림에서 글자가 흐려 확실하지 않은 것은 추측하지 말고 "바뀐 점"에 "확인 필요"로 적습니다.',
'',
'[현재 지정표 글]',
S.planText
  ].join('\n');
  return [
'첨부한 그림은 새 "운항관리센터 현장업무 지정표"입니다.',
'아래 [현재 지정표 글]을 이 그림 내용에 맞게 고쳐서, 고친 전체 글만 코드 블록 하나로 주세요. 설명은 그 뒤에 "바뀐 점"으로 짧게 적어 주세요.',
'',
'[작성 규칙]',
'1. 형식은 반드시 그대로 지킵니다.',
'   - 근무 묶음 시작: [근무명 | 출근시간 | 근무표 칸 | 요일]',
'   - 그 아래 한 줄에 배 하나: 출항시각 | 장소 | 선명 | 조건',
'   - 칸 구분은 " | ", 시각은 07:00처럼 두 자리:두 자리',
'2. 근무표 칸 이름은 A, B, C, D, D1, E, 정상, 연장A, 연장B1, 연장B2 만 씁니다.',
'3. 조출 A는 통신실 근무라 배가 없으므로 조출 C와 묶어 [조출 A/C | 04:30 / 05:00 | A, C] 로 둡니다.',
'4. 조출 D처럼 평일과 토·일 출근시간이 다르면 둘로 나눕니다.',
'   - 평일: [조출 D | 05:30 | D | 월~금]',
'   - 토·일: [조출 D1 | 08:00 | D1 | 토·일]',
'   - 토·일 줄에는 평일 묶음의 배 중 토·일에도 운항하는 배를 넣습니다.',
'5. "통신업무 12:30~13:30", "통신실 ... 통신업무 등"처럼 배가 아닌 줄은 넣지 않습니다.',
'6. 배 옆에 (월~금), (토,일)이 있으면 조건 칸에 "월~금" 또는 "토·일"로 씁니다. 다음 날 새벽 출항이면 "익일"로 씁니다.',
'7. 1/2호잔교 초쾌속선은 선명을 "초쾌속선"으로 그대로 씁니다.',
'8. 선명과 장소는 [현재 지정표 글]에 있는 이름과 같게 씁니다. 새로 생긴 배만 그림에 적힌 대로 씁니다.',
'9. 맨 위 # 줄은 날짜만 그림의 시행일로 바꾸고 나머지는 그대로 둡니다.',
'10. 그림에서 글자가 흐려 확실하지 않은 것은 추측하지 말고 "바뀐 점"에 "확인 필요"로 적습니다.',
'',
'[현재 지정표 글]',
S.planText || DEFAULT_PLAN_TEXT
  ].join('\n');
}
async function copyPlanPrompt(){
  var text=planPrompt();
  try{ await navigator.clipboard.writeText(text); toast('AI용 프롬프트를 복사했습니다. AI에 새 지정표 그림과 함께 붙여넣으세요'); return; }catch(e){}
  /* 복사가 막힌 환경: 직접 복사할 수 있게 창을 띄운다 */
  var ta=document.createElement('textarea'); ta.value=text; document.body.appendChild(ta); ta.select();
  var ok=false; try{ ok=document.execCommand('copy'); }catch(e){}
  ta.remove();
  if(ok) toast('AI용 프롬프트를 복사했습니다. AI에 새 지정표 그림과 함께 붙여넣으세요');
  else window.prompt('아래 글을 모두 복사하세요 (Ctrl+C)', text);
}
async function savePlan(text){
  var groups=IS_JINDO ? parseJindoPlan(text) : parsePlan(text);
  if(!groups.length){ toast('지정표에서 근무형태를 찾지 못했습니다'); return; }
  var ok=await cloudUpsert(K+'plan',{text:text, updatedAt:new Date().toISOString(), by:S.me});
  if(!ok){ toast('저장 실패'); return; }
  S.planText=text; S.plan=groups;
  try{ localStorage.setItem(LS_PLAN,text); }catch(e){}
  toast('지정표 저장 완료 ('+groups.length+'개 '+(IS_JINDO?'묶음':'근무형태')+')');
  render();
}

/* ── 이름 등록 ── */
function askName(){
  var r=S.roster[ymKey(S.date)];
  var names=sortByStaffOrder((r&&r.names)||[], (r&&r.names)||[]);
  var ov=document.createElement('div');
  ov.className='mk-ov';
  ov.innerHTML='<div class="mk-dlg"><div class="section-title">이 컴퓨터 사용자</div>'+
    '<div class="mk-dim" style="margin-bottom:10px">체크한 점검은 이 이름으로 저장됩니다. 이 컴퓨터에만 기억됩니다.</div>'+
    (names.length?'<div class="mk-names">'+names.map(function(n){return '<button class="mk-p'+(n===S.me?' me':'')+'" data-n="'+esc(n)+'">'+esc(n)+'</button>';}).join('')+'</div>':'')+
    '<input class="mk-inp" placeholder="이름 직접 입력" value="'+esc(S.me)+'">'+
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn btn-surface mk-sm" data-x>취소</button><button class="btn btn-dl mk-sm" data-ok>저장</button></div></div>';
  document.body.appendChild(ov);
  var inp=ov.querySelector('.mk-inp');
  ov.addEventListener('click',function(e){
    var b=e.target.closest('[data-n]');
    if(b){ inp.value=b.getAttribute('data-n'); }
    if(e.target===ov || e.target.hasAttribute('data-x')) ov.remove();
    if(e.target.hasAttribute('data-ok')){
      var v=inp.value.trim(); if(!v) return;
      S.me=v; localStorage.setItem(LS_ME,v); ov.remove(); render();
    }
  });
  inp.focus();
}

/* ── 데이터 로드 + 표시 ── */
var _seq=0;
async function refresh(force){
  var seq=++_seq, d=S.date;
  S.loading=!S.plan.length; render();
  try{
    if(!S.plan.length || force) await loadPlan();
    await loadRoster(d);
    if(S.tab==='reg'){
      var ds=ymd(d);
      await Promise.all([loadRoster(addDays(d,-1)), loadVoyages(ds,force), loadDayRecs(ds), loadExtras(ds), loadMokpoRoutes(), loadVariant(ds)]);
    } else if(S.tab==='person'||S.tab==='ship'){
      await loadMonthRecs(d);
    }
  }catch(e){ toast('불러오기 오류: '+(e.message||e)); }
  if(seq!==_seq) return;
  S.loading=false; render();
}

function onClick(e){
  if(!e.target.closest('.mk-xwrap')) hideRouteSug();
  var t=e.target.closest('[data-act]'); if(!t || t.tagName==='INPUT') return;
  var a=t.getAttribute('data-act');
  if(a==='tab'){ S.tab=t.getAttribute('data-tab'); refresh(); }
  else if(a==='prev'||a==='next'){
    var dir=a==='prev'?-1:1;
    S.date = clampDate(S.tab==='reg' ? addDays(S.date,dir) : new Date(S.date.getFullYear(), S.date.getMonth()+dir, 1));
    refresh();
  }
  else if(a==='today'){ S.date=clampDate(startOfDay(new Date())); refresh(); }
  else if(a==='variant'){ setVariant(t.getAttribute('data-v')); }
  else if(a==='refresh'){ refresh(true); }
  else if(a==='toggle'){ var k=t.getAttribute('data-g'); var cur=S.open.hasOwnProperty(k)?S.open[k]:!!t.closest('.mine'); S.open[k]=!cur; render(); }
  else if(a==='report'){ toggleReport(t.getAttribute('data-id')); }
  else if(a==='print'){ printReport(S.date); }
  else if(a==='x-pick'){ var ri=document.getElementById('mkXRoute'); ri.value=t.getAttribute('data-r'); hideRouteSug(); fillVoySelect(); document.getElementById('mkXVoy').focus(); }
  else if(a==='x-add'){ addExtra(); }
  else if(a==='x-del'){ delExtra(t.getAttribute('data-k')); }
  else if(a==='name'){ askName(); }
  else if(a==='xls-person'){ exportPerson(); }
  else if(a==='xls-ship'){ exportShip(); }
  else if(a==='plan-prompt'){ copyPlanPrompt(); }
  else if(a==='plan-save'){ savePlan(document.getElementById('mkPlanText').value); }
  else if(a==='plan-reset'){ if(confirm('지정표를 12월 1일자 기본값으로 되돌릴까요? (저장을 눌러야 적용됩니다)')) document.getElementById('mkPlanText').value=DEFAULT_PLAN_TEXT; }
}
function onChange(e){
  var t=e.target, a=t.getAttribute && t.getAttribute('data-act');
  if(a==='check') toggleCheck(t.getAttribute('data-id'), t);
  else if(a==='note') saveNote(t.getAttribute('data-id'), t);
  else if(a==='x-route') fillVoySelect();
  else if(a==='roster' && t.files && t.files[0]){ uploadRoster(t.files[0]); t.value=''; }
}

var _bound=false, _timer=null;
return {
  show: function(){
    var el=root(); if(!el) return;
    /* 두 센터 화면이 같은 요소 id를 쓰므로 다른 쪽은 비운다 */
    ['page-mokpo','page-duty'].forEach(function(p){ var o=document.getElementById(p); if(o && o!==el) o.innerHTML=''; });
    if(!_bound){
      el.addEventListener('click',onClick); el.addEventListener('change',onChange);
      el.addEventListener('input',function(e){ if(e.target.id==='mkXRoute'){ showRouteSug(); fillVoySelect(); } });
      el.addEventListener('focusin',function(e){ if(e.target.id==='mkXRoute') showRouteSug(); });
      el.addEventListener('keydown',function(e){
        if(e.target.id!=='mkXRoute') return;
        if(e.key==='Escape') hideRouteSug();
        if(e.key==='Enter'){ var f=document.querySelector('#mkXSug .mk-sug-i'); if(f){ e.preventDefault(); f.click(); } }
      });
      _bound=true;
    }
    refresh();
    if(_timer) clearInterval(_timer);
    _timer=setInterval(function(){
      /* 비고를 입력하는 중에는 화면을 다시 그리지 않음 (입력 내용 보호) */
      var ae=document.activeElement;
      var typing=(ae && el.contains(ae) && (ae.tagName==='SELECT' || (ae.tagName==='INPUT' && ae.type==='text'))) ||
                 !!((document.getElementById('mkXRoute')||{}).value);   /* 추가 입력 중이면 보류 */
      if(CENTER===C.center && el.classList.contains('active') && S.tab==='reg' && !document.hidden && !typing) refresh();
    }, 3*60*1000);
  },
  _parsePlan: parsePlan, _matchRow: matchRow, _reportHtml: reportHtml, _parseRoster: parseRosterWorkbook, _parseJindo: parseJindoPlan, _groups: planGroups, _defaultReport: defaultReport, _state: S,
  _plan: async function(){ if(!S.plan.length) await loadPlan(); return S.plan; }
};
}

window.MOKPO = createDuty({center:'mokpo', name:'목포', page:'page-mokpo', site:'dispatch-mokpo-bonsu', routeEx:'홍도'});
/* 진도는 2027년 1월 1일부터. 근무는 공유 앱의 진도센터, 지정표는 서버의 jindo_plan */
window.JINDO_DUTY = createDuty({center:'jindo', name:'진도', page:'page-duty', site:'auto-dispatch-jindo', routeEx:'제주',
  start:new Date(2027,0,1), staff:['김보람','김주인','임현우','정진일'],
  routes:['우수영-상태동리','진도-서거차','진도-제주','진도-죽도','율목-진도','쉬미-가사']});

/* 센터에 맞게 메뉴를 바꾸고 화면을 다시 연다.
   진도: '출항 전 점검 횟수(1월)' 메뉴를 보이고, 2027년 2월 1일부터는 예전 점검 횟수 메뉴를 숨긴다 */
window.applyMokpoMode = function(){
  var isJ = CENTER==='jindo', oldOff = isJ && new Date()>=new Date(2027,1,1);
  var nav=document.getElementById('nav-inspection'), duty=document.getElementById('nav-duty');
  nav.style.display = oldOff ? 'none' : '';
  duty.style.display = isJ ? '' : 'none';
  document.getElementById('navDutyLabel').textContent = oldOff ? '출항 전 점검 횟수' : '출항 전 점검 횟수(1월)';
  if(oldOff && nav.classList.contains('active')) showPage('duty');
  else if(!isJ && duty.classList.contains('active')) showPage('inspection');
  else if(nav.classList.contains('active')) showPage('inspection');
  else updateTopActions();
};
/* 상단 버튼(전체 저장 등)은 지정표 기반 화면에서는 쓰지 않는다 */
window.updateTopActions = function(){
  var ta=document.querySelector('.topbar-actions'), duty=document.getElementById('nav-duty');
  if(ta) ta.style.display = (CENTER==='mokpo' || duty.classList.contains('active')) ? 'none' : '';
};

/* 스타일 */
var css=document.createElement('style');
css.textContent=[
'.mk .page-header{align-items:center}',
'.mk-me{font-size:12px;color:var(--text2);display:flex;align-items:center;gap:8px}',
'.mk-sm{height:28px;padding:0 10px;font-size:12px}',
'.mk-bar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:12px}',
'.mk-tabs{display:flex;gap:4px}',
'.mk-datenav{display:flex;align-items:center;gap:6px}',
'.mk-date{font-size:15px;font-weight:600;min-width:150px;text-align:center}',
'.mk-info{font-size:12px;color:var(--text2);margin:0 0 10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
'.mk-warn{color:var(--red)}',
'.mk-dim{color:var(--text3);font-size:12px}',
'.mk-empty{padding:40px;text-align:center;color:var(--text3)}',
'.mk-card{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-lg);margin-bottom:10px;overflow:hidden}',
'.mk-card.mine{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}',
'.mk-card-hd{display:flex;align-items:center;gap:12px;padding:12px 16px;cursor:pointer;user-select:none}',
'.mk-card-hd:hover{background:var(--bg)}',
'.mk-caret{width:12px;color:var(--text3)}',
'.mk-gl{font-size:15px;font-weight:700;min-width:84px}',
'.mk-gt{font-size:12px;color:var(--text2);min-width:96px;font-family:var(--mono)}',
'.mk-people{display:flex;gap:6px;flex-wrap:wrap;flex:1}',
'.mk-p{display:inline-block;padding:2px 9px;border-radius:100px;background:var(--bg);border:1px solid var(--border);font-size:12px;cursor:default}',
'button.mk-p{cursor:pointer;height:30px;padding:0 12px}',
'.mk-p.me{background:var(--accent);border-color:var(--accent);color:#fff}',
'.mk-prog{font-family:var(--mono);font-size:12px;color:var(--text2);background:var(--bg);border-radius:100px;padding:2px 10px}',
'.mk-prog.full{background:var(--green-light);color:var(--green)}',
'.mk-tbl{width:100%;border-collapse:collapse;border-top:1px solid var(--border)}',
'.mk-tbl th{font-size:11px;font-weight:500;color:var(--text3);text-align:left;padding:6px 12px;background:var(--bg)}',
'.mk-tbl td{padding:9px 12px;border-top:1px solid var(--border);vertical-align:middle;font-size:13px}',
'.mk-tbl tr.done td{background:#f7fbf8}',
'.mk-tbl tr.blocked td{background:#fde2e2;color:var(--text2)}',
'.mk-tbl tr.nonop td{background:#e3f6e8;color:var(--text2)}',
'.mk-tm{font-family:var(--mono);white-space:nowrap}',
'.mk-sub{font-size:11px;color:var(--text3);margin-top:2px}',
'.mk-sub.mk-warn{color:var(--amber)}',
'.mk-tbl td:nth-child(2),.mk-tbl td:nth-child(4){white-space:nowrap}',
'.mk-tbl{table-layout:fixed;min-width:860px}',
'.mk-tw{overflow-x:auto}',
'.mk-tbl col.c-tm{width:58px}.mk-tbl col.c-pl{width:92px}.mk-tbl col.c-rt{width:112px}',
'.mk-tbl col.c-st{width:66px}.mk-tbl col.c-ck{width:74px}.mk-tbl col.c-rp{width:52px}.mk-tbl col.c-nt{width:28%}',
'.mk-tbl th:nth-child(n+5),.mk-tbl td:nth-child(n+5){padding-left:6px;padding-right:6px}',
'.mk-tbl td:nth-child(2),.mk-tbl td:nth-child(4){overflow:hidden;text-overflow:ellipsis}',
'.mk-tbl td:nth-child(5) .mk-badge{font-size:10.5px;padding:2px 6px}',
'.mk-tbl td:nth-child(5) .mk-sub{white-space:normal}',
'.mk-chk{flex-direction:column;align-items:flex-start;gap:2px}',
'.mk-by{font-size:11px;white-space:nowrap}',
'.mk-add{display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:10px 12px;border-top:1px solid var(--border);background:var(--surface2,#f7f7f8)}',
'.mk-add input,.mk-add select{height:30px;border:1px solid var(--border);border-radius:var(--radius);padding:0 8px;font-family:var(--sans);font-size:12px;background:var(--surface)}',
'.mk-xwrap{position:relative;display:inline-block}.mk-card.mk-xcard{overflow:visible;margin-bottom:260px}',
'.mk-sug{display:none;position:absolute;left:0;top:32px;z-index:50;width:200px;max-height:240px;overflow-y:auto;background:var(--surface,#fff);border:1px solid var(--border);border-radius:var(--radius);box-shadow:0 6px 18px rgba(0,0,0,.12)}',
'.mk-sug-i{display:block;width:100%;text-align:left;border:0;background:none;padding:6px 10px;font-family:var(--sans);font-size:12px;cursor:pointer}',
'.mk-sug-i:hover,.mk-sug-i:first-child{background:var(--accent-light,#eef3ff)}',
'.mk-sug-none{padding:8px 10px;font-size:12px;color:var(--text3,#999)}',
'.mk-add #mkXRoute{width:170px}.mk-add #mkXVoy{min-width:260px;max-width:100%}.mk-add #mkXPlace{width:150px}',
'.mk-x{border:0;background:none;color:var(--text3,#999);cursor:pointer;font-size:12px;padding:0 4px;margin-left:4px}.mk-x:hover{color:var(--red,#d00)}',
'.mk-note{width:100%;height:30px;border:1px solid var(--border);border-radius:var(--radius);padding:0 8px;font-family:var(--sans);font-size:12px;background:var(--surface)}',
'.mk-note:focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 2px var(--accent-light)}',
'.mk-note:not(:placeholder-shown){border-color:var(--amber);background:var(--amber-light);color:var(--amber)}',
'.mk-badge{white-space:nowrap;display:inline-block;font-size:11px;font-weight:600;padding:2px 8px;border-radius:100px}',
'.mk-badge.green{background:var(--green-light);color:var(--green)}',
'.mk-badge.red{background:var(--red);color:#fff}',
'.mk-badge.gray{background:var(--bg);color:var(--text3);border:1px solid var(--border)}',
'.mk-chk{display:flex;align-items:center;gap:8px;cursor:pointer}',
'.mk-chk input{width:20px;height:20px;cursor:pointer;accent-color:var(--green)}',
'.mk-by{font-size:12px;color:var(--text2)}',
'.mk-by.me{color:var(--green);font-weight:600}',
'.mk-rep{height:26px;min-width:40px;border-radius:var(--radius);border:1px solid var(--border);background:var(--surface);font-size:12px;cursor:pointer;color:var(--green);font-weight:600}',
'.mk-rep.no{background:var(--red);border-color:var(--red);color:#fff}',
'.mk-scroll{overflow-x:auto;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-lg)}',
'.mk-agg{border-collapse:collapse;font-size:12px;min-width:100%}',
'.mk-agg th,.mk-agg td{border-bottom:1px solid var(--border);padding:6px 7px;text-align:center;white-space:nowrap}',
'.mk-agg th{background:var(--bg);font-weight:500;color:var(--text2)}',
'.mk-agg tfoot td{font-weight:600;background:var(--bg)}',
'.mk-sticky{position:sticky;left:0;background:var(--surface);text-align:left!important;z-index:1}',
'.mk-agg th.mk-sticky,.mk-agg tfoot .mk-sticky{background:var(--bg)}',
'.mk-no{color:var(--red);font-size:11px;margin-left:2px}',
'.mk-set-sec{background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-lg);padding:16px;margin-bottom:12px}',
'.mk-ai-help{margin:0 0 10px;padding:12px 14px;background:#f3f7fc;border:1px solid var(--border);border-radius:var(--radius);font-size:13px;line-height:1.7}',
'.mk-ai-help ol{margin:6px 0 10px;padding-left:20px}',
'.mk-duty{padding:0 16px 10px 40px;font-size:12px;color:var(--text2)}',
'.mk-plan{width:100%;min-height:420px;font-family:var(--mono);font-size:12px;line-height:1.6;padding:10px;border:1px solid var(--border);border-radius:var(--radius)}',
'.mk-ov{position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:500;display:flex;align-items:center;justify-content:center}',
'.mk-dlg{background:var(--surface);border-radius:var(--radius-lg);padding:20px;width:min(440px,92vw)}',
'.mk-names{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}',
'.mk-inp{width:100%;height:34px;border:1px solid var(--border);border-radius:var(--radius);padding:0 10px;font-family:var(--sans)}'
].join('\n');
document.head.appendChild(css);

applyMokpoMode();
})();
