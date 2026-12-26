const { createClient } = require('@supabase/supabase-js');
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const WEB = process.env.WEB_APP_URL;
const API = `https://api.telegram.org/bot${TOKEN}/`;
const tg = (m, b) => fetch(API + m, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const R = n => '₹' + Number(n).toLocaleString('en-IN');
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const KB = { keyboard: [[{ text: 'Today' }, { text: 'Month' }], [{ text: 'Budget' }, { text: 'Loans' }], [{ text: 'Open Web App', web_app: { url: WEB } }]], resize_keyboard: true };
const CATS = {
  Food: ['idli','dosa','uttapam','medu vada','sambar','chaa','chai','tea','coffee','nasto','breakfast','lunch','dinner','khana','food','meal','hotel','restaurant','zomato','swiggy','pizza','burger','sandwich','samosa','vadapav','vada pav','dhokla','khaman','fafda','jalebi','mithai','sweet','ice cream','juice','shake','biryani','paneer tikka','chinese','noodles','momos','paratha','thepla','roti','sabji thali','thali','snacks','biscuit','cake','bakery'],
  Travel: ['petrol','diesel','cng','bus','auto','rickshaw','taxi','cab','uber','ola','train','metro','flight','ticket','toll','parking','travel','journey','vehicle repair','bike repair','car repair','service','tyre','tire','puncture'],
  Kirana: ['kirana','grocery','groceries','sabji','shakbhaji','vegetable','vegetables','doodh','dudh','milk','dahi','curd','paneer','atta','flour','chokha','rice','dal','tel','oil','ghee','sugar','khand','masala','soap','shampoo','toothpaste','detergent','fruits','fruit','apple','banana','kela'],
  Rent: ['rent','bhadu','house rent','room rent','shop rent','pg rent'],
  Bills: ['bill','electricity','light bill','vijli','water bill','gas bill','wifi','internet','broadband','mobile recharge','recharge','dth','emi','loan installment','insurance','premium','school fees','college fees','tuition','fees','hospital','medicine','medical','doctor','pharmacy','dava','davai'],
  Shopping: ['shopping','kapda','clothes','shirt','pant','jeans','shoes','chappal','amazon','flipkart','myntra','meesho','watch','mobile phone','smartphone','laptop','electronics','furniture','bag','perfume','cosmetics'],
  Salary: ['salary','pagar','pagaar','vetan','wages','wage']
};
const INCOME_WORDS = ['profit','net profit','nafo','nafah','labh','income','aavak','salary','pagar','pagaar','vetan','wages','bonus','commission','incentive','dividend','interest','refund','cashback','received','receive','got paid','payment received','payment aavyu','payment malyu','credited','credit thayu','credit aavyu','rent received','bhadu malyu','bhadu aavyu','sold','sale income','earning','earned','kamani','malya','malyo','mali','malyu','aavya','aavyo','aavi','aavyu','jama thaya','jama thayu','udhar pacha malya','pacha malya','client payment','business income'];
const EXPENSE_WORDS = ['expense','kharch','kharcho','spent','spend','paid','payment karyu','payment kidhu','payment aapyu','bought','purchase','kharidyu','kharidi','loss','nuksan','bill paid','fees paid','rent paid','bhadu aapyu','salary aapi','salary aapyo','refund aapyo','aapya','aapyu','aapi'];
const MODES = [
  ['UPI',['upi','gpay','google pay','phonepe','paytm']],
  ['Debit Card',['debit card','debit']],
  ['Credit Card',['credit card']],
  ['Bank',['bank transfer','bank','neft','imps','rtgs']],
  ['Cash',['cash','rokda']]
];
const normalize = t => ' ' + t.toLowerCase().replace(/[₹,]/g,' ').replace(/[^a-z0-9+. ]/g,' ').replace(/\s+/g,' ').trim() + ' ';
const hasPhrase = (text, phrase) => text.includes(' ' + phrase + ' ');
const catLabel = c => c === 'Kirana' ? 'Groceries' : c;

function parse(t, customCategories = []) {
  const original = t.trim();
  const amountMatch = original.match(/(^|\s)([+-])?\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d+)?)(?:\s*(k|hajar|hazaar|lakh|lac|crore|cr)(?=\s|$))?(?=\s|$|[a-z])/i);
  if (!amountMatch) return null;
  let amount = parseFloat(amountMatch[3].replace(/,/g,''));
  const multiplier = (amountMatch[4] || '').toLowerCase();
  if (multiplier === 'k' || multiplier === 'hajar' || multiplier === 'hazaar') amount *= 1000;
  if (multiplier === 'lakh' || multiplier === 'lac') amount *= 100000;
  if (multiplier === 'crore' || multiplier === 'cr') amount *= 10000000;
  if (!amount || amount <= 0) return null;

  const text = normalize(original);
  let mode = 'Cash';
  for (const [name, words] of MODES) {
    if (words.some(w => hasPhrase(text, w))) { mode = name; break; }
  }

  // "credit card" is a payment mode, not income.
  const classifyText = text.replace(/ credit card /g,' ');
  let incomeScore = 0, expenseScore = 0;
  INCOME_WORDS.forEach(w => { if (hasPhrase(classifyText, w)) incomeScore += w.includes(' ') ? 8 : 5; });
  EXPENSE_WORDS.forEach(w => { if (hasPhrase(classifyText, w)) expenseScore += w.includes(' ') ? 8 : 5; });
  if (hasPhrase(classifyText,'loss') || hasPhrase(classifyText,'nuksan')) { incomeScore = 0; expenseScore += 10; }

  let category = null, categoryScore = 0;
  const custom = [...customCategories].sort((a,b) => b.length - a.length)
    .find(name => name && hasPhrase(text, name.toLowerCase()));
  if (custom) {
    category = custom;
    categoryScore = 10;
    if (/salary|income|profit|earning/i.test(custom)) incomeScore += 6; else expenseScore += 3;
  } else {
    for (const [name, words] of Object.entries(CATS)) {
      let score = 0;
      words.forEach(w => { if (hasPhrase(text, w)) score += w.includes(' ') ? 5 : 3; });
      if (score > categoryScore) { category = name; categoryScore = score; }
    }
    if (category === 'Salary') incomeScore += 6;
    else if (category) expenseScore += 3;
  }

  let type = 'expense';
  if (amountMatch[2] === '+') type = 'income';
  else if (amountMatch[2] === '-') type = 'expense';
  else if (incomeScore > expenseScore) type = 'income';

  const unknown = !category && type === 'expense' && !hasPhrase(classifyText,'loss') && !hasPhrase(classifyText,'nuksan');
  if (type === 'income' && category !== 'Salary' && !custom) category = 'Other';
  if (type === 'expense' && category === 'Salary') category = 'Other';
  if (!category) category = 'Other';

  const filler = new Set(['rs','rupees','rupiya','inr','expense','kharch','kharcho','income','aavak','today','aaje','mate','ma','che','chhe','thayu','thai','aavi','aavya','aavyo','aavyu','malya','malyo','mali','malyu','upi','gpay','phonepe','paytm','cash','rokda','card','debit','credit','bank','neft','imps','rtgs']);
  let note = original.replace(amountMatch[0], ' ')
    .replace(/\b(google pay|bank transfer|debit card|credit card)\b/gi,' ')
    .replace(/[₹]/g,' ')
    .split(/\s+/)
    .filter(w => w && !filler.has(w.toLowerCase().replace(/[^a-z]/g,'')))
    .join(' ')
    .replace(/\s+/g,' ')
    .trim();
  if (!note) note = catLabel(category);

  return { type, amount, category, mode, note, unknown };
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
        await say(chat, `${p === 1 ? '🚨 Budget limit reached' : '⚠️ Budget is over 80% used'}: <b>${x.category === 'ALL' ? 'Overall' : catLabel(x.category)}</b> ${R(spent)} / ${R(lim)}`);
        break;
      }
    }
  }
}

const catButtons = id => {
  const names = Object.keys(CATS).filter(c => c !== 'Salary').concat('Other');
  const rowsArr = [];
  for (let i = 0; i < names.length; i += 3) rowsArr.push(names.slice(i, i + 3).map(c => ({ text: catLabel(c), callback_data: `c|${id}|${c}` })));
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
      await tg('editMessageText', { chat_id: chat, message_id: q.message.message_id, text: '🗑 Deleted.' });
    } else if (a === 'c') {
      await sb.from('transactions').update({ category: cat }).eq('id', id).eq('user_id', l.user_id);
      await tg('editMessageText', { chat_id: chat, message_id: q.message.message_id, text: q.message.text.replace(/\|\s*\S+\s*\|/, `| ${catLabel(cat)} |`) + `\n✏️ Category: ${catLabel(cat)}`, reply_markup: { inline_keyboard: [[{ text: '🗑 Delete', callback_data: `d|${id}` }]] } });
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
      if (!l) return say(chat, '❌ This code is invalid or expired. Generate a new code in the web app.', { reply_markup: KB });
      await sb.from('telegram_links').update({ chat_id: null }).eq('chat_id', chat);
      await sb.from('telegram_links').update({ chat_id: chat, code: null }).eq('user_id', l.user_id);
      return say(chat, '✅ Telegram connected! Try: <code>50 idli</code> or <code>1000 profit</code>', { reply_markup: KB });
    }
    return say(chat, 'Open the web app and connect Telegram from Settings.', { reply_markup: KB });
  }

  const { data: link } = await sb.from('telegram_links').select('user_id').eq('chat_id', chat).maybeSingle();
  if (!link) return say(chat, 'First connect your account from Settings in the web app.', { reply_markup: KB });
  const uid = link.user_id;
  const cmd = text.toLowerCase().replace(/^\//, '').split('@')[0];

  if (cmd === 'today') {
    const r = (await rows(uid, today())).filter(x => x.date === today());
    return say(chat, `📅 <b>Today</b>\nExpenses: ${R(sum(r, 'expense'))}\nIncome: ${R(sum(r, 'income'))}\nEntries: ${r.length}`);
  }
  if (cmd === 'month') {
    const r = await rows(uid, monthStart()), by = {};
    r.filter(x => x.type === 'expense').forEach(x => by[x.category] = (by[x.category] || 0) + Number(x.amount));
    const lines = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `• ${catLabel(k)}: ${R(v)}`).join('\n');
    return say(chat, `🗓 <b>This month</b>\nIncome: ${R(sum(r, 'income'))}\nExpenses: ${R(sum(r, 'expense'))}\nSavings: ${R(sum(r, 'income') - sum(r, 'expense'))}\n\n${lines || 'No expenses yet.'}`);
  }
  if (cmd === 'recent') {
    const r = (await rows(uid, '2000-01-01')).slice(0, 5);
    return say(chat, r.length ? '🕘 <b>Last 5 entries</b>\n' + r.map(x => `${x.date} ${x.type === 'income' ? '+' : '-'}${R(x.amount)} ${catLabel(x.category)} (${x.mode})`).join('\n') : 'No entries yet.');
  }
  if (cmd === 'budget') {
    const ex = (await rows(uid, monthStart())).filter(x => x.type === 'expense');
    const { data: b } = await sb.from('budgets').select('*').eq('user_id', uid);
    if (!b || !b.length) return say(chat, 'No budget set. Set one in the Budget tab of the web app.');
    return say(chat, '🎯 <b>Budget</b>\n' + b.map(x => {
      const s = ex.filter(e => x.category === 'ALL' || e.category === x.category).reduce((a, e) => a + Number(e.amount), 0);
      return `${x.category === 'ALL' ? 'Overall' : catLabel(x.category)}: ${R(s)} / ${R(x.amount)} (${Math.round(s / x.amount * 100)}%)`;
    }).join('\n'));
  }
  if (cmd === 'udhar' || cmd === 'loans') {
    const { data: d } = await sb.from('udhar').select('*').eq('user_id', uid).eq('settled', false);
    if (!d || !d.length) return say(chat, 'No pending loans 🎉');
    return say(chat, '🤝 <b>Pending loans</b>\n' + d.map(x => `${x.direction === 'gave' ? '➡️ To receive' : '⬅️ To pay'} ${x.person}: ${R(x.amount)}`).join('\n'));
  }
  if (cmd === 'export') {
    const r = await rows(uid, '2000-01-01');
    const csv = 'date,type,amount,category,mode,note\n' + r.map(x => [x.date, x.type, x.amount, x.category, x.mode, `"${(x.note || '').replace(/"/g, '""')}"`].join(',')).join('\n');
    const f = new FormData();
    f.append('chat_id', String(chat));
    f.append('document', new Blob([csv], { type: 'text/csv' }), 'expenses.csv');
    return fetch(API + 'sendDocument', { method: 'POST', body: f });
  }

  const { data: customRows } = await sb.from('categories').select('name').eq('user_id', uid);
  const p = parse(text, (customRows || []).map(x => x.name));
  if (!p) return say(chat, 'I could not understand that. Try: <code>50 idli</code>, <code>1000 profit</code>, <code>500 petrol UPI</code>, or <code>25000 salary bank</code>', { reply_markup: KB });
  const unknown = p.unknown;
  const category = p.category;
  const { data: tx, error } = await sb.from('transactions').insert({ user_id: uid, type: p.type, amount: p.amount, category, mode: p.mode, note: p.note, date: today() }).select().single();
  if (error) return say(chat, '❌ Could not save: ' + error.message);
  const r = (await rows(uid, today())).filter(x => x.date === today());
  const kb = [[{ text: '🗑 Delete', callback_data: `d|${tx.id}` }]];
  if (unknown && p.type === 'expense') kb.unshift(...catButtons(tx.id));
  await say(chat, `✅ ${p.type === 'income' ? 'Income' : 'Expense'} ${R(p.amount)} | ${catLabel(category)} | ${p.mode}\nNote: ${p.note}\nToday's spending: <b>${R(sum(r, 'expense'))}</b>${unknown && p.type === 'expense' ? '\nChoose a category 👇' : ''}`, { reply_markup: { inline_keyboard: kb } });
  if (p.type === 'expense') await alerts(uid, chat, category, p.amount);
}

module.exports = async (req, res) => {
  try { if (req.method === 'POST') await handle(req.body); } catch (e) { console.error(e); }
  res.status(200).send('ok');
};

module.exports.parse = parse;
