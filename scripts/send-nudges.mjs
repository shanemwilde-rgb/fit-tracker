// Sends Fit Tracker nudges through Firebase Cloud Messaging.
// No Cloud Functions and no paid plan. GitHub Actions supplies the service account.
// Times are America/Denver. Each nudge is sent at most once per day.

const PROJECT_ID = 'shane-fitness-c1e81';
const SITE = 'https://shanemwilde-rgb.github.io/fit-tracker/';
const WINDOW_MIN = 20;
const MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'];
const PLAN_KEYS = ['rest', 'mon', 'tue', 'wed', 'thu', 'fri'];

function b64url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function denverParts(now) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    weekday: 'short'
  }).formatToParts(now);
  const grab = type => {
    for (const p of parts) if (p.type === type) return p.value;
    return '';
  };
  const date = grab('year') + '-' + grab('month') + '-' + grab('day');
  const minutes = Number(grab('hour')) * 60 + Number(grab('minute'));
  return { date, minutes };
}

function shiftDate(ymd, delta) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  if (!m) return '';
  const dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  dt.setUTCDate(dt.getUTCDate() + delta);
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const da = String(dt.getUTCDate()).padStart(2, '0');
  return y + '-' + mo + '-' + da;
}

function defaultPlanKey(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  if (!m) return 'rest';
  const dow = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDay();
  return { 1: 'mon', 2: 'tue', 3: 'wed', 4: 'thu', 5: 'fri' }[dow] || 'rest';
}

function planKeyFor(st, ymd) {
  const saved = st && st.plan && st.plan[ymd];
  if (PLAN_KEYS.indexOf(saved) !== -1) return saved;
  return defaultPlanKey(ymd);
}

function foodEaten(st, ymd) {
  const meals = st && st[ymd] && st[ymd].nutr && st[ymd].nutr.meals;
  if (!meals) return false;
  let cal = 0;
  MEALS.forEach(id => {
    (meals[id] || []).forEach(food => { cal += Number(food && food.cal) || 0; });
  });
  return cal > 0;
}

function workoutStarted(st, ymd) {
  const key = planKeyFor(st, ymd);
  if (key === 'rest') return { rest: true, started: false };
  const rec = st && st[ymd] && st[ymd][key];
  if (rec && rec.done) return { rest: false, started: true };
  const sets = rec && rec.sets;
  if (!sets) return { rest: false, started: false };
  const started = Object.keys(sets).some(id => {
    const arr = sets[id];
    return Array.isArray(arr) && arr.length && arr.every(s => s && s.done);
  });
  return { rest: false, started };
}

function streakAtRisk(st, ymd) {
  if (foodEaten(st, ymd)) return false;
  return foodEaten(st, shiftDate(ymd, -1));
}

function due(nowMin, hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return false;
  const target = Number(m[1]) * 60 + Number(m[2]);
  return nowMin >= target && nowMin < target + WINDOW_MIN;
}

function prefOn(settings, key, fallbackTime) {
  const row = settings && settings.prefs && settings.prefs[key];
  return {
    on: !row || row.on !== false,
    time: row && /^(\d{2}):(\d{2})$/.test(row.time) ? row.time : fallbackTime
  };
}

const COPY = {
  food: { title: 'No food logged', body: 'Nothing eaten yet today.', hash: 'nutrition' },
  workout: { title: 'No workout yet', body: 'Today has a workout planned.', hash: 'workout' },
  streak: { title: 'Food streak at risk', body: 'Log something today to keep the streak.', hash: 'nutrition' }
};

function nudgesFor(st, settings, date, minutes) {
  const sent = (settings && settings.sent && settings.sent[date]) || {};
  const out = [];
  const food = prefOn(settings, 'food', '12:30');
  const workout = prefOn(settings, 'workout', '17:30');
  const streak = prefOn(settings, 'streak', '20:00');
  if (food.on && due(minutes, food.time) && !sent.food && !foodEaten(st, date)) out.push('food');
  const work = workoutStarted(st, date);
  if (workout.on && due(minutes, workout.time) && !sent.workout && !work.rest && !work.started) out.push('workout');
  if (streak.on && due(minutes, streak.time) && !sent.streak && streakAtRisk(st, date)) out.push('streak');
  return out;
}

function selfTest() {
  const st = {
    plan: { '2026-11-28': 'rest' },
    '2026-11-27': { nutr: { meals: { breakfast: [{ cal: 400 }] } } },
    '2026-11-28': { nutr: { meals: {} }, tue: { sets: { bench: [{ done: true }, { done: true }] } } }
  };
  if (foodEaten(st, '2026-11-27') !== true) throw new Error('food');
  if (foodEaten(st, '2026-11-28') !== false) throw new Error('empty food');
  if (planKeyFor(st, '2026-11-28') !== 'rest') throw new Error('plan override');
  if (workoutStarted(st, '2026-11-28').rest !== true) throw new Error('rest day');
  if (streakAtRisk(st, '2026-11-28') !== true) throw new Error('streak');
  const settings = { prefs: { food: { on: true, time: '12:30' }, workout: { on: true, time: '17:30' }, streak: { on: false, time: '20:00' } }, sent: {} };
  const noon = nudgesFor(st, settings, '2026-11-28', 12 * 60 + 35);
  if (noon.join() !== 'food') throw new Error('noon ' + noon.join());
  const late = nudgesFor({ '2026-11-24': {} }, { sent: {} }, '2026-11-24', 17 * 60 + 30);
  if (late.indexOf('workout') === -1) throw new Error('workout day');
  const already = nudgesFor(st, { sent: { '2026-11-28': { food: true } }, prefs: settings.prefs }, '2026-11-28', 12 * 60 + 30);
  if (already.indexOf('food') !== -1) throw new Error('once a day');
  console.log('send-nudges self-test ok');
}

if (process.env.PUSH_SELF_TEST === '1') {
  selfTest();
  process.exit(0);
}

function decode(v) {
  if (!v || typeof v !== 'object') return null;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('nullValue' in v) return null;
  if ('mapValue' in v) {
    const out = {};
    const fields = (v.mapValue && v.mapValue.fields) || {};
    Object.keys(fields).forEach(k => { out[k] = decode(fields[k]); });
    return out;
  }
  if ('arrayValue' in v) return ((v.arrayValue && v.arrayValue.values) || []).map(decode);
  return null;
}

function encode(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encode) } };
  const fields = {};
  Object.keys(v).forEach(k => { fields[k] = encode(v[k]); });
  return { mapValue: { fields } };
}

async function accessToken(sa) {
  const crypto = await import('node:crypto');
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  }));
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(header + '.' + claim);
  const sig = b64url(sign.sign(sa.private_key));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: header + '.' + claim + '.' + sig
    })
  });
  const json = await res.json();
  if (!res.ok) throw new Error('Google auth failed: ' + (json.error || res.status));
  return json.access_token;
}

async function firestoreGet(token, path) {
  const url = 'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID + '/databases/(default)/documents/' + path;
  const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
  if (res.status === 404) return null;
  const json = await res.json();
  if (!res.ok) throw new Error('Firestore read failed: ' + res.status);
  return json;
}

async function listUsers(token) {
  const users = [];
  let pageToken = '';
  do {
    const url = 'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID
      + '/databases/(default)/documents/users?pageSize=100'
      + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    const json = await res.json();
    if (!res.ok) throw new Error('Could not list users: ' + res.status);
    (json.documents || []).forEach(doc => users.push(doc));
    pageToken = json.nextPageToken || '';
  } while (pageToken);
  return users;
}

function uidFromName(name) {
  const parts = String(name || '').split('/');
  return parts[parts.length - 1] || '';
}

async function patchSettings(token, uid, sent, tokens) {
  const url = 'https://firestore.googleapis.com/v1/projects/' + PROJECT_ID
    + '/databases/(default)/documents/users/' + encodeURIComponent(uid)
    + '/notifications/settings?updateMask.fieldPaths=sent&updateMask.fieldPaths=tokens';
  const res = await fetch(url, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { sent: encode(sent), tokens: encode(tokens) } })
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error('Could not record a send: ' + res.status + ' ' + text.slice(0, 180));
  }
}

async function sendOne(token, access, message) {
  const res = await fetch('https://fcm.googleapis.com/v1/projects/' + PROJECT_ID + '/messages:send', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        token: token,
        data: {
          title: message.title,
          body: message.body,
          url: SITE + '#' + message.hash
        }
      }
    })
  });
  const json = await res.json().catch(() => ({}));
  if (res.ok) return { ok: true };
  const status = json.error && json.error.status;
  const drop = status === 'NOT_FOUND' || status === 'INVALID_ARGUMENT' || status === 'UNREGISTERED';
  return { ok: false, drop: drop, status: status || String(res.status) };
}

async function main() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT || '';
  if (!raw.trim()) {
    console.log('FIREBASE_SERVICE_ACCOUNT is not set. Skipping push nudges.');
    return;
  }
  let sa;
  try { sa = JSON.parse(raw); }
  catch (e) { throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON.'); }
  if (!sa.client_email || !sa.private_key) throw new Error('Service account JSON is missing client_email or private_key.');

  const test = process.env.PUSH_TEST === 'true' || process.env.PUSH_TEST === '1';
  const access = await accessToken(sa);
  const { date, minutes } = denverParts(new Date());
  const users = await listUsers(access);
  let sentCount = 0;

  for (const userDoc of users) {
    const uid = uidFromName(userDoc.name);
    if (!uid) continue;
    const fields = decode({ mapValue: { fields: userDoc.fields || {} } }) || {};
    let st = {};
    try { st = JSON.parse(fields.data || '{}'); } catch (e) { st = {}; }
    const settingsDoc = await firestoreGet(access, 'users/' + encodeURIComponent(uid) + '/notifications/settings');
    if (!settingsDoc) continue;
    const settings = decode({ mapValue: { fields: settingsDoc.fields || {} } }) || {};
    let tokens = Array.isArray(settings.tokens) ? settings.tokens.filter(t => typeof t === 'string' && t) : [];
    if (!tokens.length) continue;
    const sent = settings.sent && typeof settings.sent === 'object' ? settings.sent : {};
    const kinds = test ? ['test'] : nudgesFor(st, settings, date, minutes);
    if (!kinds.length) continue;
    const keep = [];
    let changed = false;
    for (const device of tokens) {
      let alive = true;
      for (const kind of kinds) {
        const message = kind === 'test'
          ? { title: 'Fit Tracker test', body: 'Notifications are on for this phone.', hash: 'progress' }
          : COPY[kind];
        const result = await sendOne(device, access, message);
        if (result.ok) {
          sentCount++;
          if (kind !== 'test') {
            if (!sent[date]) sent[date] = {};
            sent[date][kind] = true;
            changed = true;
          }
        } else if (result.drop) {
          alive = false;
          changed = true;
          console.log('Dropping an old token for ' + uid + ' (' + result.status + ')');
          break;
        } else {
          console.log('Send failed for ' + uid + ': ' + result.status);
        }
      }
      if (alive) keep.push(device);
    }
    if (changed) await patchSettings(access, uid, sent, keep);
  }
  console.log((test ? 'Test' : 'Nudge') + ' run finished. Messages sent: ' + sentCount + '. Denver date ' + date + '.');
}

main().catch(err => {
  console.error(err && err.message ? err.message : err);
  process.exit(1);
});
