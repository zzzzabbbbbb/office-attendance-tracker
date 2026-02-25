'use strict';

// FIREBASE_CONFIG and GAS_PDF_URL are loaded from firebase-config.js
// (which is gitignored). See firebase-config.example.js for the template.

if (typeof FIREBASE_CONFIG === 'undefined') {
  document.body.innerHTML = '<h2 style="color:red;padding:2em">Missing firebase-config.js — copy firebase-config.example.js and fill in your values.</h2>';
  throw new Error('firebase-config.js not loaded');
}

if (typeof GAS_PDF_URL !== 'undefined' && GAS_PDF_URL.indexOf('YOUR_DEPLOYMENT_ID') >= 0) {
  console.warn('GAS_PDF_URL not configured — PDF generation will not work. Update firebase-config.js with your GAS web app URL.');
}

firebase.initializeApp(FIREBASE_CONFIG);

var fbAuth      = firebase.auth();
var fbFunctions = firebase.functions();
var googleProvider = new firebase.auth.GoogleAuthProvider();
googleProvider.setCustomParameters({ hd: 'yourcompany.com', prompt: 'select_account' });

// Auth state management
var AuthState = { ready: false, user: null, onReady: null };

function onFirebaseAuthReady(callback) {
  if (AuthState.ready) { callback(AuthState.user); return; }
  AuthState.onReady = callback;
}

fbAuth.onAuthStateChanged(function(user) {
  if (user) {
    AuthState.ready = true;
    AuthState.user  = user;
    document.getElementById('authGate').style.display = 'none';
    document.getElementById('appRoot').style.display  = '';
    if (AuthState.onReady) AuthState.onReady(user);
  } else {
    AuthState.ready = false;
    AuthState.user  = null;
    document.getElementById('authGate').style.display = '';
    document.getElementById('appRoot').style.display  = 'none';
  }
});

function signIn() {
  fbAuth.signInWithPopup(googleProvider).catch(function(err) {
    console.error('Auth error:', err);
    var msg = err.message || String(err);
    if (err.code === 'auth/unauthorized-domain') {
      msg = 'This domain is not authorized. Add it in Firebase Console → Authentication → Settings → Authorized domains.';
    }
    alert('Sign-in failed: ' + msg);
  });
}
