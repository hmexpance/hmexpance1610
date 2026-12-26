const { createClient } = require('@supabase/supabase-js');
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

module.exports = async (req, res) => {
  res.setHeader?.('Access-Control-Allow-Origin', '*');
  res.setHeader?.('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader?.('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).send('ok');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  try {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ ok: false, error: 'Please login again.' });
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data?.user) return res.status(401).json({ ok: false, error: 'Please login again.' });
    const uid = data.user.id;
    // Delete user data first (auth delete cascades too, belt and braces)
    for (const t of ['transactions', 'budgets', 'udhar', 'recurring', 'categories', 'telegram_links', 'notification_settings', 'notification_log', 'reminder_jobs']) {
      await sb.from(t).delete().eq('user_id', uid);
    }
    await sb.from('profiles').delete().eq('id', uid);
    const { error: delErr } = await sb.auth.admin.deleteUser(uid);
    if (delErr) return res.status(500).json({ ok: false, error: delErr.message });
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e.message });
  }
};
