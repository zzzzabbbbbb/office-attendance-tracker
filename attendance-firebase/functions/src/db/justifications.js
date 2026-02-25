'use strict';

const admin = require('firebase-admin');
const { COL_JUSTIFICATIONS, COL_JUST_LOG } = require('../config');
const { personKey_, iso_, safeFromISO_, isoDateTime_, dateOnly_ } = require('../compute/utils');
const { cached, invalidate } = require('./cache');

const db = () => admin.firestore();

function readJustifications() {
  return cached('justifications', _readJustificationsUncached);
}

async function _readJustificationsUncached() {
  const map = new Map();
  const snap = await db().collection(COL_JUSTIFICATIONS).get();

  snap.forEach(doc => {
    const d = doc.data();
    // The doc ID IS the key: "TEAM||personKey||dateISO"
    const key = doc.id;
    if (!key || !d.flag || d.flag === 'none') return;

    map.set(key, {
      flag: d.flag || 'none',
      note: d.note || '',
      actorEmail: d.actorEmail || '',
      updatedAtISO: d.updatedAt || '',
    });
  });

  return map;
}

/**
 * Normalize a flag input value to 'justified' | 'bad' | 'none'.
 */
function normalizeFlagInput(flag) {
  const raw = String(flag || '').trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (raw === 'justificado' || raw === 'justified') return 'justified';
  if (['bad', 'bad data', 'maladata', 'mala data', 'mala'].includes(raw)) return 'bad';
  if (raw === 'sin marcador' || raw === '') return 'none';
  return raw || 'none';
}

/**
 * Resolve a justification value into a normalized info object.
 */
function resolveFlagInfo(value) {
  if (!value) {
    return { flag: 'none', note: '', actorEmail: '', updatedAtISO: '' };
  }
  if (typeof value === 'string') {
    return { flag: normalizeFlagInput(value), note: '', actorEmail: '', updatedAtISO: '' };
  }
  return {
    flag: normalizeFlagInput(value.flag) || 'none',
    note: value.note != null ? String(value.note).trim() : '',
    actorEmail: value.actorEmail != null ? String(value.actorEmail).trim() : '',
    updatedAtISO: value.updatedAtISO != null ? String(value.updatedAtISO).trim() : '',
  };
}

/**
 * Set a justification flag with audit logging.
 * Uses a Firestore transaction for atomicity (replaces LockService).
 */
async function setFlagWithAudit({
  team, email, name, dateISO, flag, actorEmail, clientTime, context, note, expectedVersion,
}) {
  const tUp = String(team || '').toUpperCase();
  const pKey = personKey_(name, email);
  const docId = `${tUp}||${pKey}||${dateISO}`;

  const d = safeFromISO_(dateISO);
  if (!d) throw new Error('Fecha invalida: ' + dateISO);

  const today = dateOnly_(new Date());
  const anchor = safeFromISO_('2025-02-01') || today;
  if (d.getTime() < anchor.getTime() || d.getTime() > today.getTime()) {
    throw new Error('Fecha fuera de rango permitido: ' + dateISO);
  }

  const norm = normalizeFlagInput(flag);
  const noteToStore = norm === 'justified' ? String(note || '').trim().slice(0, 500) : '';
  const timestamp = new Date();
  const updatedAtISO = timestamp.toISOString();

  const justRef = db().collection(COL_JUSTIFICATIONS).doc(docId);

  const result = await db().runTransaction(async (tx) => {
    const doc = await tx.get(justRef);
    let oldFlag = 'none';

    if (doc.exists) {
      const data = doc.data();
      oldFlag = data.flag || 'none';

      // Optimistic concurrency check
      if (expectedVersion) {
        const currentVersion = data.updatedAt || '';
        if (currentVersion && expectedVersion !== currentVersion) {
          throw new Error('This record was modified by another user. Refresh and try again.');
        }
      }
    }

    // Write justification
    tx.set(justRef, {
      dateISO,
      team: tUp,
      email: String(email || '').toLowerCase(),
      name: name || '',
      flag: norm,
      note: noteToStore,
      actorEmail: actorEmail || '',
      updatedAt: updatedAtISO,
    });

    // Write audit log
    tx.create(db().collection(COL_JUST_LOG).doc(), {
      timestamp: updatedAtISO,
      actorEmail: actorEmail || '',
      team: tUp,
      email: String(email || '').toLowerCase(),
      name: name || '',
      dateISO,
      oldFlag,
      newFlag: norm,
      clientTime: clientTime || '',
      context: context || '',
      note: noteToStore,
      updatedAtISO,
    });

    return { oldFlag, newFlag: norm, newVersion: updatedAtISO };
  });

  invalidate('justifications');
  return { success: true, ...result, actorEmail };
}

module.exports = {
  readJustifications,
  normalizeFlagInput,
  resolveFlagInfo,
  setFlagWithAudit,
};
