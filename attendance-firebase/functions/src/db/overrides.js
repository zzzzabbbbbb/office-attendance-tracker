'use strict';

const admin = require('firebase-admin');
const { COL_OVERRIDES } = require('../config');
const { cached } = require('./cache');

const db = () => admin.firestore();

function readOverrides() {
  return cached('overrides', _readOverridesUncached);
}

async function _readOverridesUncached() {
  const maps = {
    global: new Map(),
    byTeam: new Map(),
    byPerson: new Map(),
  };

  const snap = await db().collection(COL_OVERRIDES).get();

  snap.forEach(doc => {
    const d = doc.data();
    const dateISO = d.dateISO;
    const status = d.status;
    if (!dateISO || !status) return;

    if (d.scope === 'person' && d.email) {
      const pk = String(d.email).toLowerCase();
      if (!maps.byPerson.has(dateISO)) maps.byPerson.set(dateISO, new Map());
      maps.byPerson.get(dateISO).set(pk, status);
    } else if (d.scope === 'team' && d.team) {
      const tUp = String(d.team).toUpperCase();
      if (!maps.byTeam.has(dateISO)) maps.byTeam.set(dateISO, new Map());
      maps.byTeam.get(dateISO).set(tUp, status);
    } else {
      maps.global.set(dateISO, status);
    }
  });

  return maps;
}

module.exports = { readOverrides };
