const { createClient } = require('@supabase/supabase-js');

const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const WEB = process.env.WEB_APP_URL;
const API = `https://api.telegram.org/bot${TOKEN}/`;
const R = n => '₹' + Number(n || 0).toLocaleString('en-IN');
const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const istDate = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);

const SLOTS = {
  morning: {
    title: '☀️ Good morning!',
    empty: 'Start the day with a clean hisab. Add your first entry whenever you spend or receive money.',
    hasEntries: 'Your day has started well. Add anything new so nothing is missed.'
  },
  afternoon: {
    title: '🌤️ Afternoon check-in',
    empty: 'No entries yet today. Did you spend or receive anything?',
    hasEntries: 'Quick check: anything else to add from the morning?'
  },
  evening: {
    title: '🌙 Evening wrap-up',
    empty: 'Before the day ends, add today’s expenses and income in seconds.',
    hasEntries: 'Before you relax, check if any entry from today is still missing.'
  }
};

function reminderMessage(slot, name, rows) {
  const info = SLOTS[slot] || SLOTS.morning;
  const expense = rows.filter(x => x.type === 'expense').reduce((a, x) => a + Number(x.amount || 0), 0);
  const income = rows.filter(x => x.type === 'income').reduce((a, x) => a + Number(x.amount || 0), 0);
  const greeting = name ? ` ${esc(name)}` : '';
  return `${info.title}${greeting}\n` +
    `━━━━━━━━━━━━━━\n` +
    `${rows.length ? info.hasEntries : info.empty}\n\n` +
    `📅 <b>Today:</b> 🔴 ${R(expense)} · 🟢 ${R(income)} · 🧾 ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}\n\n` +
    `Just type naturally:\n🍔 <code>50 idli</code>\n🎉 <code>1000 profit</code>\n🚗 <code>500 petrol UPI</code>`;
}

function reminderButtons() {
  const buttons = [[
    { text: '➕ Add Entry', callback_data: 'add' },
    { text: '📅 Today', callback_data: 'today' }
  ]];
  if (WEB) buttons.push([{ text: '🌐 Open Website', url: WEB }]);
  buttons.push([{ text: '🔕 Turn Off Reminders', callback_data: 'notify_off' }]);
  return { inline_keyboard: buttons };
}

async function sendReminder(chatId, slot, name, rows) {
  const response = await fetch(API + 'sendMessage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: reminderMessage(slot, name, rows),
      parse_mode: 'HTML',
      reply_markup: reminderButtons()
    })
  });
  return response.ok;
}

module.exports = async (req, res) => {
  try {
    if (process.env.CRON_SECRET) {
      const auth = req.headers.authorization || '';
      if (auth !== `Bearer ${process.env.CRON_SECRET}`) {
        return res.status(401).json({ ok: false, error: 'Unauthorized' });
      }
    }

    const slot = SLOTS[req.query.slot] ? req.query.slot : 'morning';
    const date = istDate();

    const { data: links, error: linksError } = await sb
      .from('telegram_links')
      .select('user_id, chat_id')
      .not('chat_id', 'is', null);
    if (linksError) throw linksError;
    if (!links || !links.length) return res.status(200).json({ ok: true, slot, sent: 0 });

    const userIds = links.map(x => x.user_id);

    // Optional settings/log tables: reminders still work before the SQL migration is run.
    const settingsResult = await sb.from('notification_settings').select('user_id, enabled').in('user_id', userIds);
    const disabled = new Set(
      (settingsResult.data || []).filter(x => x.enabled === false).map(x => x.user_id)
    );

    const { data: profiles } = await sb.from('profiles').select('id, name').in('id', userIds);
    const names = Object.fromEntries((profiles || []).map(x => [x.id, x.name]));

    const { data: transactions } = await sb
      .from('transactions')
      .select('user_id, type, amount')
      .in('user_id', userIds)
      .eq('date', date);
    const byUser = {};
    (transactions || []).forEach(x => {
      if (!byUser[x.user_id]) byUser[x.user_id] = [];
      byUser[x.user_id].push(x);
    });

    let sent = 0, skipped = 0;
    for (const link of links) {
      if (disabled.has(link.user_id)) { skipped++; continue; }

      const logResult = await sb.from('notification_log').insert({
        user_id: link.user_id,
        slot,
        reminder_date: date
      });
      // A unique-conflict means this reminder was already sent. If the log table
      // has not been created yet, continue so reminders work immediately.
      if (logResult.error && logResult.error.code === '23505') { skipped++; continue; }

      const ok = await sendReminder(link.chat_id, slot, names[link.user_id], byUser[link.user_id] || []);
      if (ok) sent++; else skipped++;
    }

    return res.status(200).json({ ok: true, slot, date, sent, skipped });
  } catch (error) {
    console.error(error);
    return res.status(500).json({ ok: false, error: error.message });
  }
};

module.exports.reminderMessage = reminderMessage;
module.exports.SLOTS = SLOTS;
