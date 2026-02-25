'use strict';

const admin = require('firebase-admin');
admin.initializeApp();

const { api } = require('./src/api/router');

exports.api = api;
