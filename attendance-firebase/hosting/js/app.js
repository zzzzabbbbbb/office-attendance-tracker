'use strict';

var UI = {
  team:"HVO", mode:"week", weekISO:"", personKey:"", month:"", filter:"ALL",
  reqSeq:0, viewerEmail:"", quarterISO:"", canJustify:false, isAdmin:false, canOverrideManage:false,
  nextReq: function(){ return ++this.reqSeq; },
  isCurrent: function(t){ return t===this.reqSeq; }
};

var FILTER_LABELS = {ALL:"All",LATE:"Late",ABSENT:"Absent",ONTIME:"On time",EXCL:"Excluded",SPECIAL:"Special"};

function trackEvent(name, params) {
  try { if (fbAnalytics) firebase.analytics().logEvent(name, params || {}); } catch(e) {}
}

// ── Justification modal ──

function promptJustificationNote(){
  return new Promise(function(resolve){
    var overlay=document.createElement('div');
    overlay.className='modal-overlay show';

    var modal=document.createElement('div');
    modal.className='modal';

    var title=document.createElement('h2');
    title.textContent='Justification required';

    var label=document.createElement('label');
    label.className='modal-label';
    label.textContent='Explain why this event is justified:';

    var textarea=document.createElement('textarea');
    textarea.className='modal-textarea';
    textarea.placeholder='Add justification (max 500 characters)';
    textarea.maxLength=500;

    var actions=document.createElement('div');
    actions.className='modal-actions';

    var cancelBtn=document.createElement('button');
    cancelBtn.type='button';
    cancelBtn.className='modal-btn secondary';
    cancelBtn.textContent='Cancel';

    var okBtn=document.createElement('button');
    okBtn.type='button';
    okBtn.className='modal-btn primary';
    okBtn.textContent='Save justification';

    actions.appendChild(cancelBtn);
    actions.appendChild(okBtn);

    modal.appendChild(title);
    modal.appendChild(label);
    modal.appendChild(textarea);
    modal.appendChild(actions);

    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    function close(result){
      overlay.classList.remove('show');
      setTimeout(function(){ overlay.remove(); resolve(result); }, 160);
    }

    cancelBtn.onclick=function(){ close({ cancelled:true }); };
    overlay.onclick=function(ev){ if (ev.target===overlay) close({ cancelled:true }); };
    okBtn.onclick=function(){
      var note=String(textarea.value || '').trim();
      if (!note){
        textarea.focus();
        textarea.classList.add('modal-textarea-error');
        setTimeout(function(){ textarea.classList.remove('modal-textarea-error'); }, 460);
        return;
      }
      close({ cancelled:false, note:note.length>500? note.slice(0,500) : note });
    };

    textarea.focus();
  });
}

async function collectJustificationNote(){
  var result = await promptJustificationNote();
  if (!result || result.cancelled) return { cancelled:true };
  return { cancelled:false, note:result.note };
}

function setJustifierState(email, allowed, admin, overrideManager){
  var previous = UI.canJustify;
  var prevOverride = UI.canOverrideManage;
  var prevEmail = UI.viewerEmail;
  if (email){ UI.viewerEmail = String(email).trim().toLowerCase(); }
  if (typeof allowed === 'boolean'){ UI.canJustify = allowed; }
  if (typeof admin === 'boolean'){ UI.isAdmin = admin; }
  if (typeof overrideManager === 'boolean'){ UI.canOverrideManage = overrideManager; }
  if (previous !== UI.canJustify || prevOverride !== UI.canOverrideManage || prevEmail !== UI.viewerEmail){
    refreshFlagPermissionUI();
  }
}

function canCurrentUserJustify(){
  return UI.canJustify === true;
}

function canCurrentUserManageOverrides(){
  if (UI.canOverrideManage === true) return true;
  var allowed = new Set([
    'zabdiel.vazquez@example.com',
    'zabdiel@example.com',
    'zab@example.com',
  ]);

  function isAllowedEmail(raw){
    var email = String(raw || '').trim().toLowerCase();
    if (!email) return false;
    if (allowed.has(email)) return true;
    // Defensive fallback for aliases on the same account.
    if (email.indexOf('zabdiel') === 0 || email.indexOf('zab') === 0) {
      return true;
    }
    return false;
  }

  if (isAllowedEmail(UI.viewerEmail)) return true;
  try {
    var user = (typeof fbAuth !== 'undefined' && fbAuth && fbAuth.currentUser) ? fbAuth.currentUser : null;
    if (!user) return false;
    if (isAllowedEmail(user.email)) return true;
    if (Array.isArray(user.providerData)) {
      for (var i = 0; i < user.providerData.length; i++) {
        if (isAllowedEmail(user.providerData[i] && user.providerData[i].email)) return true;
      }
    }
    var dn = String(user.displayName || '').trim().toLowerCase();
    var dnNorm = dn.normalize ? dn.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : dn;
    if (dnNorm.indexOf('zabdiel') >= 0) return true;
  } catch (e) {}
  return false;
}

function refreshAdminSidebarVisibility(){
  var panel = document.getElementById('opsSidebar');
  if (!panel) return;
  var buttonIds = ['schedSetupBtn', 'overrideSetupBtn', 'wfhSetupBtn', 'activityLogBtn'];
  var hasVisible = false;
  for (var i = 0; i < buttonIds.length; i++){
    var btn = document.getElementById(buttonIds[i]);
    if (btn && btn.style.display !== 'none'){
      hasVisible = true;
      break;
    }
  }
  panel.style.display = hasVisible ? '' : 'none';
}

function refreshFlagPermissionUI(){
  var wfhBtn = document.getElementById('wfhSetupBtn');
  if (wfhBtn) wfhBtn.style.display = UI.canJustify ? '' : 'none';
  var schedBtn = document.getElementById('schedSetupBtn');
  if (schedBtn) schedBtn.style.display = UI.canJustify ? '' : 'none';
  var ovBtn = document.getElementById('overrideSetupBtn');
  if (ovBtn) ovBtn.style.display = canCurrentUserManageOverrides() ? '' : 'none';
  var alBtn = document.getElementById('activityLogBtn');
  if (alBtn) alBtn.style.display = UI.isAdmin ? '' : 'none';
  refreshAdminSidebarVisibility();

  var token = UI.nextReq();
  if (UI.mode === 'week'){
    var cached = cache.weekBy.get(UI.weekISO || weekSel.value || '');
    if (cached){ renderWeek(cached, token); return; }
  }
  if (UI.mode === 'person'){
    var teamKey = String(UI.team||'').toUpperCase();
    var personKey = String(UI.personKey||'').toLowerCase();
    var cachedPerson = cache.personBy.get(teamKey+'||'+personKey);
    if (cachedPerson){ applyPerson(cachedPerson, token); return; }
  }
  render();
}

function ensureJustifierAccess(){
  return canCurrentUserJustify();
}

// ── DOM refs ──

var tbody=document.getElementById("tbody"), theadRow=document.getElementById("theadRow"), summary=document.getElementById("summary"), chips=document.getElementById("chips");
var weekSel=document.getElementById("weekSel"), weekCtrl=document.getElementById("weekCtrl"), personPicker=document.getElementById("personPicker"), personSel=document.getElementById("personSel");
var monthPicker=document.getElementById("monthPicker"), monthSel=document.getElementById("monthSel"), filterSel=document.getElementById("filterSel");
var quarterPicker=document.getElementById("quarterPicker"), quarterSel=document.getElementById("quarterSel");
var metricsCol=document.getElementById("metricsCol"), who=document.getElementById("who"), mAtt=document.getElementById("mAtt"), mComp=document.getElementById("mComp"), mTot=document.getElementById("mTot"), mBreak=document.getElementById("mBreak"), rangeAll=document.getElementById("rangeAll"), mMonths=document.getElementById("mMonths"), mState=document.getElementById("mState");
var downloadReportBtn=document.getElementById("downloadReportBtn"), reportActions=document.getElementById("reportActions"), reportLinks=document.getElementById("reportLinks"), reportDownloadLink=document.getElementById("reportDownloadLink"), reportViewLink=document.getElementById("reportViewLink"), reportFrame=document.getElementById("reportFrame");
var sheetLink=document.getElementById("sheetLink");
var emptyMsg=document.getElementById("emptyMsg");
var cache={ meta:null, weeks:null, weekBy:new Map(), rosterBy:new Map(), personBy:new Map(), quarterBy:new Map(), qList:[] };
var busyEl=document.getElementById("busy"), busyMsg=document.getElementById("busyMsg"), busyDetail=document.getElementById("busyDetail"), toastEl=document.getElementById("toast");
var toastTimer=null;

// ── Busy / toast UI ──

var BusyState={ active:false, id:0, total:0, current:0, label:"", detail:"", started:0 };

function busy(msg){ BusyState.active=false; busyDetail.textContent=""; busyMsg.textContent=msg||"Processing…"; busyEl.classList.add("show"); }
function free(){ BusyState.active=false; busyDetail.textContent=""; busyEl.classList.remove("show"); }

function busyProgressStart(label,total){
  BusyState.id += 1;
  BusyState.active = true;
  BusyState.total = Math.max(1, Number(total)||1);
  BusyState.current = 0;
  BusyState.label = label || "Working…";
  BusyState.detail = "";
  BusyState.started = Date.now();
  busyEl.classList.add("show");
  updateBusyProgress();
  return BusyState.id;
}
function busyProgressDetail(id, text){
  if (!BusyState.active || (id && id!==BusyState.id)) return;
  BusyState.detail = text || "";
  updateBusyProgress();
}
function busyProgressUpdate(id, current, total, detail){
  if (!BusyState.active || (id && id!==BusyState.id)) return;
  if (typeof total === "number" && total>0) BusyState.total = Math.max(1, Math.floor(total));
  if (typeof current === "number") BusyState.current = Math.min(Math.max(Math.floor(current),0), BusyState.total);
  if (detail!=null) BusyState.detail = detail;
  updateBusyProgress();
  if (BusyState.current >= BusyState.total){
    busyProgressStop(id);
  }
}
function busyProgressStep(id, detail){
  if (!BusyState.active || (id && id!==BusyState.id)) return;
  BusyState.current = Math.min(BusyState.current + 1, BusyState.total);
  if (detail!=null) BusyState.detail = detail;
  updateBusyProgress();
  if (BusyState.current >= BusyState.total){
    busyProgressStop(id);
  }
}
function busyProgressStop(id, finalMsg){
  if (!BusyState.active || (id && id!==BusyState.id)) return;
  BusyState.active=false;
  if (finalMsg) busyMsg.textContent=finalMsg;
  busyDetail.textContent="";
  busyEl.classList.remove("show");
}
function busyProgressFail(id, message){
  if (!BusyState.active || (id && id!==BusyState.id)) return;
  BusyState.active=false;
  busyMsg.textContent = (BusyState.label || "Task") + " (failed)";
  busyDetail.textContent = message || "An unexpected error occurred.";
  setTimeout(function(){ busyDetail.textContent=""; busyEl.classList.remove("show"); }, 2200);
}
function updateBusyProgress(){
  if (!BusyState.active) return;
  busyMsg.textContent = BusyState.label + " (" + BusyState.current + " / " + BusyState.total + ")";
  var detail = BusyState.detail || "";
  if (BusyState.current>0 && BusyState.current<BusyState.total){
    var elapsed = (Date.now()-BusyState.started)/1000;
    var avg = elapsed/BusyState.current;
    var remaining = avg * (BusyState.total - BusyState.current);
    if (remaining>0.8){
      detail += (detail?" · ":"") + "~" + formatDuration(remaining) + " remaining";
    }
  }
  busyDetail.textContent = detail;
}
function formatDuration(seconds){
  if (!isFinite(seconds) || seconds<=0) return "1s";
  if (seconds<60) return Math.max(1, Math.round(seconds)) + "s";
  var mins=Math.floor(seconds/60);
  var secs=Math.round(seconds%60);
  if (mins>=5) return mins + "m";
  return mins + "m " + String(secs).padStart(2,"0") + "s";
}

function toast(msg, ms){ clearTimeout(toastTimer); toastEl.textContent=msg; toastEl.classList.add("show"); toastTimer=setTimeout(function(){toastEl.classList.remove("show");}, ms||1600); }
function setHeader(cols){ theadRow.innerHTML=""; cols.forEach(function(c){ var th=document.createElement("th"); th.textContent=c; theadRow.appendChild(th); }); }
function esc(s){ var d=document.createElement("div"); d.textContent=String(s==null?"":s); return d.innerHTML; }
function dayLabelES(iso){ try{ var d=new Date(iso+"T00:00:00"); var wd=d.toLocaleDateString("en-US",{weekday:"long"}); var day=d.toLocaleDateString("en-US",{day:"numeric"}); var mon=d.toLocaleDateString("en-US",{month:"long"}); return wd+", "+mon+" "+day; }catch(e){ return iso; } }
function monthLabelFullES(ym){ var p=(ym||"").split("-"); if(p.length!==2) return ym||""; var y=+p[0], m=+p[1]-1; var d=new Date(y,m,1); var name=d.toLocaleDateString("en-US",{month:"long"}); return (name.charAt(0).toUpperCase()+name.slice(1))+" "+y; }
function fmtPct(v){ return v==null? "—" : (v.toFixed? v.toFixed(1): v)+"%"; }
function resetReportUI(){ reportLinks.style.display="none"; reportDownloadLink.href="#"; reportViewLink.href="#"; reportFrame.style.display="none"; reportFrame.src=""; if (downloadReportBtn){ downloadReportBtn.disabled=false; downloadReportBtn.textContent="Generate monthly PDF"; downloadReportBtn.classList.remove("stateSaving"); detachSpinner(downloadReportBtn); } if (downloadQuarterBtn){ downloadQuarterBtn.disabled=false; downloadQuarterBtn.textContent="Generate quarterly PDF"; downloadQuarterBtn.classList.remove("stateSaving"); detachSpinner(downloadQuarterBtn); } }
function attachSpinner(btn){ if (!btn._spin){ var span=document.createElement("span"); span.className="spin-sm"; btn.parentNode && btn.parentNode.insertBefore(span, btn.nextSibling); btn._spin=span; } }
function detachSpinner(btn){ if (btn._spin){ btn._spin.remove(); btn._spin=null; } }

// ── Report UI (PDF) ──

function updateReportUI(res){
  if (!downloadReportBtn) return;
  downloadReportBtn.onclick=null;
  if (!res || !res.person){ reportActions.style.display="none"; resetReportUI(); return; }
  reportActions.style.display="block";
  resetReportUI();
  var latest = (res && res.lastReport) ? res.lastReport : null;
  if (!latest && res.lastReportUrl){ latest = { downloadUrl: res.lastReportUrl, viewUrl: res.lastReportUrl }; }
  if (latest && latest.downloadUrl){
    reportLinks.style.display="flex";
    reportDownloadLink.href=latest.downloadUrl;
    reportViewLink.href=latest.viewUrl || latest.previewUrl || latest.downloadUrl;
    reportFrame.style.display="block";
    reportFrame.src=latest.previewUrl || latest.viewUrl || latest.downloadUrl;
  }
  downloadReportBtn.onclick = function(){
    if (!UI.personKey){ toast("Select a person"); return; }
    downloadReportBtn.disabled=true;
    downloadReportBtn.textContent="Generating…";
    downloadReportBtn.classList.add("stateSaving");
    attachSpinner(downloadReportBtn);
    toast("Generating PDF…");
    trackEvent('generate_report', { type: 'monthly_pdf', team: UI.team });
    API.generatePersonReport(UI.team, UI.personKey, UI.month||"").then(function(info){
      downloadReportBtn.disabled=false;
      downloadReportBtn.textContent="Generate monthly PDF";
      downloadReportBtn.classList.remove("stateSaving");
      detachSpinner(downloadReportBtn);
      if (!info || !info.downloadUrl){ toast("Could not generate the report"); resetReportUI(); return; }
      reportLinks.style.display="flex";
      reportDownloadLink.href=info.downloadUrl;
      reportViewLink.href=info.viewUrl || info.previewUrl || info.downloadUrl;
      reportFrame.style.display="block";
      reportFrame.src=info.previewUrl || info.viewUrl || info.downloadUrl;
      toast("Report ready");
      cache.personBy.set(String(UI.team).toUpperCase()+"||"+String(UI.personKey).toLowerCase(), Object.assign({}, res, { lastReport: info }));
    }).catch(function(err){
      downloadReportBtn.disabled=false;
      downloadReportBtn.textContent="Generate monthly PDF";
      downloadReportBtn.classList.remove("stateSaving");
      detachSpinner(downloadReportBtn);
      toast("Error: "+(err&&err.message?err.message:err));
    });
  };
}

var quarterActions=null, downloadQuarterBtn=null, quarterLinks=null, quarterDownloadLink=null, quarterViewLink=null, quarterFrame=null;
function ensureQuarterReportUI(res){
  if (!quarterActions){
    quarterActions=document.getElementById("quarterActions");
    downloadQuarterBtn=document.getElementById("downloadQuarterBtn");
    quarterLinks=document.getElementById("quarterReportLinks");
    quarterDownloadLink=document.getElementById("quarterDownloadLink");
    quarterViewLink=document.getElementById("quarterViewLink");
    quarterFrame=document.getElementById("quarterReportFrame");
  }
  if (!downloadQuarterBtn) return;
  quarterActions.style.display="block";
  downloadQuarterBtn.onclick=function(){
    if (!UI.quarterISO){ toast("Select a quarter"); return; }
    downloadQuarterBtn.disabled=true;
    downloadQuarterBtn.textContent="Generating…";
    downloadQuarterBtn.classList.add("stateSaving");
    attachSpinner(downloadQuarterBtn);
    toast("Generating quarterly report…");
    trackEvent('generate_report', { type: 'quarterly_pdf', team: UI.team });
    API.generateQuarterReport(UI.team, UI.quarterISO).then(function(info){
      downloadQuarterBtn.disabled=false;
      downloadQuarterBtn.textContent="Generate quarterly PDF";
      downloadQuarterBtn.classList.remove("stateSaving");
      detachSpinner(downloadQuarterBtn);
      if (!info || !info.downloadUrl){ toast("Could not generate the quarterly report"); return; }
      quarterLinks.style.display="flex";
      quarterDownloadLink.href=info.downloadUrl;
      quarterViewLink.href=info.viewUrl || info.previewUrl || info.downloadUrl;
      quarterFrame.style.display="block";
      quarterFrame.src=info.previewUrl || info.viewUrl || info.downloadUrl;
      toast("Quarterly report ready");
    }).catch(function(err){
      downloadQuarterBtn.disabled=false;
      downloadQuarterBtn.textContent="Generate quarterly PDF";
      downloadQuarterBtn.classList.remove("stateSaving");
      detachSpinner(downloadQuarterBtn);
      toast("Error: "+(err&&err.message?err.message:err));
    });
  };
  if (res && res.lastQuarterReport){
    quarterLinks.style.display="flex";
    quarterDownloadLink.href=res.lastQuarterReport.downloadUrl;
    quarterViewLink.href=res.lastQuarterReport.viewUrl || res.lastQuarterReport.previewUrl || res.lastQuarterReport.downloadUrl;
    quarterFrame.style.display="block";
    quarterFrame.src=res.lastQuarterReport.previewUrl || res.lastQuarterReport.viewUrl || res.lastQuarterReport.downloadUrl;
  }
}

// ── Picker transitions ──

function showPicker(el){ if (el._onHideEnd) { el.removeEventListener("transitionend", el._onHideEnd); el._onHideEnd = null; } el._hideToken = null; el.classList.remove("hide"); el.classList.add("isHidden"); el.setAttribute("aria-hidden","false"); requestAnimationFrame(function(){ if (!el._hideToken) el.classList.remove("isHidden"); }); }
function hidePicker(el){ var token=Math.random().toString(36).slice(2); el._hideToken=token; if (el._onHideEnd) { el.removeEventListener("transitionend", el._onHideEnd); el._onHideEnd=null; } el.classList.add("isHidden"); el.setAttribute("aria-hidden","true"); el._onHideEnd=function onHideEnd(e){ if (e.propertyName!=="opacity") return; if (el._hideToken===token && el.classList.contains("isHidden")){ el.classList.add("hide"); } el.removeEventListener("transitionend", onHideEnd); el._onHideEnd=null; }; el.addEventListener("transitionend", el._onHideEnd); setTimeout(function(){ if (el._hideToken===token && el.classList.contains("isHidden")){ el.classList.add("hide"); if (el._onHideEnd){ el.removeEventListener("transitionend", el._onHideEnd); el._onHideEnd=null; } } }, 250); }
function ensureVisible(el){ if (el.classList.contains("hide") || el.getAttribute("aria-hidden")==="true") showPicker(el); }
function renderChips(list){ chips.innerHTML=""; if (!list||!list.length){ chips.style.display="none"; return;} chips.style.display=""; list.sort(function(a,b){return a.date<b.date?-1:a.date>b.date?1:0;}); chips.innerHTML=list.map(function(s){return '<div class="chip"><span class="date">'+esc(s.date)+'</span><span>'+esc(s.status)+'</span></div>';}).join(""); }

// ── Filters ──

function passFilterWeek(r){ if(UI.filter==="ALL") return true; if(UI.filter==="LATE") return r.status==="Late"; if(UI.filter==="ABSENT") return r.status==="Absent"; if(UI.filter==="EXCL") return (r.flag==="bad"||r.flag==="justified"); if(UI.filter==="ONTIME") return false; if(UI.filter==="SPECIAL") return false; return true; }
function passFilterPerson(r){ switch(UI.filter){ case "ALL": return true; case "LATE": return r.status==="Late"||r.status==="LateJustified"; case "ABSENT": return r.status==="Absent"; case "ONTIME": return r.status==="OnTime"; case "EXCL": return r.status==="ExcludedBad"||r.status==="ExcludedJustified"||r.flag==="bad"||r.flag==="justified"; case "SPECIAL": return r.status==="Special"; default: return true; } }

// ── RPC wrappers ──

function getWeek(startISO, cb, errCb){
  if (cache.weekBy.has(startISO)){ cb(cache.weekBy.get(startISO)); return; }
  API.getWeekData(startISO).then(function(res){ cache.weekBy.set(startISO,res); cb(res); })
    .catch(function(err){ if (errCb) errCb(err); });
}
function refreshWeek(startISO, cb){
  API.getWeekData(startISO).then(function(res){ cache.weekBy.set(startISO,res); if (cb) cb(res); });
}
function getRoster(team, cb){
  var k=String(team||"").toUpperCase();
  if (cache.rosterBy.has(k)){ cb(cache.rosterBy.get(k)); return;}
  API.getTeamRoster(team).then(function(list){ cache.rosterBy.set(k,list||[]); cb(list||[]); });
}
function getPersonAll(team, key, cb){
  var K=String(team||"").toUpperCase()+"||"+String(key||"").toLowerCase();
  if (cache.personBy.has(K)){ cb(cache.personBy.get(K)); return;}
  API.getPersonAll(team,key).then(function(res){ cache.personBy.set(K,res); cb(res); });
}
function refreshPerson(team, key, cb){
  var K=String(team||"").toUpperCase()+"||"+String(key||"").toLowerCase();
  API.getPersonAll(team,key).then(function(res){ cache.personBy.set(K,res); if (cb) cb(res); });
}
function getQuarterList(cb){
  if (cache.qList && cache.qList.length){ cb(cache.qList); return;}
  API.getQuarterList().then(function(list){ cache.qList=list||[]; cb(cache.qList); });
}
function getQuarterTeam(team, qStartISO, cb){
  var K=String(team||"").toUpperCase()+"||"+String(qStartISO||"");
  if (cache.quarterBy.has(K)){ cb(cache.quarterBy.get(K)); return;}
  API.getQuarterSummary(team, qStartISO).then(function(res){ cache.quarterBy.set(K,res); cb(res); });
}
function refreshQuarterTeam(team, qStartISO, cb){
  var K=String(team||"").toUpperCase()+"||"+String(qStartISO||"");
  API.getQuarterSummary(team, qStartISO).then(function(res){ cache.quarterBy.set(K,res); if (cb) cb(res); });
}
function getPersonBootstrap(team, key, cb, errCb){
  API.getPersonBootstrap(team, key||"").then(function(res){ cb(res); })
    .catch(function(err){ if (errCb) errCb(err); });
}
function getQuarterBootstrap(team, qStartISO, cb, errCb){
  API.getQuarterBootstrap(team, qStartISO||"").then(function(res){ cb(res); })
    .catch(function(err){ if (errCb) errCb(err); });
}

// ── Week view ──

function updateWeekSummaryUI(rows, res){
  var eRows=rows.filter(function(x){return x.flag!=="bad" && x.flag!=="justified";});
  var late=eRows.filter(function(x){return x.status==="Late";}).length;
  var abs=eRows.filter(function(x){return x.status==="Absent";}).length;
  var chipsList=(res && res.infobars ? res.infobars : []);
  var extra=(UI.filter!=="ALL"? " · Filter: "+(FILTER_LABELS[UI.filter]||UI.filter): "");
  var headline = UI.team + ": " + late + " late arrival(s) · " + abs + " absence(s) · Week " + (res.startISO||"—") + " – " + (res.endISO||"—") + extra;
  if (!late && !abs){ headline += " · All on time!"; }
  summary.textContent = headline;
  var info = document.getElementById("weekInfo");
  if (!info){ info=document.createElement("div"); info.id="weekInfo"; info.className="infoEmpty"; summary.parentNode && summary.parentNode.appendChild(info); }
  if (chipsList && chipsList.length){
    info.innerHTML = '<div class="infoChips">'+chipsList.map(function(c){ return '<span class="infoChip">'+esc(c)+'</span>'; }).join('')+'</div>';
    info.style.display="block";
  } else { info.style.display="none"; info.innerHTML=""; }
}

function normalizeFlagValue(flag){ var raw = String(flag == null ? "none" : flag).toLowerCase(); if (raw === "justificado") return "justified"; if (["bad data","maladata","mala data","mala","bad"].includes(raw)) return "bad"; if (raw === "justified" || raw === "bad" || raw === "none") return raw; return flag || "none"; }

function getStatusBadgeInfo(status, flag, note){
  var normStatus = status || "";
  var normFlag = normalizeFlagValue(flag);
  if (normStatus === "Late" || normStatus === "LateJustified"){
    if (normFlag === "bad" || normStatus === "ExcludedBad") return { cls:"exc", text:"Excluded (Bad Data)" };
    if (normFlag === "justified" || normStatus === "LateJustified") return { cls:"late", text:"Late (justified)" };
    return { cls:"late", text:"Late" };
  }
  if (normStatus === "Absent" || normStatus === "ExcludedJustified" || normStatus === "ExcludedBad"){
    if (normFlag === "bad" || normStatus === "ExcludedBad") return { cls:"exc", text:"Excluded (Bad Data)" };
    if (normFlag === "justified" || normStatus === "ExcludedJustified") return { cls:"exc", text:"Excluded (justified)" };
    return { cls:"abs", text:"Absent" };
  }
  if (normStatus === "Special") return { cls:"exc", text: note ? "Special: "+note : "Special" };
  if (normStatus === "OnTime") return { cls:"ok", text:"On time" };
  return { cls:"abs", text:normStatus || "—" };
}

function buildFlagSelectHTML(flag, disabled, data){
  var norm=normalizeFlagValue(flag);
  var dis=disabled? " disabled":"";
  var current=' data-current="'+esc(norm)+'"';
  var versionAttr = data.version ? ' data-version="'+esc(data.version)+'"' : '';
  var cannot = !canCurrentUserJustify();
  var badDisabled = (cannot && norm!=='bad') ? ' disabled' : '';
  var justifyDisabled = (cannot && norm!=='justified') ? ' disabled' : '';
  var tooltip = cannot ? ' title="You are not allowed to change this flag. Contact your manager."' : '';
  return '<select class="flagSel"'+dis+current+versionAttr+tooltip+' data-date="'+esc(data.date)+'" data-name="'+esc(data.name||"")+'" data-email="'+esc(data.email||"")+'"><option value="none"'+(norm==="none"?" selected":"")+'>No flag</option><option value="justified"'+(norm==="justified"?" selected":"")+justifyDisabled+'>Justified</option><option value="bad"'+(norm==="bad"?" selected":"")+badDisabled+'>Bad Data</option></select>';
}

function formatFlagTimestamp(iso){ if (!iso) return ""; try{ var d=new Date(iso); if (!isFinite(d.getTime())) return ""; return d.toLocaleString([], { dateStyle:'medium', timeStyle:'short' }); }catch(e){ return ""; } }

function buildFlagMetaHTML(detail, flag){
  if (!detail) return "";
  var actor = detail.actorEmail ? String(detail.actorEmail).trim() : "";
  var note = detail.note ? String(detail.note).trim() : "";
  var when = detail.updatedAtISO ? formatFlagTimestamp(detail.updatedAtISO) : "";
  var rows=[];
  if (actor){
    var verb = (flag === 'justified') ? 'Justified by ' : 'Flag set by ';
    var line = verb + actor + (when? ' at '+when : '');
    rows.push('<div class="flagMeta-row">'+esc(line)+'</div>');
  } else if (when){
    var line2 = (flag === 'justified' ? 'Justified at ' : 'Updated at ') + when;
    rows.push('<div class="flagMeta-row">'+esc(line2)+'</div>');
  }
  if (note){ rows.push('<div class="flagMeta-note">Note: '+esc(note)+'</div>'); }
  return rows.length ? '<div class="flagMeta">'+rows.join('')+'</div>' : "";
}

function buildFlagCellHTML(row, disabled){
  var detail=row && row.flagDetail;
  var data={ date: row && row.date || '', name: row && row.name || '', email: row && row.email || '', version: detail && detail.updatedAtISO || '' };
  var html=buildFlagSelectHTML(row && row.flag, disabled, data);
  if (!canCurrentUserJustify() && !disabled){
    html += '<div class="flagNotice">Justify not allowed · contact your manager</div>';
  }
  var meta=buildFlagMetaHTML(detail, row && row.flag);
  if (meta) html += meta;
  return html;
}

function renderWeek(res, token){
  if (!UI.isCurrent(token)) return;
  if (sheetLink) sheetLink.href=(res&&res.sheetUrl)||"#";
  var all=(res&&res.teams&&res.teams[UI.team])?res.teams[UI.team]:[];
  var rows=all.filter(passFilterWeek).slice().sort(function(a,b){ if(a.date<b.date) return 1; if(a.date>b.date) return -1; return a.name.localeCompare(b.name); });
  var html="";
  var last=null;
  rows.forEach(function(r){
    if (!UI.isCurrent(token)) return;
    if (r.date!==last){
      last=r.date;
      html+='<tr class="dayhdr"><th colspan="6">'+esc(dayLabelES(r.date))+'</th></tr>';
    }
    var badge=getStatusBadgeInfo(r.status, r.flag, r.note);
    html+='<tr>'+
      '<td>'+esc(r.date||"—")+'</td>'+
      '<td>'+esc(r.name||"—")+'</td>'+
      '<td>'+esc(r.email||"—")+'</td>'+
      '<td><span class="badge '+badge.cls+'">'+esc(badge.text)+'</span></td>'+
      '<td>'+esc(r.arrival||"—")+'</td>'+
      '<td>'+buildFlagCellHTML(r,false)+'</td>'+
    '</tr>';
  });
  tbody.innerHTML=html;
  var hasRows=rows.length>0;
  document.getElementById("empty").style.display = hasRows? "none": "";
  if (!hasRows && emptyMsg){ emptyMsg.textContent = (!all.length? "Everyone is on time!" : "No records for this view."); }
  setHeader(["Date","Name","Email","Status","Time","Flag"]);
  var chipList = [].concat((res && res.specialsTeam && res.specialsTeam[UI.team]) || [], (res && res.schedulesTeam && res.schedulesTeam[UI.team]) || []);
  renderChips(chipList);
  updateWeekSummaryUI(all, res);
  var csvBtn = document.getElementById('exportCsvBtn');
  if (csvBtn) csvBtn.style.display = hasRows ? '' : 'none';

  tbody.onclick = tbody.onchange = function(ev){
    var target = ev.target;
    if (!target || !target.classList || !target.classList.contains("flagSel")) return;
    if (ev.type === "click"){
      if (!canCurrentUserJustify()){
        toast("Justify not allowed · contact your manager", 3200);
        showPermissionNotice(target);
      }
      return;
    }
    if (ev.type !== "change") return;
    var nf=target.value;
    var prev=target.getAttribute('data-current') || 'none';
    if (nf===prev) return;
    var email=target.dataset.email||"";
    var name=target.dataset.name||"";
    var date=target.dataset.date;
    var node=target;
    var note="";
    var prevVersion = target.dataset.version || "";
    if (nf==='justified'){
      if (!canCurrentUserJustify()){
        toast("Justify not allowed · contact your manager", 3200);
        showPermissionNotice(node);
        node.value=prev;
        return;
      }
      collectJustificationNote().then(function(noteRes){
        if (!noteRes || noteRes.cancelled){
          node.value=prev;
          return;
        }
        proceed(noteRes.note);
      });
      return;
    }
    if (nf==='bad' && !canCurrentUserJustify()){
      toast("Justify not allowed · contact your manager", 3200);
      showPermissionNotice(node);
      node.value=prev;
      return;
    }
    proceed('');

    function proceed(noteVal){
      note=noteVal || '';
      node.classList.add("stateSaving");
      node.disabled=true;
      toast("Saving flag…");
      var spin=document.createElement("span");
      spin.className="spin-sm";
      node.parentNode && node.parentNode.appendChild(spin);
      var cached=(cache.weekBy.get(res.startISO)||res);
      var arr=(cached.teams && cached.teams[UI.team])||[];
      var it=arr.find(function(x){return x.date===date && (x.email||"")==email && (x.name||"")==name;});
      var prevFlagData = null;
      if (it){
        prevFlagData={ flag: it.flag, detail: it.flagDetail ? Object.assign({}, it.flagDetail) : null };
        it.flag=nf;
        it.flagDetail={ flag:nf, note:(nf==='justified'? note : ''), actorEmail:UI.viewerEmail||'', updatedAtISO:new Date().toISOString() };
        updateWeekSummaryUI(arr, cached);
      }
      var clientTs=new Date().toISOString();
      busy("Indexing backend data…");
      API.setFlagWithAudit({
        team: UI.team, email: email, name: name, dateISO: date, flag: nf,
        clientTime: clientTs, context: "week", note: note, expectedVersion: prevVersion
      }).then(function(info){
        node.disabled=false;
        node.classList.remove("stateSaving");
        if (spin&&spin.parentNode) spin.parentNode.removeChild(spin);
        node.setAttribute('data-current', nf);
        if (info && typeof info.allowed === 'boolean'){
          setJustifierState(info.actorEmail || UI.viewerEmail, info.allowed);
        } else if (info && info.actorEmail){
          setJustifierState(info.actorEmail, true);
        }
        if (info && info.newVersion){
          node.setAttribute('data-version', info.newVersion);
          if (it && it.flagDetail){
            it.flagDetail.actorEmail = (info && info.actorEmail) ? info.actorEmail : (UI.viewerEmail||'');
            it.flagDetail.updatedAtISO = info.newVersion;
          }
        } else {
          node.removeAttribute('data-version');
          if (it && it.flagDetail){
            it.flagDetail.updatedAtISO = new Date().toISOString();
          }
        }
        trackEvent('flag_saved', { flag: nf, context: 'week', team: UI.team });
        toast("Flag saved. Recomputing…");
        setTimeout(function(){
          refreshWeek(res.startISO, function(nr){
            cache.weekBy.set(res.startISO, nr);
            updateWeekSummaryUI((nr.teams && nr.teams[UI.team])||[], nr);
            renderWeek(nr, token);
            onDataMutated();
            free();
          });
        }, 100);
      }).catch(function(err){
        free();
        alert("Error saving flag: "+(err&&err.message?err.message:err));
        node.disabled=false;
        node.classList.remove("stateSaving");
        node.value=prev;
        node.setAttribute('data-current', prev);
        if (prevVersion){ node.setAttribute('data-version', prevVersion); } else { node.removeAttribute('data-version'); }
        if (spin&&spin.parentNode) spin.parentNode.removeChild(spin);
        if (it && prevFlagData){
          it.flag = prevFlagData.flag;
          it.flagDetail = prevFlagData.detail;
          updateWeekSummaryUI(arr, cached);
          renderWeek(cached, token);
        }
      });
    }
  };
}

// ── Person view ──

function populateMonths(res){
  var MM=res && res.metricsMonths ? res.metricsMonths : [];
  monthSel.innerHTML="";
  var opt0=document.createElement("option"); opt0.value=""; opt0.textContent="ALL-TIME"; monthSel.appendChild(opt0);
  MM.forEach(function(m){ var o=document.createElement("option"); o.value=m.month; o.textContent=monthLabelFullES(m.month); monthSel.appendChild(o); });
}

function renderPersonRows(viewRows, token, teamOfRes, onDone, onProgress){
  var COLS=4;
  var i=0, last=null;
  tbody.innerHTML="";
  document.getElementById("empty").style.display = viewRows.length? "none": "";
  setHeader(["Date","Status","Time","Flag"]);

  function paintChunk(){
    if (!UI.isCurrent(token)) return;
    var frag=document.createDocumentFragment();
    var n=0;
    while (i<viewRows.length && n<120){
      var r=viewRows[i++];
      if (r.date!==last){
        last=r.date;
        var trh=document.createElement("tr");
        trh.className="dayhdr";
        var th=document.createElement("th");
        th.colSpan=COLS;
        th.textContent=dayLabelES(r.date);
        trh.appendChild(th);
        frag.appendChild(trh);
      }
      var tr=document.createElement("tr");
      var c1=document.createElement("td"); c1.textContent=r.date||"—";
      var c2=document.createElement("td");
      var b=document.createElement("span");
      var txt="", cls="", dis=false;
      if (r.status==="OnTime"){ cls="ok"; txt="On time"; dis=true; }
      else if (r.status==="Late"){ cls="late"; txt="Late"; }
      else if (r.status==="LateJustified"){ cls="late"; txt="Late (justified)"; }
      else if (r.status==="Absent"){ cls="abs"; txt="Absent"; }
      else if (r.status==="ExcludedBad"){ cls="exc"; txt="Excluded (Bad Data)"; }
      else if (r.status==="ExcludedJustified"){ cls="exc"; txt="Excluded (justified)"; }
      else if (r.status==="Special"){ cls="exc"; txt="Special: "+(r.note||""); dis=true; }
      b.className="badge "+cls;
      b.textContent=txt;
      c2.appendChild(b);
      var c3=document.createElement("td"); c3.textContent=r.arrival||"—";
      var c4=document.createElement("td");
      c4.innerHTML=buildFlagCellHTML(r, dis);
      tr.append(c1,c2,c3,c4);
      frag.appendChild(tr);
      n++;
    }
    tbody.appendChild(frag);
    if (typeof onProgress === "function") onProgress(Math.min(i, viewRows.length), viewRows.length);
    if (i<viewRows.length) requestAnimationFrame(paintChunk);
    else {
      bindFlagHandlersPerson(token, teamOfRes);
      if(onDone) onDone();
    }
  }

  requestAnimationFrame(paintChunk);
}

function applyLocalFlagToRow(row, nf){
  if (nf==="bad"){ row.status="ExcludedBad"; row.flag="bad"; return; }
  if (nf==="justified"){ if (row.status==="Late") row.status="LateJustified"; else if (row.status==="Absent") row.status="ExcludedJustified"; else if (row.status==="ExcludedBad") row.status="ExcludedJustified"; row.flag="justified"; return; }
  if (row.status==="LateJustified") row.status="Late";
  else if (row.status==="ExcludedJustified") row.status="Absent";
  else if (row.status==="ExcludedBad"){ row.status=(row.arrival && row.arrival!=="—")?"Late":"Absent"; }
  row.flag="none";
}

function bindFlagHandlersPerson(token, teamOfRes){
  tbody.onclick = tbody.onchange = function(ev){
    var target = ev.target;
    if (!target || !target.classList || !target.classList.contains("flagSel")) return;
    if (ev.type === "click"){
      if (!canCurrentUserJustify()){
        toast("Justify not allowed · contact your manager", 3200);
        showPermissionNotice(target);
      }
      return;
    }
    if (ev.type !== "change") return;
    var nf=target.value;
    var prev=target.getAttribute('data-current') || 'none';
    if (nf===prev) return;
    var email=target.dataset.email||"";
    var name=target.dataset.name||"";
    var date=target.dataset.date;
    var node=target;
    var note="";
    var prevVersion = target.dataset.version || "";
    if (nf==='justified'){
      if (!canCurrentUserJustify()){
        toast("Justify not allowed · contact your manager", 3200);
        showPermissionNotice(node);
        node.value=prev;
        return;
      }
      collectJustificationNote().then(function(noteRes){
        if (!noteRes || noteRes.cancelled){
          node.value=prev;
          return;
        }
        proceed(noteRes.note);
      });
      return;
    }
    if (nf==='bad' && !canCurrentUserJustify()){
      toast("Justify not allowed · contact your manager", 3200);
      showPermissionNotice(node);
      node.value=prev;
      return;
    }
    proceed('');

    function proceed(noteVal){
      note=noteVal || '';
      node.classList.add("stateSaving");
      node.disabled=true;
      toast("Saving flag…");
      var spin=document.createElement("span");
      spin.className="spin-sm";
      node.parentNode && node.parentNode.appendChild(spin);
      var clientTs=new Date().toISOString();
      var teamCur=teamOfRes||UI.team;
      var cacheKey=String(teamCur).toUpperCase()+"||"+String(UI.personKey||"").toLowerCase();
      var cached=cache.personBy.get(cacheKey);
      var prevRowState=null;
      if (cached){
        var row=(cached.rows||[]).find(function(x){return x.date===date;});
        if (row){
          prevRowState={ status: row.status, flag: row.flag, flagDetail: row.flagDetail ? Object.assign({}, row.flagDetail) : null };
          applyLocalFlagToRow(row, nf);
          row.flagDetail={ flag:nf, note:(nf==='justified'? note : ''), actorEmail:UI.viewerEmail||'', updatedAtISO:new Date().toISOString() };
        }
        applyPerson(cached, token);
      }
      busy("Indexing backend data…");
      API.setFlagWithAudit({
        team: teamCur, email: email, name: name, dateISO: date, flag: nf,
        clientTime: clientTs, context: "person", note: note, expectedVersion: prevVersion
      }).then(function(info){
        node.disabled=false;
        node.classList.remove("stateSaving");
        if (spin&&spin.parentNode) spin.parentNode.removeChild(spin);
        node.setAttribute('data-current', nf);
        if (info && typeof info.allowed === 'boolean'){
          setJustifierState(info.actorEmail || UI.viewerEmail, info.allowed);
        } else if (info && info.actorEmail){
          setJustifierState(info.actorEmail, true);
        }
        if (info && info.newVersion){
          node.setAttribute('data-version', info.newVersion);
          if (cached){
            var rowUpd=(cached.rows||[]).find(function(x){return x.date===date;});
            if (rowUpd){
              rowUpd.flagDetail=rowUpd.flagDetail||{};
              rowUpd.flagDetail.flag=nf;
              rowUpd.flagDetail.note=(nf==='justified'? note : '');
              rowUpd.flagDetail.actorEmail=(info && info.actorEmail) ? info.actorEmail : (UI.viewerEmail||'');
              rowUpd.flagDetail.updatedAtISO=info.newVersion;
            }
          }
        } else {
          node.removeAttribute('data-version');
          if (cached){
            var rowNoVer=(cached.rows||[]).find(function(x){return x.date===date;});
            if (rowNoVer && rowNoVer.flagDetail){
              rowNoVer.flagDetail.updatedAtISO=new Date().toISOString();
            }
          }
        }
        trackEvent('flag_saved', { flag: nf, context: 'person', team: teamCur });
        toast("Flag saved. Recomputing…");
        setTimeout(function(){
          refreshPerson(teamCur, UI.personKey, function(rp){
            cache.personBy.set(String(teamCur).toUpperCase()+"||"+String(UI.personKey).toLowerCase(), rp);
            applyPerson(rp, token);
            onDataMutated();
            free();
          });
        }, 120);
      }).catch(function(err){
        free();
        alert("Error saving flag: "+(err&&err.message?err.message:err));
        node.disabled=false;
        node.classList.remove("stateSaving");
        node.value=prev;
        node.setAttribute('data-current', prev);
        if (prevVersion){ node.setAttribute('data-version', prevVersion); } else { node.removeAttribute('data-version'); }
        if (spin&&spin.parentNode) spin.parentNode.removeChild(spin);
        if (cached && prevRowState){
          var row=(cached.rows||[]).find(function(x){return x.date===date;});
          if (row){
            row.status=prevRowState.status;
            row.flag=prevRowState.flag;
            row.flagDetail=prevRowState.flagDetail;
          }
          applyPerson(cached, token);
        }
      });
    }
  };
}

function applyPerson(res, token, progressCtx){
  if (!UI.isCurrent(token)) return;
  if (sheetLink) sheetLink.href=(res&&res.sheetUrl)||"#";
  ensureVisible(personPicker);
  ensureVisible(monthPicker);
  var label=(res.person&&res.person.name?res.person.name:"—")+(res.person&&res.person.email? " — "+res.person.email:"" );
  who.textContent=label;
  populateMonths(res);
  monthSel.disabled=false;
  if (monthSel.value!==UI.month) monthSel.value=UI.month||"";
  var rowsAll=(res&&res.rows)||[];
  var selMonth=UI.month||"";
  var monthRows = selMonth? rowsAll.filter(function(r){ return (r.date||"").slice(0,7)===selMonth; }) : rowsAll.slice();
  var viewRows = monthRows.filter(passFilterPerson);

  var externalId = progressCtx && typeof progressCtx.id === "number" ? progressCtx.id : null;
  var manageOwn = !externalId;
  var progressId = manageOwn ? busyProgressStart("Updating person view", 3) : externalId;
  busyProgressDetail(progressId, viewRows.length ? "Rendering "+viewRows.length+" record"+(viewRows.length===1?"":"s")+"…" : "Rendering records…");

  renderPersonRows(viewRows, token, (res.person&&res.person.team)||UI.team, function(){
    if (!UI.isCurrent(token)) { if (manageOwn) busyProgressStop(progressId); return; }
    if (manageOwn){
      busyProgressStep(progressId, "Records rendered");
      busyProgressDetail(progressId, "Calculating metrics…");
    } else {
      busyProgressDetail(progressId, "Calculating metrics…");
    }

    function metricsFromRows(R){
      var A={ expected:0,present:0,ontime:0,late:0,absent:0,justifiedLate:0 };
      R.forEach(function(r){
        if (r.status==="Special"||r.status==="ExcludedBad"||r.status==="ExcludedJustified") return;
        if (r.status==="Absent"){ A.expected++; A.absent++; return; }
        if (r.status==="OnTime"){ A.expected++; A.present++; A.ontime++; return; }
        if (r.status==="Late"){ A.expected++; A.present++; A.late++; return; }
        if (r.status==="LateJustified"){ A.expected++; A.present++; A.justifiedLate++; return; }
      });
      var denom=Math.max(0, A.present-A.justifiedLate);
      var pct=function(n,d){ return d>0? Math.round((n/d)*1000)/10 : null; };
      A.attendance_pct=pct(A.present,A.expected);
      A.compliance_pct=pct(A.ontime,denom);
      A.total_pct=(A.attendance_pct!=null && A.compliance_pct!=null)? Math.round((A.attendance_pct*A.compliance_pct)/100*10)/10 : null;
      return A;
    }

    var metrics=metricsFromRows(monthRows);
    function setMetrics(A, sinceISO, toISO){
      mAtt.textContent=fmtPct(A.attendance_pct);
      mComp.textContent=fmtPct(A.compliance_pct);
      mTot.textContent=fmtPct(A.total_pct);
      mBreak.textContent="Expected: "+(A.expected||0)+" · Present: "+(A.present||0)+" · On time: "+(A.ontime||0)+" · Late: "+(A.late||0)+" · Absent: "+(A.absent||0);
      rangeAll.textContent = "Range: " + (sinceISO||"—") + " → " + (toISO||"—");
    }

    if (selMonth){
      setMetrics(metrics, selMonth+"-01", selMonth+"-31");
      mState.textContent="This month ("+monthLabelFullES(selMonth)+"): "+fmtPct(metrics.attendance_pct)+" / "+fmtPct(metrics.compliance_pct)+" → "+fmtPct(metrics.total_pct);
    } else {
      setMetrics(metrics, (res.metricsAll||{}).sinceISO, (res.metricsAll||{}).toISO);
      mState.textContent="ALL-TIME: "+fmtPct(metrics.total_pct);
    }

    if (manageOwn){
      busyProgressStep(progressId, "Metrics updated");
      busyProgressDetail(progressId, "Finalizing view…");
    } else {
      busyProgressDetail(progressId, "Finalizing view…");
    }

    var labelTeam=((res && res.person && res.person.team) ? res.person.team : UI.team);
    summary.textContent = labelTeam + " · " + label + (selMonth? (" · Month: "+monthLabelFullES(selMonth)) : " · Full history") + (UI.filter!=="ALL"? (" · Filter: "+(FILTER_LABELS[UI.filter]||UI.filter)):"" );
    var MM=res && res.metricsMonths ? res.metricsMonths : [];
    mMonths.textContent = MM.length ? MM.slice(-6).map(function(m){ return monthLabelFullES(m.month)+": "+fmtPct(m.attendance_pct)+" / "+fmtPct(m.compliance_pct)+" → "+fmtPct(m.total_pct); }).join(" · ") : "—";
    ensureScheduleNotes(res);
    ensureWFHControls(res);
    updateReportUI(res);
    var csvBtn = document.getElementById('exportCsvBtn');
    if (csvBtn) csvBtn.style.display = viewRows.length ? '' : 'none';

    busyProgressStep(progressId, "Person view ready");
  }, function(done,total){
    if (!UI.isCurrent(token)) return;
    busyProgressDetail(progressId, total ? "Rendering records "+done+" of "+total : "Rendering records…");
  });
}

function ensureScheduleNotes(res){
  var wrap=document.getElementById("scheduleNotes");
  if (!wrap){
    wrap=document.createElement("div");
    wrap.id="scheduleNotes";
    wrap.className="metric";
    wrap.innerHTML='<h4>Schedule changes</h4><div id="scheduleNoteBody" class="muted">—</div>';
    metricsCol.appendChild(wrap);
  }
  var body=document.getElementById("scheduleNoteBody");
  if (!body) return;
  var chipsList=(res && res.scheduleChips)||[];
  if (!chipsList.length){ body.textContent="—"; return; }
  body.innerHTML=chipsList.map(function(ch){
    return '<div>'+esc(dayLabelES(ch.date))+' → '+esc(ch.status)+'</div>';
  }).join("");
}

// ── WFH controls ──

function ensureWFHControls(res){
  var wrap=document.getElementById("wfhRules");
  if (!wrap){
    wrap=document.createElement("div");
    wrap.id="wfhRules";
    wrap.className="metric";
    wrap.innerHTML=
      '<h4>WFH (recurring)</h4>'+
      '<div id="wfhSummary" class="muted">—</div>'+
      '<div id="wfhEditor" style="margin-top:10px; display:none;">'+
        '<div class="muted" style="margin-bottom:8px;">Pick weekdays for this person. Those days will be excluded (no late/absent).</div>'+
        '<div id="wfhDaysRow" style="display:flex; flex-wrap:wrap; gap:10px; margin-bottom:10px;"></div>'+
        '<div style="display:flex; flex-wrap:wrap; gap:14px; align-items:center; margin-bottom:10px;">'+
          '<label class="muted">From <input id="wfhFrom" type="date" style="margin-left:6px;"></label>'+
          '<label class="muted" style="display:inline-flex; gap:6px; align-items:center;"><input id="wfhNoFrom" type="checkbox">Always</label>'+
          '<label class="muted">To <input id="wfhTo" type="date" style="margin-left:6px;"></label>'+
          '<label class="muted" style="display:inline-flex; gap:6px; align-items:center;"><input id="wfhNoTo" type="checkbox">Indefinite</label>'+
        '</div>'+
        '<div style="display:flex; flex-wrap:wrap; gap:10px; align-items:center;">'+
          '<input id="wfhNote" type="text" placeholder="Note (optional)" style="flex:1; min-width:180px; padding:8px 10px; border:1px solid var(--border); border-radius:10px;">'+
          '<button id="wfhSaveBtn" type="button">Save WFH</button>'+
          '<button id="wfhClearBtn" type="button" style="background:#fff; color:#b91c1c; border:1px solid #fecaca;">Clear WFH for this person</button>'+
        '</div>'+
      '</div>';
    metricsCol.appendChild(wrap);
  }

  var summaryEl=document.getElementById("wfhSummary");
  var editorEl=document.getElementById("wfhEditor");
  var daysRow=document.getElementById("wfhDaysRow");
  var fromEl=document.getElementById("wfhFrom");
  var toEl=document.getElementById("wfhTo");
  var noFromEl=document.getElementById("wfhNoFrom");
  var noToEl=document.getElementById("wfhNoTo");
  var noteEl=document.getElementById("wfhNote");
  var saveBtn=document.getElementById("wfhSaveBtn");
  var clearBtn=document.getElementById("wfhClearBtn");
  if (!summaryEl || !editorEl || !daysRow || !fromEl || !toEl || !noFromEl || !noToEl || !noteEl || !saveBtn || !clearBtn) return;

  if (UI.mode !== "person" || !res || !res.person){
    editorEl.style.display="none";
    summaryEl.textContent="—";
    return;
  }

  var rules = (res && res.wfhPersonRules) ? res.wfhPersonRules : [];
  var teamRules = (res && res.wfhTeamRules) ? res.wfhTeamRules : [];

  function labelForDow(n){
    if (n===1) return "Mon"; if (n===2) return "Tue"; if (n===3) return "Wed";
    if (n===4) return "Thu"; if (n===5) return "Fri"; if (n===6) return "Sat";
    if (n===7) return "Sun"; return String(n);
  }
  function ruleSummary(rule){
    if (!rule) return "";
    var days = Array.isArray(rule.days) ? rule.days.slice() : [];
    days.sort(function(a,b){ return a-b; });
    var dayTxt = days.length ? days.map(labelForDow).join(", ") : "—";
    var range = "";
    range += (rule.fromISO ? (" from " + rule.fromISO) : " from always");
    range += (rule.toISO ? (" to " + rule.toISO) : " to indefinite");
    var n = rule.note ? (" · " + rule.note) : "";
    return dayTxt + range + n;
  }

  var activeRule = rules.length ? rules[rules.length-1] : null;
  var summaryTxt = activeRule ? ("WFH: " + ruleSummary(activeRule)) : "WFH: —";
  if (!activeRule && teamRules && teamRules.length){
    summaryTxt += " (team default applies)";
  }
  summaryEl.textContent = summaryTxt;

  if (!canCurrentUserJustify()){
    editorEl.style.display="none";
    return;
  }
  editorEl.style.display="";

  if (!daysRow._built){
    daysRow._built=true;
    var days=[{n:1,t:"Mon"},{n:2,t:"Tue"},{n:3,t:"Wed"},{n:4,t:"Thu"},{n:5,t:"Fri"}];
    days.forEach(function(d){
      var lab=document.createElement("label");
      lab.className="muted";
      lab.style.display="inline-flex";
      lab.style.alignItems="center";
      lab.style.gap="6px";
      var cb=document.createElement("input");
      cb.type="checkbox";
      cb.value=String(d.n);
      cb.className="wfhDayCb";
      lab.appendChild(cb);
      var sp=document.createElement("span");
      sp.textContent=d.t;
      lab.appendChild(sp);
      daysRow.appendChild(lab);
    });
  }

  function setCheckboxes(daysArr){
    var set=new Set((daysArr||[]).map(function(x){ return String(x); }));
    daysRow.querySelectorAll("input.wfhDayCb").forEach(function(cb){
      cb.checked = set.has(String(cb.value));
    });
  }

  setCheckboxes(activeRule && activeRule.days ? activeRule.days : []);
  fromEl.value = (activeRule && activeRule.fromISO) ? activeRule.fromISO : "";
  toEl.value = (activeRule && activeRule.toISO) ? activeRule.toISO : "";
  noFromEl.checked = !(activeRule && activeRule.fromISO);
  noToEl.checked = !(activeRule && activeRule.toISO);
  fromEl.disabled = !!noFromEl.checked;
  toEl.disabled = !!noToEl.checked;
  noteEl.value = (activeRule && activeRule.note) ? activeRule.note : "WFH";

  noFromEl.onchange=function(){
    fromEl.disabled = !!noFromEl.checked;
    if (noFromEl.checked) fromEl.value = "";
  };
  noToEl.onchange=function(){
    toEl.disabled = !!noToEl.checked;
    if (noToEl.checked) toEl.value = "";
  };

  function collectDaysText(){
    var picked=[];
    daysRow.querySelectorAll("input.wfhDayCb").forEach(function(cb){ if (cb.checked) picked.push(cb.value); });
    return picked.join(",");
  }

  function setButtonsBusy(isBusy){
    saveBtn.disabled=!!isBusy;
    clearBtn.disabled=!!isBusy;
    if (isBusy){
      saveBtn.classList.add("stateSaving");
      attachSpinner(saveBtn);
    } else {
      saveBtn.classList.remove("stateSaving");
      detachSpinner(saveBtn);
    }
  }

  function refreshAfterWFH(){
    try { cache.weekBy.clear(); } catch(e){}
    try { cache.quarterBy.clear(); } catch(e){}
    onDataMutated();
    refreshPerson(UI.team, UI.personKey, function(rp){
      cache.personBy.set(String(UI.team).toUpperCase()+"||"+String(UI.personKey).toLowerCase(), rp);
      applyPerson(rp, UI.nextReq());
    });
  }

  saveBtn.onclick=function(){
    if (!res || !res.person || !res.person.email){ toast("No person selected"); return; }
    if (!canCurrentUserJustify()){ toast("Justify not allowed · contact your manager", 3200); return; }
    var daysText = collectDaysText();
    if (!daysText){ toast("Pick at least one weekday"); return; }
    var fromISO = noFromEl.checked ? "" : (fromEl.value || "");
    var toISO = noToEl.checked ? "" : (toEl.value || "");
    var noteVal = String(noteEl.value||"").trim() || "WFH";
    setButtonsBusy(true);
    toast("Saving WFH…");
    API.setWFHRule({ team: UI.team, email: res.person.email, daysText: daysText, fromISO: fromISO, toISO: toISO, note: noteVal })
      .then(function(){
        setButtonsBusy(false);
        toast("WFH saved");
        refreshAfterWFH();
      }).catch(function(err){
        setButtonsBusy(false);
        toast("Error saving WFH");
        alert("WFH error: " + (err && err.message ? err.message : err));
      });
  };

  clearBtn.onclick=function(){
    if (!res || !res.person || !res.person.email){ toast("No person selected"); return; }
    if (!canCurrentUserJustify()){ toast("Justify not allowed · contact your manager", 3200); return; }
    if (!confirm("Clear all WFH rules for " + (res.person.name || res.person.email) + "?")) return;
    setButtonsBusy(true);
    toast("Clearing WFH…");
    API.clearWFHRules({ scope: 'email', email: res.person.email, team: UI.team })
      .then(function(info){
        setButtonsBusy(false);
        toast("WFH cleared (" + (info && info.removed ? info.removed : 0) + " removed)");
        refreshAfterWFH();
      }).catch(function(err){
        setButtonsBusy(false);
        toast("Error clearing WFH");
        alert("WFH error: " + (err && err.message ? err.message : err));
      });
  };
}

// ── Quarter view ──

function populateQuarters(list, keepValue){
  var prev = keepValue ? (UI.quarterISO || quarterSel.value || "") : "";
  quarterSel.innerHTML="";
  (list||[]).forEach(function(q){ var o=document.createElement("option"); o.value=q.startISO; o.textContent=q.label; quarterSel.appendChild(o); });
  if (prev && list && list.some(function(q){return q.startISO===prev;})){ quarterSel.value=prev; }
}

function ensureQuarterISO(cb){
  var list=cache.qList||[];
  var remembered = UI.quarterISO || quarterSel.value || "";
  function ready(){
    if (!UI.quarterISO){
      if (remembered && list.some(function(q){return q.startISO===remembered;})) UI.quarterISO=remembered;
      else if (list.length) UI.quarterISO=list[list.length-1].startISO;
    }
    populateQuarters(list, true);
    quarterSel.value = UI.quarterISO || "";
    if (typeof cb==="function") cb();
  }
  if (!list.length){ getQuarterList(function(L){ cache.qList=L||[]; list=cache.qList; ready(); }); }
  else { ready(); }
}

function renderQuarterTeam(res, token){
  if (!UI.isCurrent(token)) return;
  setHeader(["Name","Email","Expected","Present","On time","Late","Absent","Attendance","Compliance","Total"]);
  var rows=res && res.people ? res.people : [];
  var html="";
  rows.forEach(function(p){
    html+='<tr><td>'+esc(p.name||"—")+'</td><td>'+esc(p.email||"—")+'</td><td>'+(p.expected||0)+'</td><td>'+(p.present||0)+'</td><td>'+(p.ontime||0)+'</td><td>'+(p.late||0)+'</td><td>'+(p.absent||0)+'</td><td>'+fmtPct(p.attendance_pct)+'</td><td>'+fmtPct(p.compliance_pct)+'</td><td>'+fmtPct(p.total_pct)+'</td></tr>';
  });
  tbody.innerHTML=html;
  document.getElementById("empty").style.display = rows.length? "none": "";
  var q=res&&res.quarter? res.quarter:{};
  var agg=res&&res.aggregate? res.aggregate:{};
  summary.textContent = UI.team+" · "+(q.label||"Q")+" · Attendance "+fmtPct(agg.attendance_pct)+" / Compliance "+fmtPct(agg.compliance_pct)+" → "+fmtPct(agg.total_pct)+" · Expected "+(agg.expected||0);
  if (UI.quarterISO) quarterSel.value = UI.quarterISO;
  ensureQuarterReportUI(res);
  var csvBtn = document.getElementById('exportCsvBtn');
  if (csvBtn) csvBtn.style.display = rows.length ? '' : 'none';
}

// ── Data helpers ──

function ensureRoster(team, cb){
  var k=String(team||"").toUpperCase();
  if (cache.rosterBy.has(k)){ cb(cache.rosterBy.get(k)); return; }
  getRoster(team, cb);
}
function ensurePerson(team, key, cb){
  var K=String(team||"").toUpperCase()+"||"+String(key||"").toLowerCase();
  if (cache.personBy.has(K)){ cb(cache.personBy.get(K), true); refreshPerson(team, key, function(){}); return; }
  getPersonAll(team, key, function(res){ cb(res, false); });
}

function preparePersonView(token, progressId){
  var pid = progressId || busyProgressStart("Person view", 3);
  var teamKey = String(UI.team||"").toUpperCase();
  busyProgressDetail(pid, "Loading roster…");

  if (!cache.rosterBy.has(teamKey)){
    getPersonBootstrap(UI.team, UI.personKey||"", function(bundle){
      if (!UI.isCurrent(token)) return;
      var roster = (bundle && bundle.roster) ? bundle.roster : [];
      cache.rosterBy.set(teamKey, roster);
      personSel.innerHTML="";

      if (!roster.length){
        cache.rosterBy.set(teamKey, []);
        UI.personKey="";
        hidePicker(personPicker);
        hidePicker(monthPicker);
        personSel.disabled=true;
        monthSel.disabled=true;
        tbody.innerHTML="";
        setHeader(["Date","Status","Time","Flag"]);
        document.getElementById("empty").style.display="";
        summary.textContent="No people in "+UI.team+".";
        who.textContent="—";
        mAtt.textContent="—"; mComp.textContent="—"; mTot.textContent="—";
        mBreak.textContent="—"; rangeAll.textContent="—"; mMonths.textContent="—"; mState.textContent="—";
        busyProgressFail(pid, "No people in "+UI.team+".");
        return;
      }

      roster.forEach(function(p){ var o=document.createElement("option"); o.value=p.key; o.textContent=p.name + (p.email? " — "+p.email:""); personSel.appendChild(o); });
      var currentKey=String(UI.personKey||"").toLowerCase();
      var validKeys=roster.map(function(p){return String(p.key||"").toLowerCase();});
      var suggested = (bundle && bundle.selectedKey) ? String(bundle.selectedKey||"").toLowerCase() : "";
      if (!currentKey || validKeys.indexOf(currentKey)<0){
        if (suggested && validKeys.indexOf(suggested)>=0){
          var idx = validKeys.indexOf(suggested);
          UI.personKey = (roster[idx] && roster[idx].key) ? roster[idx].key : suggested;
        } else {
          UI.personKey=roster[0]&&roster[0].key || "";
        }
        currentKey=String(UI.personKey||"").toLowerCase();
      }
      personSel.value=UI.personKey || "";
      ensureVisible(personPicker);
      ensureVisible(monthPicker);
      personSel.disabled=false;
      monthSel.disabled=false;

      if (!UI.personKey){
        busyProgressFail(pid, "Select a person to continue.");
        return;
      }

      busyProgressStep(pid, "Roster ready");
      busyProgressDetail(pid, "Fetching history…");

      var personRes = (bundle && bundle.person) ? bundle.person : null;
      if (personRes){
        busyProgressStep(pid, "History fetched");
        var K=teamKey+"||"+String(UI.personKey).toLowerCase();
        cache.personBy.set(K, personRes);
        applyPerson(personRes, token, { id: pid });
        return;
      }

      ensurePerson(UI.team, UI.personKey, function(res, fromCache){
        if (!UI.isCurrent(token)) return;
        busyProgressStep(pid, fromCache ? "History from cache" : "History fetched");
        var K=teamKey+"||"+String(UI.personKey).toLowerCase();
        cache.personBy.set(K,res);
        applyPerson(res, token, { id: pid });
      });
    }, function(err){
      busyProgressFail(pid, err && err.message ? err.message : String(err));
    });
    return;
  }

  ensureRoster(UI.team, function(list){
    if (!UI.isCurrent(token)) return;
    var roster = list || [];
    personSel.innerHTML="";

    if (!roster.length){
      cache.rosterBy.set(String(UI.team||"").toUpperCase(), []);
      UI.personKey="";
      hidePicker(personPicker);
      hidePicker(monthPicker);
      personSel.disabled=true;
      monthSel.disabled=true;
      tbody.innerHTML="";
      setHeader(["Date","Status","Time","Flag"]);
      document.getElementById("empty").style.display="";
      summary.textContent="No people in "+UI.team+".";
      who.textContent="—";
      mAtt.textContent="—"; mComp.textContent="—"; mTot.textContent="—";
      mBreak.textContent="—"; rangeAll.textContent="—"; mMonths.textContent="—"; mState.textContent="—";
      busyProgressFail(pid, "No people in "+UI.team+".");
      return;
    }

    roster.forEach(function(p){ var o=document.createElement("option"); o.value=p.key; o.textContent=p.name + (p.email? " — "+p.email:""); personSel.appendChild(o); });
    var currentKey=String(UI.personKey||"").toLowerCase();
    var validKeys=roster.map(function(p){return String(p.key||"").toLowerCase();});
    if (!currentKey || validKeys.indexOf(currentKey)<0){
      UI.personKey=roster[0]&&roster[0].key || "";
      currentKey=String(UI.personKey||"").toLowerCase();
    }
    personSel.value=UI.personKey || "";
    ensureVisible(personPicker);
    ensureVisible(monthPicker);
    personSel.disabled=false;
    monthSel.disabled=false;

    if (!UI.personKey){
      busyProgressFail(pid, "Select a person to continue.");
      return;
    }

    busyProgressStep(pid, "Roster ready");
    busyProgressDetail(pid, "Fetching history…");
    ensurePerson(UI.team, UI.personKey, function(res, fromCache){
      if (!UI.isCurrent(token)) return;
      busyProgressStep(pid, fromCache ? "History from cache" : "History fetched");
      var K=teamKey+"||"+String(UI.personKey).toLowerCase();
      cache.personBy.set(K,res);
      applyPerson(res, token, { id: pid });
    });
  });
}

// ── Cache invalidation ──

function invalidateQuarterCacheForTeam(team){
  var prefix = String(team||"").toUpperCase() + "||";
  Array.from(cache.quarterBy.keys()).forEach(function(k){ if (k.startsWith(prefix)) cache.quarterBy.delete(k); });
}
function onDataMutated(){
  invalidateQuarterCacheForTeam(UI.team);
  if (UI.mode === "quarter" && UI.quarterISO){
    busy("Compiling quarter…");
    refreshQuarterTeam(UI.team, UI.quarterISO, function(res){
      cache.quarterBy.set(String(UI.team).toUpperCase()+"||"+String(UI.quarterISO), res);
      renderQuarterTeam(res, UI.nextReq());
      free();
    });
  }
}

// ── Mode / team / render ──

function setMode(m){
  if (UI.mode===m) return;
  UI.mode=m;
  trackEvent('view_mode', { mode: m });
  pushHashState();
  updatePageTitle();
  document.querySelectorAll("#modeSeg button").forEach(function(b){b.classList.toggle("active", b.dataset.mode===m);});
  var inPerson=(UI.mode==="person");
  var inQuarter=(UI.mode==="quarter");
  var inDash=(UI.mode==="dashboard");
  var dashView=document.getElementById("dashboardView");
  var mainGrid=document.getElementById("mainGrid");
  dashView.classList.toggle("hide", !inDash);
  mainGrid.classList.toggle("hide", inDash);
  weekCtrl.classList.toggle("hide", inPerson||inQuarter||inDash);
  document.getElementById("controlsRow").classList.toggle("hide", inDash);
  metricsCol.classList.toggle("hide", !inPerson);
  var csvBtn=document.getElementById("exportCsvBtn");
  if (csvBtn) csvBtn.style.display = inDash ? "none" : csvBtn.style.display;
  if (inDash){
    hidePicker(personPicker); hidePicker(monthPicker); hidePicker(quarterPicker);
    personSel.disabled=true; monthSel.disabled=true; quarterSel.disabled=true;
    busy("Loading dashboard…"); render();
  } else if (inPerson){
    showPicker(personPicker); showPicker(monthPicker); hidePicker(quarterPicker);
    quarterSel.disabled=true; personSel.disabled=true; monthSel.disabled=true;
    var token=UI.nextReq();
    var progressId=busyProgressStart("Person view", 3);
    preparePersonView(token, progressId);
  } else if (inQuarter){
    hidePicker(personPicker); hidePicker(monthPicker); showPicker(quarterPicker);
    personSel.disabled=true; monthSel.disabled=true; quarterSel.disabled=false;
    busy("Loading quarters…"); render();
  } else {
    hidePicker(personPicker); hidePicker(monthPicker); hidePicker(quarterPicker);
    personSel.disabled=true; monthSel.disabled=true; quarterSel.disabled=true;
    busy("Compiling weekly view…"); render();
  }
}

function setTeam(team){
  if (UI.team===team) return;
  UI.team=team;
  trackEvent('switch_team', { team: team });
  pushHashState();
  updatePageTitle();
  document.querySelectorAll(".tab").forEach(function(t){t.classList.toggle("active", t.dataset.team===team);});
  UI.month="";
  if (UI.mode==="person"){
    var token=UI.nextReq();
    var progressId=busyProgressStart("Person view", 3);
    preparePersonView(token, progressId);
  } else if (UI.mode==="quarter"){
    busy("Compiling quarter summary…"); render();
  } else {
    busy("Compiling weekly view…"); render();
  }
}

function render(){
  if (UI.mode==="dashboard"){
    summary.textContent = "Loading dashboard…";
    API.getDashboard().then(function(data){
      renderDashboard(data);
      free();
    }).catch(function(err){
      free();
      summary.textContent = "Dashboard error: " + (err && err.message ? err.message : err);
    });
    return;
  }
  if (!cache.weeks) return;
  var token=UI.nextReq();
  if (UI.mode==="week"){
    setHeader(["Date","Name","Email","Status","Time","Flag"]);
    var wk=UI.weekISO || weekSel.value || "";
    UI.weekISO=wk;
    var weekTaskId = busyProgressStart("Weekly view", 2);
    if (!wk){ busyProgressFail(weekTaskId, "Select a week to load details."); return; }
    var cachedWeek = cache.weekBy.get(wk);
    if (cachedWeek){
      if (!UI.isCurrent(token)) { busyProgressStop(weekTaskId); return; }
      busyProgressStep(weekTaskId, "Week data loaded (cached)");
      busyProgressDetail(weekTaskId, "Rendering table…");
      renderWeek(cachedWeek, token);
      busyProgressStep(weekTaskId, "Week view ready");
    } else {
      busyProgressDetail(weekTaskId, "Fetching data…");
      getWeek(wk, function(res){
        if (!UI.isCurrent(token)) { busyProgressStop(weekTaskId); return; }
        busyProgressStep(weekTaskId, "Week data loaded");
        busyProgressDetail(weekTaskId, "Rendering table…");
        renderWeek(res, token);
        busyProgressStep(weekTaskId, "Week view ready");
      }, function(err){
        busyProgressFail(weekTaskId, err && err.message ? err.message : String(err));
      });
    }
  } else if (UI.mode==="person"){
    setHeader(["Date","Status","Time","Flag"]);
    if (!UI.personKey){
      tbody.innerHTML=""; document.getElementById("empty").style.display="";
      summary.textContent="Select a person."; who.textContent="—";
      mAtt.textContent="—"; mComp.textContent="—"; mTot.textContent="—"; mBreak.textContent="—"; rangeAll.textContent="—"; chips.innerHTML=""; mMonths.textContent="—"; mState.textContent="—";
      return;
    }
    var progressId=busyProgressStart("Person view", 3);
    preparePersonView(token, progressId);
  } else if (UI.mode==="quarter"){
    setHeader(["Name","Email","Expected","Present","On time","Late","Absent","Attendance","Compliance","Total"]);
    if (!cache.qList || !cache.qList.length){
      busy("Loading quarters…");
      getQuarterBootstrap(UI.team, UI.quarterISO||"", function(bundle){
        if (!UI.isCurrent(token)) return;
        cache.qList = (bundle && bundle.quarters) ? (bundle.quarters||[]) : [];
        populateQuarters(cache.qList, true);
        if (bundle && bundle.quarterISO) UI.quarterISO = bundle.quarterISO;
        if (!UI.quarterISO && cache.qList.length) UI.quarterISO = cache.qList[cache.qList.length-1].startISO;
        quarterSel.value = UI.quarterISO || "";
        if (!UI.quarterISO){
          summary.textContent = UI.team + " · No quarters available yet.";
          free(); return;
        }
        if (bundle && bundle.summary){
          var K=String(UI.team||"").toUpperCase()+"||"+String(UI.quarterISO||"");
          cache.quarterBy.set(K, bundle.summary);
          renderQuarterTeam(bundle.summary, token);
          free(); return;
        }
        busy("Compiling quarter summary…");
        getQuarterTeam(UI.team, UI.quarterISO, function(res){
          var K=String(UI.team||"").toUpperCase()+"||"+String(UI.quarterISO||"");
          cache.quarterBy.set(K,res);
          renderQuarterTeam(res, token);
          free();
        });
      }, function(err){
        busy("Quarter load failed");
        free();
        alert("Quarter error: " + (err && err.message ? err.message : err));
      });
      return;
    }
    ensureQuarterISO(function(){
      if (!UI.quarterISO){ summary.textContent = UI.team + " · No quarters available yet."; free(); return; }
      busy("Compiling quarter summary…");
      getQuarterTeam(UI.team, UI.quarterISO, function(res){
        var K=String(UI.team||"").toUpperCase()+"||"+String(UI.quarterISO||"");
        cache.quarterBy.set(K,res);
        renderQuarterTeam(res, token);
        free();
      });
    });
  }
}

// ── Boot: wait for Firebase Auth, then fetch initial payload ──

onFirebaseAuthReady(function(user) {
  restoreHashState();
  var userEmail = user && user.email ? user.email : '';
  UI.viewerEmail = userEmail.toLowerCase();
  refreshFlagPermissionUI();
  trackEvent('login', { method: 'google' });

  var alBtn = document.getElementById('activityLogBtn');
  if (alBtn) alBtn.style.display = 'none';

  var initTaskId = busyProgressStart("Initializing dashboard", 2);
  busyProgressDetail(initTaskId, "Requesting initial payload…");

  API.getInitialPayload().then(function(p){
    cache.meta = p.meta || null;
    if (sheetLink) sheetLink.href = (p.meta && p.meta.sheetUrl) || "#";

    function formatWeekLabel(startISO, endISO){
      try {
        if (!startISO && !endISO) return "";
        var s = startISO ? new Date(startISO+"T00:00:00") : null;
        var e = endISO ? new Date(endISO+"T00:00:00") : null;
        if (!s || !e || !isFinite(s.getTime()) || !isFinite(e.getTime())){
          return (startISO||"") + (endISO? (" – "+endISO) : "");
        }
        var left = s.toLocaleDateString("en-US",{month:"short",day:"numeric"});
        var right = e.toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"});
        return left + " – " + right;
      } catch(err){
        return (startISO||"") + (endISO? (" – "+endISO) : "");
      }
    }
    function weekLabelFrom(w){
      if (!w) return "";
      if (typeof w === "string") return w;
      var lbl = (w.label != null) ? String(w.label) : "";
      if (lbl && lbl.trim()) return lbl;
      var s = (w.startISO != null) ? String(w.startISO) : "";
      var e = (w.endISO != null) ? String(w.endISO) : "";
      return formatWeekLabel(s, e);
    }
    function weekValueFrom(w){
      if (!w) return "";
      if (typeof w === "string") return String(w);
      return (w.startISO != null) ? String(w.startISO) : "";
    }

    var weeks = p.weeks || [];
    cache.weeks = weeks;
    weekSel.innerHTML = "";
    weeks.forEach(function(w){
      var o=document.createElement("option");
      o.value = weekValueFrom(w);
      o.textContent = weekLabelFrom(w);
      weekSel.appendChild(o);
    });
    var info = document.getElementById("weekInfo");
    if (!info){
      info = document.createElement("div");
      info.id = "weekInfo";
      info.className = "infoEmpty";
      info.style.display = "none";
      summary.parentNode && summary.parentNode.appendChild(info);
    } else {
      info.style.display = "none";
      info.innerHTML = "";
    }

    UI.weekISO = p.latestWeekISO || (weeks.length ? (weeks[weeks.length-1].startISO || weeks[weeks.length-1]) : "");
    if (UI.weekISO){
      var found=false;
      for (var i=0;i<weekSel.options.length;i++){
        if (weekSel.options[i].value === UI.weekISO){ weekSel.selectedIndex=i; found=true; break; }
      }
      if (!found && weekSel.options.length){
        weekSel.selectedIndex = Math.max(0, weekSel.options.length-1);
      }
    }
    if (UI.weekISO && p.week) cache.weekBy.set(UI.weekISO, p.week);

    busyProgressStep(initTaskId, "Initial payload ready");

    var t = UI.nextReq();
    function finalizeInitialWeek(){
      updatePageTitle();
      startPrefetch();
      if (restoredMode !== 'week') {
        setTimeout(function(){ setMode(restoredMode); }, 0);
      }
    }

    function renderInitialWeek(res){
      busyProgressDetail(initTaskId, "Rendering initial week…");
      cache.weekBy.set(UI.weekISO, res);
      if (UI.isCurrent(t)){
        renderWeek(res, t);
      }
      busyProgressStep(initTaskId, "Initial week ready");
      finalizeInitialWeek();
    }

    var restoredMode = UI.mode || 'week';
    UI.mode = 'week';
    if (UI.weekISO && cache.weekBy.get(UI.weekISO)){
      busyProgressDetail(initTaskId, "Rendering initial week…");
      if (UI.isCurrent(t)){
        renderWeek(cache.weekBy.get(UI.weekISO), t);
      }
      busyProgressStep(initTaskId, "Initial week ready");
      finalizeInitialWeek();
    } else if (UI.weekISO){
      busyProgressDetail(initTaskId, "Fetching initial week data…");
      getWeek(UI.weekISO, function(res){ renderInitialWeek(res); }, function(err){ busyProgressFail(initTaskId, err && err.message ? err.message : String(err)); });
    } else {
      busyProgressDetail(initTaskId, "No week selected yet.");
      busyProgressStep(initTaskId, "Initial week ready");
      finalizeInitialWeek();
    }

    function startPrefetch(){
      var tasks = [
        { runner: function(){ setJustifierState(userEmail, UI.canJustify); mark("Viewer email"); } },
        { runner: function(){ API.canViewerJustify().then(function(info){ if (info){ setJustifierState(info.email || UI.viewerEmail, !!info.allowed, !!info.admin, !!info.overrideManager); } mark("Justify capability"); }).catch(function(){ mark("Justify capability (failed)"); }); } },
        { runner: function(){ getRoster("Sales", function(list){ cache.rosterBy.set("Sales", list||[]); mark("Sales roster"); }); } },
        { runner: function(){ getRoster("HVO", function(list){ cache.rosterBy.set("HVO", list||[]); mark("HVO roster"); }); } },
        { runner: function(){ getRoster("CA", function(list){ cache.rosterBy.set("CA", list||[]); mark("CA roster"); }); } },
        { runner: function(){ getQuarterList(function(list){ cache.qList = list || []; mark("Quarter list"); }); } }
      ];

      var totalPrefetch = tasks.length;
      if (!totalPrefetch){
        busyProgressDetail(initTaskId, "");
        busyProgressStep(initTaskId, "Background data warmed");
        return;
      }

      var done=0;
      function mark(label){
        if (!BusyState.active || initTaskId !== BusyState.id) return;
        done = Math.min(done+1, totalPrefetch);
        busyProgressDetail(initTaskId, "Prefetching background data ("+done+" / "+totalPrefetch+") · "+label);
        if (done>=totalPrefetch){
          busyProgressStep(initTaskId, "Background data warmed");
        }
      }

      busyProgressDetail(initTaskId, "Prefetching background data (0 / "+totalPrefetch+")…");
      tasks.forEach(function(t){ t.runner(); });
    }

  }).catch(function(err){
    busyProgressFail(initTaskId, err && err.message ? err.message : err);
    alert("Init error: " + (err && err.message ? err.message : err));
  });
});

// ── Event listeners ──

document.querySelectorAll("#modeSeg button").forEach(function(b){b.addEventListener("click", function(){setMode(b.dataset.mode);});});
document.querySelectorAll(".tab").forEach(function(t){t.addEventListener("click", function(){setTeam(t.dataset.team);});});
personSel.addEventListener("change", function(){ UI.personKey=this.value||""; pushHashState(); updatePageTitle(); if (!UI.personKey){ return; } busy("Syncing history…"); render(); });
monthSel.addEventListener("change", function(){ UI.month=this.value||""; if (UI.mode==="person" && UI.personKey){ var K=String(UI.team||"").toUpperCase()+"||"+String(UI.personKey||"").toLowerCase(); var res=cache.personBy.get(K); if (res){ busy("Applying filter…"); applyPerson(res, UI.nextReq()); } else { busy("Syncing history…"); render(); } } });
quarterSel.addEventListener("change", function(){ UI.quarterISO=this.value||""; pushHashState(); if (UI.mode==="quarter" && UI.quarterISO){ busy("Compiling quarter summary…"); render(); } });
filterSel.addEventListener("change", function(){ UI.filter=this.value||"ALL"; if (UI.mode==="week"){ var wk=UI.weekISO||weekSel.value||""; var cached=cache.weekBy.get(wk); if (cached){ busy("Applying filter…"); renderWeek(cached, UI.nextReq()); free(); } else { render(); } } else if (UI.mode==="person") { if (UI.personKey){ var K=String(UI.team||"").toUpperCase()+"||"+String(UI.personKey||"").toLowerCase(); var res=cache.personBy.get(K); if (res){ busy("Applying filter…"); applyPerson(res, UI.nextReq()); } else { render(); } } } });
weekSel.addEventListener("change", function(){ UI.weekISO=this.value||""; pushHashState(); busy("Compiling weekly view…"); render(); });

// ── URL Hash State ──

function updatePageTitle() {
  var parts = ['Attendance'];
  if (UI.mode === 'dashboard') { parts.push('Dashboard'); }
  else if (UI.mode === 'person') {
    parts.push('Person');
    if (UI.personKey && personSel && personSel.selectedOptions && personSel.selectedOptions[0]) {
      parts.push(personSel.selectedOptions[0].textContent || '');
    }
  }
  else if (UI.mode === 'quarter') { parts.push('Quarter'); parts.push(UI.team); }
  else { parts.push('Week'); parts.push(UI.team); }
  document.title = parts.filter(Boolean).join(' \u2014 ');
}

function pushHashState() {
  var parts = [UI.mode || 'week', UI.team || 'HVO'];
  if (UI.mode === 'week' && UI.weekISO) parts.push(UI.weekISO);
  if (UI.mode === 'person' && UI.personKey) parts.push(UI.personKey);
  if (UI.mode === 'quarter' && UI.quarterISO) parts.push(UI.quarterISO);
  var hash = '#' + parts.join('/');
  if (window.location.hash !== hash) {
    history.replaceState(null, '', hash);
  }
}

function restoreHashState() {
  var hash = (window.location.hash || '').replace(/^#/, '');
  if (!hash) return;
  var parts = hash.split('/');
  var mode = parts[0] || 'week';
  var team = parts[1] || 'HVO';
  if (['dashboard','week','person','quarter'].indexOf(mode) < 0) mode = 'week';
  if (['Sales','HVO','CA','Support'].indexOf(team) < 0) team = 'HVO';
  UI.mode = mode;
  UI.team = team;
  if (mode === 'week' && parts[2]) UI.weekISO = parts[2];
  if (mode === 'person' && parts[2]) UI.personKey = parts[2];
  if (mode === 'quarter' && parts[2]) UI.quarterISO = parts[2];
  document.querySelectorAll("#modeSeg button").forEach(function(b){b.classList.toggle("active", b.dataset.mode===mode);});
  document.querySelectorAll(".tab").forEach(function(t){t.classList.toggle("active", t.dataset.team===team);});
}

window.addEventListener('hashchange', function() {
  var hash = (window.location.hash || '').replace(/^#/, '');
  if (!hash) return;
  var parts = hash.split('/');
  var mode = parts[0] || 'week';
  var team = parts[1] || 'HVO';
  if (UI.team !== team) setTeam(team);
  if (UI.mode !== mode) setMode(mode);
});

function showPermissionNotice(node){
  if (!node) return;
  var cell = node.parentNode;
  if (!cell) return;
  var notice = cell.querySelector('.flagNotice');
  if (notice) notice.classList.add('show');
}

// ── WFH Setup Modal ──

var _wfhState = { team: '', people: [], teamRules: [], selected: null, loading: false };
var _DOW_LABELS = [
  { n: 1, short: 'Mon', full: 'Monday' },
  { n: 2, short: 'Tue', full: 'Tuesday' },
  { n: 3, short: 'Wed', full: 'Wednesday' },
  { n: 4, short: 'Thu', full: 'Thursday' },
  { n: 5, short: 'Fri', full: 'Friday' },
];

function openWFHSetup() {
  if (!canCurrentUserJustify()) { toast('Not authorized'); return; }
  var modal = document.getElementById('wfhModal');
  modal.classList.add('show');
  _wfhBuildTeamTabs();
  _wfhLoadTeam(UI.team || 'HVO');
}

function closeWFHSetup() {
  document.getElementById('wfhModal').classList.remove('show');
}

function _wfhBuildTeamTabs() {
  var container = document.getElementById('wfhTeamTabs');
  container.innerHTML = '';
  var teams = ['Sales', 'HVO', 'CA'];
  teams.forEach(function(t) {
    var btn = document.createElement('button');
    btn.textContent = t;
    btn.dataset.team = t;
    if (t === (_wfhState.team || UI.team || 'HVO')) btn.className = 'active';
    btn.onclick = function() { _wfhLoadTeam(t); };
    container.appendChild(btn);
  });
}

function _wfhLoadTeam(team) {
  _wfhState.team = team;
  _wfhState.selected = null;
  _wfhState.loading = true;

  document.querySelectorAll('#wfhTeamTabs button').forEach(function(b) {
    b.className = b.dataset.team === team ? 'active' : '';
  });

  var list = document.getElementById('wfhPeopleList');
  list.innerHTML = '<div style="padding:20px; text-align:center; color:#999"><span class="spin-sm"></span></div>';
  document.getElementById('wfhFormContent').style.display = 'none';
  document.getElementById('wfhFormEmpty').style.display = '';

  API.getTeamWFH(team).then(function(res) {
    try {
      _wfhState.people = (res && res.people) ? res.people : [];
      _wfhState.teamRules = (res && res.teamRules) ? res.teamRules : [];
      _wfhState.loading = false;
      _wfhRenderPeopleList();
    } catch(e) {
      _wfhState.loading = false;
      console.error('WFH render error:', e);
      list.innerHTML = '<div style="padding:20px; color:#b91c1c; font-size:13px;">Render error: ' + esc(e.message || e) + '</div>';
    }
  }).catch(function(err) {
    _wfhState.loading = false;
    console.error('WFH API error:', err);
    var msg = err && err.message ? err.message : (err && err.code ? err.code : JSON.stringify(err));
    list.innerHTML = '<div style="padding:20px; color:#b91c1c; font-size:13px;">Error: ' + esc(msg) + '</div>';
  });
}

function _wfhDowLabel(n) {
  for (var i = 0; i < _DOW_LABELS.length; i++) { if (_DOW_LABELS[i].n === n) return _DOW_LABELS[i].short; }
  return '?';
}

function _wfhRuleSummary(rule) {
  if (!rule || !rule.days || !rule.days.length) return '—';
  var days = rule.days.map(_wfhDowLabel).join(', ');
  var from = rule.fromISO || 'always';
  var to = rule.toISO || '∞';
  return days + ' · ' + from + ' → ' + to;
}

function _wfhRenderPeopleList() {
  var list = document.getElementById('wfhPeopleList');
  var search = (document.getElementById('wfhSearch').value || '').toLowerCase();
  var html = '';

  var filtered = _wfhState.people.filter(function(p) {
    if (!search) return true;
    return (p.name || '').toLowerCase().indexOf(search) >= 0 || (p.email || '').toLowerCase().indexOf(search) >= 0;
  });

  filtered.forEach(function(p) {
    var hasRules = p.rules && p.rules.length > 0;
    var isActive = _wfhState.selected && _wfhState.selected.email === p.email;
    var daysLabel = '';
    if (hasRules) {
      var lastRule = p.rules[p.rules.length - 1];
      daysLabel = lastRule.days.map(_wfhDowLabel).join(',');
    }
    html += '<div class="wfh-person-item' + (isActive ? ' active' : '') + '" data-email="' + esc(p.email) + '">' +
      '<span class="wfh-dot ' + (hasRules ? 'has-rules' : 'no-rules') + '"></span>' +
      '<span class="wfh-name">' + esc(p.name || p.email) + '</span>' +
      (daysLabel ? '<span class="wfh-days-badge">' + esc(daysLabel) + '</span>' : '') +
      '</div>';
  });

  if (!filtered.length) {
    html = '<div style="padding:20px; text-align:center; color:#999; font-size:13px;">No results</div>';
  }

  list.innerHTML = html;

  list.querySelectorAll('.wfh-person-item').forEach(function(el) {
    el.onclick = function() {
      var email = el.dataset.email;
      var person = _wfhState.people.find(function(p) { return p.email === email; });
      if (person) _wfhSelectPerson(person);
    };
  });
}

function _wfhSelectPerson(person) {
  _wfhState.selected = person;

  document.querySelectorAll('#wfhPeopleList .wfh-person-item').forEach(function(el) {
    el.classList.toggle('active', el.dataset.email === person.email);
  });

  document.getElementById('wfhFormEmpty').style.display = 'none';
  var content = document.getElementById('wfhFormContent');
  content.style.display = '';

  document.getElementById('wfhPersonName').textContent = person.name || person.email;

  var rulesEl = document.getElementById('wfhCurrentRules');
  if (person.rules && person.rules.length) {
    rulesEl.innerHTML = '<strong style="font-size:11px;color:#475569;">Current rules:</strong><br>' +
      person.rules.map(function(r) { return _wfhRuleSummary(r); }).join('<br>');
  } else {
    rulesEl.innerHTML = '<span style="color:#999;">No WFH rules configured</span>';
  }

  var daysContainer = document.getElementById('wfhModalDays');
  daysContainer.innerHTML = '';
  var activeRule = person.rules && person.rules.length ? person.rules[person.rules.length - 1] : null;
  var activeDays = activeRule ? new Set(activeRule.days.map(String)) : new Set();

  _DOW_LABELS.forEach(function(d) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wfh-day-btn' + (activeDays.has(String(d.n)) ? ' selected' : '');
    btn.textContent = d.short;
    btn.dataset.day = d.n;
    btn.onclick = function() { btn.classList.toggle('selected'); };
    daysContainer.appendChild(btn);
  });

  var fromEl = document.getElementById('wfhModalFrom');
  var toEl = document.getElementById('wfhModalTo');
  var noFromEl = document.getElementById('wfhModalNoFrom');
  var noToEl = document.getElementById('wfhModalNoTo');
  var noteEl = document.getElementById('wfhModalNote');

  fromEl.value = (activeRule && activeRule.fromISO) || '';
  toEl.value = (activeRule && activeRule.toISO) || '';
  noFromEl.checked = !(activeRule && activeRule.fromISO);
  noToEl.checked = !(activeRule && activeRule.toISO);
  fromEl.disabled = noFromEl.checked;
  toEl.disabled = noToEl.checked;
  noteEl.value = (activeRule && activeRule.note) || 'WFH';

  noFromEl.onchange = function() { fromEl.disabled = noFromEl.checked; };
  noToEl.onchange = function() { toEl.disabled = noToEl.checked; };

  var saveBtn = document.getElementById('wfhModalSave');
  var clearBtn = document.getElementById('wfhModalClear');

  saveBtn.onclick = function() {
    var days = [];
    daysContainer.querySelectorAll('.wfh-day-btn.selected').forEach(function(b) { days.push(b.dataset.day); });
    if (!days.length) { toast('Pick at least one day'); return; }
    var fromISO = noFromEl.checked ? '' : (fromEl.value || '');
    var toISO = noToEl.checked ? '' : (toEl.value || '');
    var note = (noteEl.value || '').trim() || 'WFH';

    saveBtn.disabled = true;
    clearBtn.disabled = true;
    toast('Saving WFH…');

    API.setWFHRule({
      team: _wfhState.team, email: person.email,
      daysText: days.join(','), fromISO: fromISO, toISO: toISO, note: note
    }).then(function() {
      trackEvent('wfh_saved', { team: _wfhState.team, target: person.email });
      toast('WFH saved for ' + (person.name || person.email));
      saveBtn.disabled = false;
      clearBtn.disabled = false;
      _wfhLoadTeam(_wfhState.team);
      _invalidateViewCaches();
    }).catch(function(err) {
      toast('Error: ' + (err && err.message ? err.message : err));
      saveBtn.disabled = false;
      clearBtn.disabled = false;
    });
  };

  clearBtn.onclick = function() {
    if (!confirm('Clear all WFH rules for ' + (person.name || person.email) + '?')) return;
    saveBtn.disabled = true;
    clearBtn.disabled = true;
    toast('Clearing WFH…');

    API.clearWFHRules({ scope: 'email', email: person.email, team: _wfhState.team }).then(function(info) {
      trackEvent('wfh_cleared', { team: _wfhState.team, target: person.email, removed: info && info.removed ? info.removed : 0 });
      toast('WFH cleared (' + (info && info.removed ? info.removed : 0) + ' removed)');
      saveBtn.disabled = false;
      clearBtn.disabled = false;
      _wfhLoadTeam(_wfhState.team);
      _invalidateViewCaches();
    }).catch(function(err) {
      toast('Error: ' + (err && err.message ? err.message : err));
      saveBtn.disabled = false;
      clearBtn.disabled = false;
    });
  };
}

function _invalidateViewCaches() {
  try { cache.weekBy.clear(); } catch(e) {}
  try { cache.quarterBy.clear(); } catch(e) {}
  try { cache.personBy.clear(); } catch(e) {}
  try { invalidateQuarterCacheForTeam(UI.team); } catch(e) {}
  render();
}

document.getElementById('wfhSearch').addEventListener('input', function() {
  _wfhRenderPeopleList();
});

// ── Activity Log ──

var _alCache = null;

function openActivityLog() {
  if (!UI.isAdmin) { toast('Not authorized'); return; }
  document.getElementById('activityLogModal').classList.add('show');
  loadActivityLog();
}

function closeActivityLog() {
  document.getElementById('activityLogModal').classList.remove('show');
}

function loadActivityLog() {
  var body = document.getElementById('activityLogBody');
  var countEl = document.getElementById('alCount');
  body.innerHTML = '<div style="padding:40px; text-align:center; color:#999"><span class="spin-sm"></span></div>';
  countEl.textContent = '';

  var actionFilter = document.getElementById('alFilterAction').value || '';
  var teamFilter = document.getElementById('alFilterTeam').value || '';

  var params = { limit: 100 };
  if (actionFilter) params.filterAction = actionFilter;
  if (teamFilter) params.filterTeam = teamFilter;

  API.getActivityLog(params).then(function(entries) {
    _alCache = entries;
    countEl.textContent = entries.length + ' entries';
    _alRender(entries);
  }).catch(function(err) {
    body.innerHTML = '<div style="padding:40px; text-align:center; color:#b91c1c;">Error: ' + esc(err && err.message ? err.message : err) + '</div>';
  });
}

function _alActionLabel(action) {
  if (action === 'setFlag') return 'Flag change';
  if (action === 'setOverride') return 'Override set';
  if (action === 'clearOverrides') return 'Override cleared';
  if (action === 'setWFHRule') return 'WFH set';
  if (action === 'clearWFHRules') return 'WFH cleared';
  return action || '—';
}

function _alFormatTs(iso) {
  if (!iso) return '—';
  try {
    var d = new Date(iso);
    if (!isFinite(d.getTime())) return iso;
    return d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  } catch(e) { return iso; }
}

function _alFormatDetail(obj) {
  if (!obj) return '—';
  if (typeof obj === 'string') return esc(obj);
  var parts = [];
  Object.keys(obj).forEach(function(k) {
    var v = obj[k];
    if (v === null || v === undefined) return;
    if (Array.isArray(v)) {
      if (k === 'rules' && v.length) {
        v.forEach(function(rule, i) {
          parts.push('<div style="margin-left:8px;">' + _alFormatDetail(rule) + '</div>');
        });
        return;
      }
      v = v.join(', ');
    } else if (typeof v === 'object') {
      v = JSON.stringify(v);
    }
    parts.push('<b>' + esc(k) + ':</b> ' + esc(v));
  });
  return parts.join(' · ');
}

function _alRender(entries) {
  var body = document.getElementById('activityLogBody');
  if (!entries || !entries.length) {
    body.innerHTML = '<div style="padding:40px; text-align:center; color:#999;">No activity entries found.</div>';
    return;
  }

  var html = '<table class="al-table"><thead><tr>' +
    '<th>When</th><th>Action</th><th>Who</th><th>Target</th><th>Summary</th><th>Details</th>' +
    '</tr></thead><tbody>';

  entries.forEach(function(e, idx) {
    var actionCls = 'al-action al-action-' + (e.action || 'unknown');
    html += '<tr>' +
      '<td class="al-ts">' + esc(_alFormatTs(e.timestamp)) + '</td>' +
      '<td><span class="' + actionCls + '">' + esc(_alActionLabel(e.action)) + '</span></td>' +
      '<td class="al-actor">' + esc(e.actorEmail ? String(e.actorEmail).replace(/@[^@]+$/, '') : '—') + '</td>' +
      '<td>' + esc(e.targetName || e.targetEmail || '—') + '<br><span style="font-size:11px; color:#888;">' + esc(e.team || '') + '</span></td>' +
      '<td class="al-summary">' + esc(e.summary || '—') + '</td>' +
      '<td>';

    if (e.before || e.after) {
      html += '<button class="al-detail-toggle" onclick="this.nextElementSibling.style.display=this.nextElementSibling.style.display===\'none\'?\'block\':\'none\'">show details</button>';
      html += '<div class="al-before-after" style="display:none">';
      if (e.before) html += '<div class="al-before"><b>Before:</b><br>' + _alFormatDetail(e.before) + '</div>';
      if (e.after) html += '<div class="al-after"><b>After:</b><br>' + _alFormatDetail(e.after) + '</div>';
      html += '</div>';
    } else {
      html += '<span style="color:#999; font-size:11px;">—</span>';
    }

    html += '</td></tr>';
  });

  html += '</tbody></table>';
  body.innerHTML = html;
}

document.getElementById('alFilterAction').addEventListener('change', loadActivityLog);
document.getElementById('alFilterTeam').addEventListener('change', loadActivityLog);

// ── Schedules Setup Modal ──

var _schedState = { team: '', people: [], teamRules: [], selected: null, scope: 'person', loading: false };

function openSchedSetup() {
  if (!canCurrentUserJustify()) { toast('Not authorized'); return; }
  document.getElementById('schedModal').classList.add('show');
  _schedBuildTeamTabs();
  _schedLoadTeam(UI.team || 'HVO');
}

function closeSchedSetup() {
  document.getElementById('schedModal').classList.remove('show');
}

function _schedBuildTeamTabs() {
  var container = document.getElementById('schedTeamTabs');
  container.innerHTML = '';
  var teams = ['Sales', 'HVO', 'CA', 'Support'];
  teams.forEach(function(t) {
    var btn = document.createElement('button');
    btn.textContent = t;
    btn.dataset.team = t;
    if (t === (_schedState.team || UI.team || 'HVO')) btn.className = 'active';
    btn.onclick = function() { _schedLoadTeam(t); };
    container.appendChild(btn);
  });
}

function _schedLoadTeam(team) {
  _schedState.team = team;
  _schedState.selected = null;
  _schedState.scope = 'person';
  _schedState.loading = true;

  document.querySelectorAll('#schedTeamTabs button').forEach(function(b) {
    b.className = b.dataset.team === team ? 'active' : '';
  });

  var list = document.getElementById('schedPeopleList');
  list.innerHTML = '<div style="padding:20px; text-align:center; color:#999"><span class="spin-sm"></span></div>';
  document.getElementById('schedFormContent').style.display = 'none';
  document.getElementById('schedFormEmpty').style.display = '';

  API.getTeamSchedules(team).then(function(res) {
    _schedState.people = (res && res.people) ? res.people : [];
    _schedState.teamRules = (res && res.teamRules) ? res.teamRules : [];
    _schedState.loading = false;
    _schedRenderPeopleList();
  }).catch(function(err) {
    _schedState.loading = false;
    list.innerHTML = '<div style="padding:20px; color:#b91c1c; font-size:13px;">Error: ' + esc(err && err.message ? err.message : err) + '</div>';
  });
}

function _schedMinToHHMM(min) {
  var h = Math.floor(min / 60);
  var m = min % 60;
  return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m;
}

function _schedRuleSummary(rule) {
  if (!rule) return '—';
  return _schedMinToHHMM(rule.startMin) + ' + ' + rule.grace + 'min grace (from ' + (rule.fromISO || '—') + ')';
}

function _schedRenderPeopleList() {
  var list = document.getElementById('schedPeopleList');
  var search = (document.getElementById('schedSearch').value || '').toLowerCase();
  var html = '';

  // Team-level entry at the top
  var teamActive = _schedState.scope === 'team' && !_schedState.selected;
  var teamLabel = _schedState.teamRules.length
    ? _schedMinToHHMM(_schedState.teamRules[_schedState.teamRules.length - 1].startMin)
    : '08:00';
  html += '<div class="wfh-person-item' + (teamActive ? ' active' : '') + '" data-email="__TEAM__" style="background:' + (teamActive ? '#f0f4ff' : '#f8fafc') + '; border-bottom:1px solid var(--border);">' +
    '<span class="wfh-dot" style="background:#6366f1;"></span>' +
    '<span class="wfh-name" style="font-weight:700;">Team default</span>' +
    '<span class="wfh-days-badge">' + esc(teamLabel) + '</span>' +
    '</div>';

  var filtered = _schedState.people.filter(function(p) {
    if (!search) return true;
    return (p.name || '').toLowerCase().indexOf(search) >= 0 || (p.email || '').toLowerCase().indexOf(search) >= 0;
  });

  filtered.forEach(function(p) {
    var hasRules = p.rules && p.rules.length > 0;
    var isActive = _schedState.selected && _schedState.selected.email === p.email;
    var badge = '';
    if (hasRules) {
      var last = p.rules[p.rules.length - 1];
      badge = _schedMinToHHMM(last.startMin) + '+' + last.grace;
    }
    html += '<div class="wfh-person-item' + (isActive ? ' active' : '') + '" data-email="' + esc(p.email) + '">' +
      '<span class="wfh-dot ' + (hasRules ? 'has-rules' : 'no-rules') + '"></span>' +
      '<span class="wfh-name">' + esc(p.name || p.email) + '</span>' +
      (badge ? '<span class="wfh-days-badge">' + esc(badge) + '</span>' : '') +
      '</div>';
  });

  if (!filtered.length && !_schedState.people.length) {
    html += '<div style="padding:20px; text-align:center; color:#999; font-size:13px;">No results</div>';
  }

  list.innerHTML = html;

  list.querySelectorAll('.wfh-person-item').forEach(function(el) {
    el.onclick = function() {
      var email = el.dataset.email;
      if (email === '__TEAM__') {
        _schedSelectTeam();
      } else {
        var person = _schedState.people.find(function(p) { return p.email === email; });
        if (person) _schedSelectPerson(person);
      }
    };
  });
}

function _schedSelectTeam() {
  _schedState.selected = null;
  _schedState.scope = 'team';

  document.querySelectorAll('#schedPeopleList .wfh-person-item').forEach(function(el) {
    el.classList.toggle('active', el.dataset.email === '__TEAM__');
  });

  document.getElementById('schedFormEmpty').style.display = 'none';
  var content = document.getElementById('schedFormContent');
  content.style.display = '';

  document.getElementById('schedPersonName').textContent = _schedState.team + ' — Team default';

  var rulesEl = document.getElementById('schedCurrentRules');
  if (_schedState.teamRules.length) {
    rulesEl.innerHTML = '<strong style="font-size:11px;color:#475569;">Current team schedule:</strong><br>' +
      _schedState.teamRules.map(function(r) { return esc(_schedRuleSummary(r)); }).join('<br>');
  } else {
    rulesEl.innerHTML = '<span style="color:#999;">Using global default (08:00 + 1 min grace)</span>';
  }

  var lastRule = _schedState.teamRules.length ? _schedState.teamRules[_schedState.teamRules.length - 1] : null;
  document.getElementById('schedStartTime').value = lastRule ? _schedMinToHHMM(lastRule.startMin) : '08:00';
  document.getElementById('schedGrace').value = lastRule ? lastRule.grace : 1;
  document.getElementById('schedFrom').value = lastRule ? lastRule.fromISO : '';

  document.getElementById('schedClearBtn').style.display = 'none';

  _schedUpdatePreview();
  _schedBindSave();
}

function _schedSelectPerson(person) {
  _schedState.selected = person;
  _schedState.scope = 'person';

  document.querySelectorAll('#schedPeopleList .wfh-person-item').forEach(function(el) {
    el.classList.toggle('active', el.dataset.email === person.email);
  });

  document.getElementById('schedFormEmpty').style.display = 'none';
  var content = document.getElementById('schedFormContent');
  content.style.display = '';

  document.getElementById('schedPersonName').textContent = person.name || person.email;

  var rulesEl = document.getElementById('schedCurrentRules');
  if (person.rules && person.rules.length) {
    rulesEl.innerHTML = '<strong style="font-size:11px;color:#475569;">Personal schedule:</strong><br>' +
      person.rules.map(function(r) { return esc(_schedRuleSummary(r)); }).join('<br>');
  } else {
    var teamFallback = _schedState.teamRules.length
      ? _schedRuleSummary(_schedState.teamRules[_schedState.teamRules.length - 1])
      : '08:00 + 1min (global default)';
    rulesEl.innerHTML = '<span style="color:#999;">Using team default: ' + esc(teamFallback) + '</span>';
  }

  var lastRule = (person.rules && person.rules.length) ? person.rules[person.rules.length - 1] : null;
  var teamRule = _schedState.teamRules.length ? _schedState.teamRules[_schedState.teamRules.length - 1] : null;
  var displayRule = lastRule || teamRule;
  document.getElementById('schedStartTime').value = displayRule ? _schedMinToHHMM(displayRule.startMin) : '08:00';
  document.getElementById('schedGrace').value = displayRule ? displayRule.grace : 1;
  document.getElementById('schedFrom').value = (lastRule && lastRule.fromISO) ? lastRule.fromISO : '';

  document.getElementById('schedClearBtn').style.display = (person.rules && person.rules.length) ? '' : 'none';

  _schedUpdatePreview();
  _schedBindSave();
}

function _schedUpdatePreview() {
  var time = document.getElementById('schedStartTime').value || '08:00';
  var grace = parseInt(document.getElementById('schedGrace').value) || 0;
  var parts = time.split(':').map(Number);
  var totalMin = parts[0] * 60 + parts[1] + grace;
  var thrH = Math.floor(totalMin / 60);
  var thrM = totalMin % 60;
  var thrLabel = (thrH < 10 ? '0' : '') + thrH + ':' + (thrM < 10 ? '0' : '') + thrM;
  document.getElementById('schedThresholdPreview').textContent = 'Late threshold: ' + thrLabel + ' (start ' + time + ' + ' + grace + ' min grace)';
}

function _schedBindSave() {
  var saveBtn = document.getElementById('schedSaveBtn');
  var clearBtn = document.getElementById('schedClearBtn');

  document.getElementById('schedStartTime').onchange = _schedUpdatePreview;
  document.getElementById('schedGrace').onchange = _schedUpdatePreview;
  document.getElementById('schedGrace').oninput = _schedUpdatePreview;

  saveBtn.onclick = function() {
    var startHHMM = document.getElementById('schedStartTime').value;
    var grace = parseInt(document.getElementById('schedGrace').value);
    var fromISO = document.getElementById('schedFrom').value || '';
    if (!startHHMM) { toast('Enter a start time'); return; }
    if (!fromISO) { toast('Enter an effective-from date'); return; }
    if (isNaN(grace) || grace < 0) { toast('Grace must be >= 0'); return; }

    saveBtn.disabled = true;
    clearBtn.disabled = true;
    toast('Saving schedule…');

    var params = {
      scope: _schedState.scope,
      team: _schedState.team,
      startTimeHHMM: startHHMM,
      graceMinutes: grace,
      effectiveFromISO: fromISO
    };
    if (_schedState.scope === 'person' && _schedState.selected) {
      params.email = _schedState.selected.email;
    }

    API.setSchedule(params).then(function() {
      var label = _schedState.scope === 'team' ? _schedState.team + ' team' : (_schedState.selected ? (_schedState.selected.name || _schedState.selected.email) : '');
      toast('Schedule saved for ' + label);
      saveBtn.disabled = false;
      clearBtn.disabled = false;
      _schedLoadTeam(_schedState.team);
      _invalidateViewCaches();
    }).catch(function(err) {
      toast('Error: ' + (err && err.message ? err.message : err));
      saveBtn.disabled = false;
      clearBtn.disabled = false;
    });
  };

  clearBtn.onclick = function() {
    if (!_schedState.selected) return;
    if (!confirm('Reset schedule for ' + (_schedState.selected.name || _schedState.selected.email) + ' to team default?')) return;

    saveBtn.disabled = true;
    clearBtn.disabled = true;
    toast('Clearing personal schedule…');

    API.clearSchedule({ email: _schedState.selected.email }).then(function(res) {
      toast('Schedule cleared (' + (res && res.removed ? res.removed : 0) + ' removed)');
      saveBtn.disabled = false;
      clearBtn.disabled = false;
      _schedLoadTeam(_schedState.team);
      _invalidateViewCaches();
    }).catch(function(err) {
      toast('Error: ' + (err && err.message ? err.message : err));
      saveBtn.disabled = false;
      clearBtn.disabled = false;
    });
  };
}

document.getElementById('schedSearch').addEventListener('input', function() {
  _schedRenderPeopleList();
});

// ── Overrides Setup Modal ──

var _ovPeopleCache = new Map();

function fillRKOFebruary() {
  var datesEl = document.getElementById('ovDates');
  if (!datesEl) return;
  datesEl.value = '2026-02-11\n2026-02-12\n2026-02-13';
  var statusEl = document.getElementById('ovStatus');
  if (statusEl) statusEl.value = 'RKO';
  var scopeEl = document.getElementById('ovScope');
  if (scopeEl) scopeEl.value = 'team';
  document.querySelectorAll('#ovTeams input[type=checkbox]').forEach(function(el) {
    el.checked = el.value === 'Sales' || el.value === 'HVO' || el.value === 'CA';
  });
  _ovToggleScope();
}

function openOverrideSetup() {
  if (!canCurrentUserManageOverrides()) { toast('Not authorized'); return; }
  document.getElementById('overrideModal').classList.add('show');
  _ovBuildTeamChecks();
  _ovBindOverrideActions();
  _ovToggleScope();
  _ovLoadPeople(document.getElementById('ovPersonTeam').value || UI.team || 'HVO');
}

function closeOverrideSetup() {
  document.getElementById('overrideModal').classList.remove('show');
}

function _ovBuildTeamChecks() {
  var wrap = document.getElementById('ovTeams');
  if (!wrap) return;
  var teams = ['Sales', 'HVO', 'CA', 'Support'];
  wrap.innerHTML = '';
  teams.forEach(function(team) {
    var label = document.createElement('label');
    label.className = 'ov-team-check';
    var input = document.createElement('input');
    input.type = 'checkbox';
    input.value = team;
    input.checked = (team === UI.team);
    label.appendChild(input);
    label.appendChild(document.createTextNode(team));
    wrap.appendChild(label);
  });
}

function _ovSelectedTeams() {
  var teams = [];
  document.querySelectorAll('#ovTeams input[type=checkbox]:checked').forEach(function(el) {
    teams.push(el.value);
  });
  return teams;
}

function _ovToggleScope() {
  var scope = (document.getElementById('ovScope').value || 'team').toLowerCase();
  var teamsWrap = document.getElementById('ovTeamsWrap');
  var personWrap = document.getElementById('ovPersonWrap');
  if (teamsWrap) teamsWrap.style.display = (scope === 'team') ? '' : 'none';
  if (personWrap) personWrap.style.display = (scope === 'person') ? '' : 'none';
}

function _ovSetResult(msg, isError) {
  var node = document.getElementById('ovResult');
  if (!node) return;
  node.textContent = msg || 'No changes yet.';
  node.style.color = isError ? '#b91c1c' : '#334155';
}

function _ovValidISO(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  var d = new Date(s + 'T12:00:00Z');
  if (!isFinite(d.getTime())) return false;
  return d.toISOString().slice(0, 10) === s;
}

function _ovParseDateList(raw) {
  var input = String(raw || '');
  var matches = input.match(/\d{4}-\d{2}-\d{2}/g) || [];
  var out = [];
  var seen = {};
  matches.forEach(function(dateISO) {
    if (seen[dateISO]) return;
    if (!_ovValidISO(dateISO)) return;
    seen[dateISO] = true;
    out.push(dateISO);
  });
  return out;
}

function _ovLoadPeople(team) {
  var personSel = document.getElementById('ovPerson');
  if (!personSel) return Promise.resolve([]);
  if (!team) { personSel.innerHTML = '<option value="">No team selected</option>'; return Promise.resolve([]); }

  if (_ovPeopleCache.has(team)) {
    return Promise.resolve(_ovPeopleCache.get(team)).then(function(list) {
      _ovRenderPeople(list);
      return list;
    });
  }

  personSel.innerHTML = '<option value="">Loading…</option>';
  return API.getTeamRoster(team).then(function(list) {
    var people = Array.isArray(list) ? list.slice() : [];
    people.sort(function(a, b) {
      var an = (a.name || a.email || '').toLowerCase();
      var bn = (b.name || b.email || '').toLowerCase();
      return an.localeCompare(bn);
    });
    _ovPeopleCache.set(team, people);
    _ovRenderPeople(people);
    return people;
  }).catch(function(err) {
    personSel.innerHTML = '<option value="">Error loading people</option>';
    _ovSetResult('Error loading roster: ' + (err && err.message ? err.message : err), true);
    return [];
  });
}

function _ovRenderPeople(list) {
  var personSel = document.getElementById('ovPerson');
  if (!personSel) return;
  var people = Array.isArray(list) ? list : [];
  if (!people.length) {
    personSel.innerHTML = '<option value="">No people found</option>';
    return;
  }
  personSel.innerHTML = people.map(function(p) {
    var email = p.email || '';
    var name = p.name || email;
    return '<option value="' + esc(email) + '">' + esc(name + ' (' + email + ')') + '</option>';
  }).join('');
}

function _ovBuildTargets(scope, dateISOs, status) {
  var tasks = [];
  if (scope === 'global') {
    dateISOs.forEach(function(dateISO) {
      tasks.push(function() { return API.setOverride({ scope: 'global', dateISO: dateISO, status: status }); });
    });
    return tasks;
  }

  if (scope === 'team') {
    var teams = _ovSelectedTeams();
    if (!teams.length) throw new Error('Select at least one team');
    teams.forEach(function(team) {
      dateISOs.forEach(function(dateISO) {
        tasks.push(function() { return API.setOverride({ scope: 'team', team: team, dateISO: dateISO, status: status }); });
      });
    });
    return tasks;
  }

  var personTeam = document.getElementById('ovPersonTeam').value || '';
  var email = document.getElementById('ovPerson').value || '';
  if (!personTeam) throw new Error('Select a team');
  if (!email) throw new Error('Select a person');
  dateISOs.forEach(function(dateISO) {
    tasks.push(function() { return API.setOverride({ scope: 'person', team: personTeam, email: email, dateISO: dateISO, status: status }); });
  });
  return tasks;
}

function _ovBuildClearTasks(scope, dateISOs) {
  var tasks = [];
  if (scope === 'global') {
    tasks.push(function() { return API.clearOverrides({ scope: 'global', dateISOs: dateISOs }); });
    return tasks;
  }
  if (scope === 'team') {
    var teams = _ovSelectedTeams();
    if (!teams.length) throw new Error('Select at least one team');
    teams.forEach(function(team) {
      tasks.push(function() { return API.clearOverrides({ scope: 'team', team: team, dateISOs: dateISOs }); });
    });
    return tasks;
  }
  var personTeam = document.getElementById('ovPersonTeam').value || '';
  var email = document.getElementById('ovPerson').value || '';
  if (!personTeam) throw new Error('Select a team');
  if (!email) throw new Error('Select a person');
  tasks.push(function() { return API.clearOverrides({ scope: 'person', team: personTeam, email: email, dateISOs: dateISOs }); });
  return tasks;
}

function _runSerial(tasks) {
  var out = [];
  return tasks.reduce(function(p, task) {
    return p.then(function() {
      return task().then(function(res) {
        out.push(res);
      });
    });
  }, Promise.resolve()).then(function() { return out; });
}

function _ovBindOverrideActions() {
  var scopeSel = document.getElementById('ovScope');
  var teamSel = document.getElementById('ovPersonTeam');
  var saveBtn = document.getElementById('ovSaveBtn');
  var clearBtn = document.getElementById('ovClearBtn');
  var datesEl = document.getElementById('ovDates');
  var statusEl = document.getElementById('ovStatus');

  scopeSel.onchange = _ovToggleScope;
  teamSel.onchange = function() { _ovLoadPeople(teamSel.value || ''); };

  saveBtn.onclick = function() {
    var scope = (scopeSel.value || 'team').toLowerCase();
    var status = String(statusEl.value || '').trim();
    var dateISOs = _ovParseDateList(datesEl.value || '');
    if (!status) { _ovSetResult('Status/Flag is required.', true); return; }
    if (!dateISOs.length) { _ovSetResult('Add at least one valid date (YYYY-MM-DD).', true); return; }

    var tasks;
    try {
      tasks = _ovBuildTargets(scope, dateISOs, status);
    } catch (err) {
      _ovSetResult(err.message || String(err), true);
      return;
    }

    saveBtn.disabled = true;
    clearBtn.disabled = true;
    toast('Saving overrides…');

    _runSerial(tasks).then(function() {
      _ovSetResult('Saved ' + tasks.length + ' override(s).', false);
      toast('Overrides saved');
      trackEvent('override_saved', { scope: scope, count: tasks.length });
      _invalidateViewCaches();
      saveBtn.disabled = false;
      clearBtn.disabled = false;
    }).catch(function(err) {
      _ovSetResult('Error saving overrides: ' + (err && err.message ? err.message : err), true);
      toast('Error saving overrides');
      saveBtn.disabled = false;
      clearBtn.disabled = false;
    });
  };

  clearBtn.onclick = function() {
    var scope = (scopeSel.value || 'team').toLowerCase();
    var dateISOs = _ovParseDateList(datesEl.value || '');
    if (!dateISOs.length) { _ovSetResult('Add at least one valid date to clear.', true); return; }

    var tasks;
    try {
      tasks = _ovBuildClearTasks(scope, dateISOs);
    } catch (err) {
      _ovSetResult(err.message || String(err), true);
      return;
    }

    saveBtn.disabled = true;
    clearBtn.disabled = true;
    toast('Clearing overrides…');

    _runSerial(tasks).then(function(results) {
      var removed = results.reduce(function(sum, r) { return sum + (r && r.removed ? r.removed : 0); }, 0);
      _ovSetResult('Cleared ' + removed + ' override(s).', false);
      toast('Overrides cleared');
      trackEvent('override_cleared', { scope: scope, count: removed });
      _invalidateViewCaches();
      saveBtn.disabled = false;
      clearBtn.disabled = false;
    }).catch(function(err) {
      _ovSetResult('Error clearing overrides: ' + (err && err.message ? err.message : err), true);
      toast('Error clearing overrides');
      saveBtn.disabled = false;
      clearBtn.disabled = false;
    });
  };
}

// ── Dashboard ──

function renderDashboard(data) {
  var container = document.getElementById('dashboardView');
  if (!container) return;
  var goal = data.goal || 95;
  var teams = data.teams || [];
  var week = data.thisWeek || {};
  var attention = data.needsAttention || [];

  function pctClass(v) {
    if (v == null) return '';
    if (v >= goal) return 'dash-pct-good';
    if (v >= goal - 10) return 'dash-pct-warn';
    return 'dash-pct-bad';
  }

  function trendHTML(t) {
    if (t.trend === 'improving') return '<span class="dash-trend dash-trend-improving">\u2193 Improving</span>';
    if (t.trend === 'declining') return '<span class="dash-trend dash-trend-declining">\u2191 More issues</span>';
    return '<span class="dash-trend dash-trend-flat">\u2192 Stable</span>';
  }

  function barColor(v) {
    if (v == null) return '#e5e7eb';
    if (v >= goal) return '#22c55e';
    if (v >= goal - 10) return '#f59e0b';
    return '#ef4444';
  }

  var totalLate = 0, totalAbsent = 0;
  teams.forEach(function(t) { totalLate += t.weekLate; totalAbsent += t.weekAbsent; });

  summary.textContent = 'Dashboard \u00b7 ' + (data.quarter || '') + ' \u00b7 This week: ' + totalLate + ' late, ' + totalAbsent + ' absent \u00b7 Goal: ' + goal + '%';

  var html = '<div class="dash-cards">';
  teams.forEach(function(t) {
    var pct = t.attendance_pct;
    var barW = pct != null ? Math.min(100, Math.max(0, pct)) : 0;
    html += '<div class="dash-card">' +
      '<div class="dash-card-team">' + esc(t.team) + '</div>' +
      '<div class="dash-card-pct ' + pctClass(pct) + '">' + (pct != null ? pct.toFixed(1) + '%' : '\u2014') + '</div>' +
      '<div class="dash-card-label">Attendance \u00b7 ' + esc(t.quarter) + '</div>' +
      '<div class="dash-bar"><div class="dash-bar-fill" style="width:' + barW + '%;background:' + barColor(pct) + '"></div></div>' +
      '<div class="dash-week-stats">' +
        '<span class="dash-week-stat">' + t.weekLate + ' late</span>' +
        '<span class="dash-week-stat">' + t.weekAbsent + ' absent</span>' +
      '</div>' +
      trendHTML(t) +
    '</div>';
  });
  html += '</div>';

  if (attention.length) {
    html += '<div class="dash-section"><h3>Needs Attention</h3>' +
      '<table class="dash-att-table"><thead><tr><th>Name</th><th>Team</th><th>Late</th><th>Absent</th><th>Total %</th></tr></thead><tbody>';
    attention.forEach(function(p) {
      html += '<tr><td>' + esc(p.name || p.email) + '</td><td>' + esc(p.team) + '</td>' +
        '<td>' + (p.late || 0) + '</td><td>' + (p.absent || 0) + '</td>' +
        '<td class="' + pctClass(p.total_pct) + '">' + (p.total_pct != null ? p.total_pct.toFixed(1) + '%' : '\u2014') + '</td></tr>';
    });
    html += '</tbody></table></div>';
  }

  container.innerHTML = html;
}

// ── CSV Export ──

function csvEscape(val) {
  var s = String(val == null ? '' : val);
  if (s.indexOf(',') >= 0 || s.indexOf('"') >= 0 || s.indexOf('\n') >= 0) {
    return '"' + s.replace(/"/g, '""') + '"';
  }
  return s;
}

function downloadCSV(filename, headers, rows) {
  var lines = [headers.map(csvEscape).join(',')];
  rows.forEach(function(row) {
    lines.push(row.map(csvEscape).join(','));
  });
  var blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  var url = URL.createObjectURL(blob);
  var a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportCurrentViewCSV() {
  if (UI.mode === 'week') return exportWeekCSV();
  if (UI.mode === 'person') return exportPersonCSV();
  if (UI.mode === 'quarter') return exportQuarterCSV();
}

function exportWeekCSV() {
  var wk = UI.weekISO || weekSel.value || '';
  var res = cache.weekBy.get(wk);
  if (!res || !res.teams || !res.teams[UI.team]) { toast('No data to export'); return; }
  var all = res.teams[UI.team];
  var rows = all.map(function(r) {
    var badge = getStatusBadgeInfo(r.status, r.flag, r.note);
    return [r.date || '', r.name || '', r.email || '', badge.text, r.arrival || '', normalizeFlagValue(r.flag)];
  });
  downloadCSV('week_' + UI.team + '_' + wk + '.csv', ['Date', 'Name', 'Email', 'Status', 'Time', 'Flag'], rows);
  toast('CSV exported');
}

function exportPersonCSV() {
  var teamKey = String(UI.team || '').toUpperCase();
  var personKey = String(UI.personKey || '').toLowerCase();
  var cached = cache.personBy.get(teamKey + '||' + personKey);
  if (!cached || !cached.rows) { toast('No data to export'); return; }
  var viewRows = cached.rows;
  if (UI.month) { viewRows = viewRows.filter(function(r) { return r.date && r.date.substring(0, 7) === UI.month; }); }
  var rows = viewRows.map(function(r) {
    var badge = getStatusBadgeInfo(r.status, r.flag, r.note);
    return [r.date || '', badge.text, r.arrival || '', normalizeFlagValue(r.flag)];
  });
  var name = (cached.person && cached.person.name) || personKey;
  var suffix = UI.month ? '_' + UI.month : '_all';
  downloadCSV('person_' + name.replace(/\s+/g, '_') + suffix + '.csv', ['Date', 'Status', 'Time', 'Flag'], rows);
  toast('CSV exported');
}

function exportQuarterCSV() {
  var K = String(UI.team || '').toUpperCase() + '||' + String(UI.quarterISO || '');
  var res = cache.quarterBy.get(K);
  if (!res || !res.people) { toast('No data to export'); return; }
  var rows = res.people.map(function(p) {
    return [p.name || '', p.email || '', p.expected || 0, p.present || 0, p.ontime || 0, p.late || 0, p.absent || 0, fmtPct(p.attendance_pct), fmtPct(p.compliance_pct), fmtPct(p.total_pct)];
  });
  downloadCSV('quarter_' + UI.team + '_' + (UI.quarterISO || '') + '.csv',
    ['Name', 'Email', 'Expected', 'Present', 'On Time', 'Late', 'Absent', 'Attendance %', 'Compliance %', 'Total %'], rows);
  toast('CSV exported');
}
