const { createClient } = require('@supabase/supabase-js');
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const WEB = process.env.WEB_APP_URL;
const API = `https://api.telegram.org/bot${TOKEN}/`;
const tg = (m, b) => fetch(API + m, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const R = n => '₹' + Number(n).toLocaleString('en-IN');
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const KB = { keyboard: [[{ text: 'Today' }, { text: 'Month' }], [{ text: 'Budget' }, { text: 'Udhar' }], [{ text: 'Open Web App', web_app: { url: WEB } }]], resize_keyboard: true };
const CATS = {
  Food: 'chaa chai nasto khana food lunch dinner hotel zomato swiggy',
  Travel: 'petrol diesel bus auto taxi train uber ola travel metro',
  Kirana: 'kirana sabji doodh dudh grocery',
  Rent: 'rent bhadu',
  Bills: 'bill light wifi recharge emi gas',
  Shopping: 'shopping kapda amazon flipkart',
  Salary: 'salary pagar'
};
const MODES = { upi: 'UPI', gpay: 'UPI', phonepe: 'UPI', paytm: 'UPI', cash: 'Cash', card: 'Debit Card', debit: 'Debit Card', credit: 'Credit Card', bank: 'Bank' };

function parse(t) {
  const w = t.trim().split(/\s+/);
  const i = w.findIndex(x => /^[+₹]?\d+(\.\d+)?$/.test(x));
  if (i < 0) return null;
  const type = w[i].startsWith('+') ? 'income' : 'expense';
  const amount = parseFloat(w[i].replace(/[+₹]/g, ''));
  let category = null, mode = null; const note = [];
  w.forEach((x, j) => {
    if (j === i) return;
    const l = x.toLowerCase();
    const c = Object.keys(CATS).find(k => CATS[k].split(' ').includes(l));
    if (MODES[l] && !mode) mode = MODES[l];
    else if (c && !category) category = c;
    else note.push(x);
  });
  return { type, amount, category, mode: mode || 'Cash', note: note.join(' ') };
}

const rows = async (uid, from) => (await sb.from('transactions').select('*').eq('user_id', uid).gte('date', from).order('date', { ascending: false }).order('id', { ascending: false })).data || [];
const sum = (r, t) => r.filter(x => x.type === t).reduce((a, x) => a + Number(x.amount), 0);
const monthStart = () => today().slice(0, 8) + '01';
const say = (chat, text, extra = {}) => tg('sendMessage', { chat_id: chat, text, parse_mode: 'HTML', ...extra });

async function alerts(uid, chat, cat, amt) {
  const ex = (await rows(uid, monthStart())).filter(x => x.type === 'expense');
  const { data: b } = await sb.from('budgets').select('*').eq('user_id', uid);
  for (const x of b || []) {
    if (x.category !== 'ALL' && x.category !== cat) continue;
    const spent = ex.filter(e => x.category === 'ALL' || e.category === x.category).reduce((a, e) => a + Number(e.amount), 0);
    const lim = Number(x.amount), before = spent - amt;
    for (const p of [1, 0.8]) {
      if (before < lim * p && spent >= lim * p) {
        await say(chat, `${p === 1 ? '🚨 Budget poru thayu' : '⚠️ Budget 80% cross thayu'}: <b>${x.category === 'ALL' ? 'Overall' : x.category}</b> ${R(spent)} / ${R(lim)}`);
        break;
      }
    }
  }
}

const catButtons = id => {
  const names = Object.keys(CATS).filter(c => c !== 'Salary').concat('Other');
  const rowsArr = [];
  for (let i = 0; i < names.length; i += 3) rowsArr.push(names.slice(i, i + 3).map(c => ({ text: c, callback_data: `c|${id}|${c}` })));
  return rowsArr;
};

async function handle(u) {
  if (u.callback_query) {
    const q = u.callback_query, chat = q.message.chat.id;
    const { data: l } = await sb.from('telegram_links').select('user_id').eq('chat_id', chat).maybeSingle();
    if (!l) return;
    const [a, id, cat] = q.data.split('|');
    if (a === 'd') {
      await sb.from('transactions').delete().eq('id', id).eq('user_id', l.user_id);
      await tg('editMessageText', { chat_id: chat, message_id: q.message.message_id, text: '🗑 Delete thai gayu.' });
    } else if (a === 'c') {
      await sb.from('transactions').update({ category: cat }).eq('id', id).eq('user_id', l.user_id);
      await tg('editMessageText', { chat_id: chat, message_id: q.message.message_id, text: q.message.text.replace(/\|\s*\S+\s*\|/, `| ${cat} |`) + `\n✏️ Category: ${cat}`, reply_markup: { inline_keyboard: [[{ text: '🗑 Delete', callback_data: `d|${id}` }]] } });
    }
    return tg('answerCallbackQuery', { callback_query_id: q.id });
  }
  const m = u.message;
  if (!m || !m.text) return;
  const chat = m.chat.id, text = m.text.trim();

  if (text.startsWith('/start')) {
    const code = text.split(' ')[1];
    if (code) {
      const { data: l } = await sb.from('telegram_links').select('user_id').eq('code', code).maybeSingle();
      if (!l) return say(chat, '❌ Code khoto che ke expire thayo. Web app ma navo code banavo.', { reply_markup: KB });
      await sb.from('telegram_links').update({ chat_id: null }).eq('chat_id', chat);
      await sb.from('telegram_links').update({ chat_id: chat, code: null }).eq('user_id', l.user_id);
      return say(chat, '✅ Telegram link thai gayu! Have lakho: <code>150 chaa nasto</code>', { reply_markup: KB });
    }
    return say(chat, 'Web app ma Settings → Connect Telegram thi link karo.', { reply_markup: KB });
  }

  const { data: link } = await sb.from('telegram_links').select('user_id').eq('chat_id', chat).maybeSingle();
  if (!link) return say(chat, 'Pehla web app ma Settings → Connect Telegram thi account link karo.', { reply_markup: KB });
  const uid = link.user_id;
  const cmd = text.toLowerCase().replace(/^\//, '').split('@')[0];

  if (cmd === 'today') {
    const r = (await rows(uid, today())).filter(x => x.date === today());
    return say(chat, `📅 <b>Aaj</b>\nKharcho: ${R(sum(r, 'expense'))}\nAavak: ${R(sum(r, 'income'))}\nEntries: ${r.length}`);
  }
  if (cmd === 'month') {
    const r = await rows(uid, monthStart()), by = {};
    r.filter(x => x.type === 'expense').forEach(x => by[x.category] = (by[x.category] || 0) + Number(x.amount));
    const lines = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `• ${k}: ${R(v)}`).join('\n');
    return say(chat, `🗓 <b>Aa mahino</b>\nAavak: ${R(sum(r, 'income'))}\nKharcho: ${R(sum(r, 'expense'))}\nBachat: ${R(sum(r, 'income') - sum(r, 'expense'))}\n\n${lines || 'Haji koi kharcho nathi.'}`);
  }
  if (cmd === 'recent') {
    const r = (await rows(uid, '2000-01-01')).slice(0, 5);
    return say(chat, r.length ? '🕘 <b>Chella 5</b>\n' + r.map(x => `${x.date} ${x.type === 'income' ? '+' : '-'}${R(x.amount)} ${x.category} (${x.mode})`).join('\n') : 'Koi entry nathi.');
  }
  if (cmd === 'budget') {
    const ex = (await rows(uid, monthStart())).filter(x => x.type === 'expense');
    const { data: b } = await sb.from('budgets').select('*').eq('user_id', uid);
    if (!b || !b.length) return say(chat, 'Budget set nathi. Web app ma Budget tab ma set karo.');
    return say(chat, '🎯 <b>Budget</b>\n' + b.map(x => {
      const s = ex.filter(e => x.category === 'ALL' || e.category === x.category).reduce((a, e) => a + Number(e.amount), 0);
      return `${x.category === 'ALL' ? 'Overall' : x.category}: ${R(s)} / ${R(x.amount)} (${Math.round(s / x.amount * 100)}%)`;
    }).join('\n'));
  }
  if (cmd === 'udhar') {
    const { data: d } = await sb.from('udhar').select('*').eq('user_id', uid).eq('settled', false);
    if (!d || !d.length) return say(chat, 'Koi udhar baki nathi 🎉');
    return say(chat, '🤝 <b>Udhar baki</b>\n' + d.map(x => `${x.direction === 'gave' ? '➡️ Aapya' : '⬅️ Lidha'} ${x.person}: ${R(x.amount)}`).join('\n'));
  }
  if (cmd === 'export') {
    const r = await rows(uid, '2000-01-01');
    const csv = 'date,type,amount,category,mode,note\n' + r.map(x => [x.date, x.type, x.amount, x.category, x.mode, `"${(x.note || '').replace(/"/g, '""')}"`].join(',')).join('\n');
    const f = new FormData();
    f.append('chat_id', String(chat));
    f.append('document', new Blob([csv], { type: 'text/csv' }), 'expenses.csv');
    return fetch(API + 'sendDocument', { method: 'POST', body: f });
  }

  const p = parse(text);
  if (!p) return say(chat, 'Samjyu nahi. Udaharan: <code>150 chaa nasto</code>, <code>500 petrol upi</code>, <code>+25000 salary bank</code>', { reply_markup: KB });
  const unknown = !p.category;
  const category = p.category || 'Other';
  const { data: tx, error } = await sb.from('transactions').insert({ user_id: uid, type: p.type, amount: p.amount, category, mode: p.mode, note: p.note, date: today() }).select().single();
  if (error) return say(chat, '❌ Save na thayu: ' + error.message);
  const r = (await rows(uid, today())).filter(x => x.date === today());
  const kb = [[{ text: '🗑 Delete', callback_data: `d|${tx.id}` }]];
  if (unknown && p.type === 'expense') kb.unshift(...catButtons(tx.id));
  await say(chat, `✅ ${p.type === 'income' ? 'Income' : 'Expense'} ${R(p.amount)} | ${category} | ${p.mode}\nAaj no kharcho: <b>${R(sum(r, 'expense'))}</b>${unknown && p.type === 'expense' ? '\nCategory pasand karo 👇' : ''}`, { reply_markup: { inline_keyboard: kb } });
  if (p.type === 'expense') await alerts(uid, chat, category, p.amount);
}

module.exports = async (req, res) => {
  try { if (req.method === 'POST') await handle(req.body); } catch (e) { console.error(e); }
  res.status(200).send('ok');
};
