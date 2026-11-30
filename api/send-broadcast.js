const admin = require('firebase-admin');

const ADMIN_UID = '2FiprrG4efN1pgLXxfV6B7faBLt1';
const DATABASE_URL = 'https://gootff-dcc2a-default-rtdb.firebaseio.com/';

function getApp() {
  if (admin.apps.length) return admin.app();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new Error('missing_service_account');
  return admin.initializeApp({
    credential: admin.credential.cert(JSON.parse(raw)),
    databaseURL: DATABASE_URL
  });
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

  let app;
  try { app = getApp(); } catch (e) {
    console.error('init failed:', e && e.message);
    return res.status(500).json({ error: 'server_not_configured' });
  }

  const header = String(req.headers.authorization || '');
  const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!idToken) return res.status(401).json({ error: 'missing_token' });
  let decoded;
  try { decoded = await admin.auth(app).verifyIdToken(idToken); }
  catch (e) { return res.status(401).json({ error: 'invalid_token' }); }
  if (decoded.uid !== ADMIN_UID) return res.status(403).json({ error: 'not_admin' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  const broadcastId = String((body && body.broadcastId) || '');
  if (!/^[-_A-Za-z0-9]{10,40}$/.test(broadcastId)) return res.status(400).json({ error: 'bad_broadcast_id' });

  const db = admin.database(app);
  const ref = db.ref('admin_broadcasts/' + broadcastId);

  try {
    const claim = await ref.child('status').transaction(current => (current === 'queued' ? 'processing' : undefined));
    if (!claim.committed) return res.status(409).json({ error: 'not_queued' });
    await ref.update({ startedAt: Date.now() });

    const snap = await ref.get();
    const item = snap.val() || {};
    const title = String(item.title || '').trim().slice(0, 60);
    const text = String(item.body || '').trim().slice(0, 220);
    if (!title || !text) {
      await ref.update({ status: 'failed', error: 'empty_message', completedAt: Date.now() });
      return res.status(200).json({ status: 'failed', error: 'empty_message' });
    }

    const tokenSnap = await db.ref('fcm_tokens').get();
    const owners = new Map();
    tokenSnap.forEach(child => {
      const value = child.val() || {};
      if (typeof value.token !== 'string' || value.token.length <= 20) return;
      if (!owners.has(value.token)) owners.set(value.token, []);
      owners.get(value.token).push(child.key);
    });
    const records = Array.from(owners.entries()).map(([token, uids]) => ({ token, uids }));
    if (!records.length) {
      await ref.update({ status: 'failed', error: 'no_registered_tokens', sentCount: 0, failedCount: 0, completedAt: Date.now() });
      return res.status(200).json({ status: 'failed', error: 'no_registered_tokens' });
    }

    let sentCount = 0;
    let failedCount = 0;
    const invalidUids = new Set();
    for (let i = 0; i < records.length; i += 500) {
      const batch = records.slice(i, i + 500);
      const response = await admin.messaging(app).sendEachForMulticast({
        tokens: batch.map(x => x.token),
        data: { title, body: text, kind: 'admin_broadcast', broadcastId },
        webpush: { headers: { Urgency: 'high', TTL: '86400' } }
      });
      sentCount += response.successCount;
      failedCount += response.failureCount;
      response.responses.forEach((result, index) => {
        const code = (result.error && result.error.code) || '';
        if (!result.success && /registration-token-not-registered|invalid-registration-token/.test(code)) {
          batch[index].uids.forEach(uid => invalidUids.add(uid));
        }
      });
    }

    await Promise.all(Array.from(invalidUids).map(uid => db.ref('fcm_tokens/' + uid).remove()));
    const status = failedCount === 0 ? 'sent' : sentCount > 0 ? 'partial' : 'failed';
    await ref.update({ status, sentCount, failedCount, removedInvalidTokens: invalidUids.size, completedAt: Date.now() });
    return res.status(200).json({ status, sentCount, failedCount });
  } catch (error) {
    console.error('Admin broadcast failed:', error);
    try {
      await ref.update({ status: 'failed', error: String((error && error.code) || 'send_failed').slice(0, 80), completedAt: Date.now() });
    } catch (e) { console.error('status update failed:', e); }
    return res.status(500).json({ error: 'send_failed' });
  }
};
