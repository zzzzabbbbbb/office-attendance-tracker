'use strict';

var _apiFn = fbFunctions.httpsCallable('api');

function _call(action, data) {
  var payload = Object.assign({ action: action }, data || {});
  return _apiFn(payload).then(function(r) { return r.data; });
}

var API = {
  // ── Read ──
  getInitialPayload: function()                      { return _call('getInitialPayload'); },
  getWeekData:       function(startISO)              { return _call('getWeekData', { startISO: startISO }); },
  getTeamRoster:     function(team)                  { return _call('getTeamRoster', { team: team }); },
  getPersonAll:      function(team, key)             { return _call('getPersonAll', { team: team, key: key }); },
  getPersonBootstrap:function(team, key)             { return _call('getPersonBootstrap', { team: team, key: key }); },
  getQuarterList:    function()                      { return _call('getQuarterList'); },
  getPersonQuarterly:function(team, key)             { return _call('getPersonQuarterly', { team: team, key: key }); },
  getQuarterSummary: function(team, quarterStartISO) { return _call('getQuarterSummary', { team: team, quarterStartISO: quarterStartISO }); },
  getQuarterBootstrap:function(team, quarterStartISO){ return _call('getQuarterBootstrap', { team: team, quarterStartISO: quarterStartISO }); },
  canViewerJustify:  function()                      { return _call('canViewerJustify'); },
  getTeamWFH:        function(team)                  { return _call('getTeamWFH', { team: team }); },

  // ── Write ──
  setFlagWithAudit: function(params) { return _call('setFlagWithAudit', params); },
  setWFHRule:       function(params) { return _call('setWFHRule', params); },
  clearWFHRules:    function(params) { return _call('clearWFHRules', params); },

  // ── PDF (stays in GAS via HTTP) ──
  generatePersonReport: function(team, key, month) {
    if (GAS_PDF_URL.indexOf('YOUR_DEPLOYMENT_ID') >= 0) {
      return Promise.reject(new Error('PDF generation not configured. Update GAS_PDF_URL in firebase-init.js'));
    }
    return fetch(GAS_PDF_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'generatePersonReport', team: team, key: key, month: month })
    }).then(function(r) { return r.json(); });
  },
  generateQuarterReport: function(team, quarterISO) {
    if (GAS_PDF_URL.indexOf('YOUR_DEPLOYMENT_ID') >= 0) {
      return Promise.reject(new Error('PDF generation not configured. Update GAS_PDF_URL in firebase-init.js'));
    }
    return fetch(GAS_PDF_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'generateQuarterReport', team: team, quarterISO: quarterISO })
    }).then(function(r) { return r.json(); });
  }
};
