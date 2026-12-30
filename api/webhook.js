const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');
const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const WEB = process.env.WEB_APP_URL;
const API = `https://api.telegram.org/bot${TOKEN}/`;
const tg = (m, b) => fetch(API + m, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const R = n => '₹' + Number(n).toLocaleString('en-IN');
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const KB = { keyboard: [[{ text: '📅 Today' }, { text: '🗓 Month' }], [{ text: '🎯 Budget' }, { text: '🤝 Loans' }], [{ text: '➕ Add Entry' }, { text: '🔔 Reminders' }], [{ text: '🌐 Open Web App', web_app: { url: WEB } }]], resize_keyboard: true, is_persistent: true };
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
const esc = v => String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const CAT_EMOJI = { Food:'🍔', Travel:'🚗', Kirana:'🛒', Rent:'🏠', Bills:'💡', Shopping:'🛍️', Salary:'💼', Other:'✨' };
const catEmoji = c => CAT_EMOJI[c] || '🏷️';
const modeEmoji = m => ({ UPI:'📱', Cash:'💵', 'Debit Card':'💳', 'Credit Card':'💳', Bank:'🏦' }[m] || '💵');
const bar = pct => {
  const filled = Math.max(0, Math.min(10, Math.round(pct / 10)));
  return '█'.repeat(filled) + '░'.repeat(10 - filled);
};
const funLine = tx => {
  if (tx.type === 'income') return '🎉 Money in. Nice one!';
  if (tx.category === 'Food') return '😋 Enjoy! Entry saved in seconds.';
  if (tx.category === 'Travel') return '🛣️ Safe journey! Entry saved.';
  if (tx.category === 'Shopping') return '🛍️ Shopping recorded. No receipt stress.';
  return '⚡ Done! Your website is already updated.';
};

async function alerts(uid, chat, cat, amt) {
  const ex = (await rows(uid, monthStart())).filter(x => x.type === 'expense');
  const { data: b } = await sb.from('budgets').select('*').eq('user_id', uid);
  for (const x of b || []) {
    if (x.category !== 'ALL' && x.category !== cat) continue;
    const spent = ex.filter(e => x.category === 'ALL' || e.category === x.category).reduce((a, e) => a + Number(e.amount), 0);
    const lim = Number(x.amount), before = spent - amt;
    for (const p of [1, 0.8]) {
      if (before < lim * p && spent >= lim * p) {
        await say(chat, `${p === 1 ? '🚨 <b>Budget limit reached</b>' : '⚠️ <b>Budget is over 80% used</b>'}\n${catEmoji(x.category)} ${esc(x.category === 'ALL' ? 'Overall' : catLabel(x.category))}: <b>${R(spent)} / ${R(lim)}</b>\n${bar(Math.round(spent / lim * 100))} ${Math.round(spent / lim * 100)}%`);
        break;
      }
    }
  }
}

const mainButtons = tx => {
  const buttons = [
    [{ text: '↩️ Undo', callback_data: `d|${tx.id}` }, { text: '🏷️ Category', callback_data: `catmenu|${tx.id}` }],
    [{ text: tx.type === 'income' ? '🔁 Make Expense' : '🔁 Make Income', callback_data: `toggle|${tx.id}` }, { text: `${modeEmoji(tx.mode)} ${tx.mode}`, callback_data: `modmenu|${tx.id}` }],
    [{ text: '➕ Add Another', callback_data: 'add' }, { text: '📅 Today', callback_data: 'today' }]
  ];
  if (WEB) buttons.push([{ text: '🌐 Open Website', url: WEB }]);
  return buttons;
};
const catButtons = id => {
  const names = Object.keys(CATS).filter(c => c !== 'Salary').concat('Other');
  const out = [];
  for (let i = 0; i < names.length; i += 2) {
    out.push(names.slice(i, i + 2).map(c => ({ text: `${catEmoji(c)} ${catLabel(c)}`, callback_data: `c|${id}|${c}` })));
  }
  out.push([{ text: '↩️ Undo Entry', callback_data: `d|${id}` }]);
  return out;
};
const modeButtons = id => [
  [{ text: '📱 UPI', callback_data: `m|${id}|UPI` }, { text: '💵 Cash', callback_data: `m|${id}|Cash` }],
  [{ text: '💳 Debit Card', callback_data: `m|${id}|Debit Card` }, { text: '💳 Credit Card', callback_data: `m|${id}|Credit Card` }],
  [{ text: '🏦 Bank', callback_data: `m|${id}|Bank` }, { text: '⬅️ Back', callback_data: `main|${id}` }]
];

async function entryMessage(uid, tx, unknown = false, fresh = false) {
  const monthRows = await rows(uid, monthStart());
  const todayRows = monthRows.filter(x => x.date === today());
  const { data: budgets } = await sb.from('budgets').select('*').eq('user_id', uid);
  const overall = (budgets || []).find(b => b.category === 'ALL');
  const monthExpense = sum(monthRows, 'expense');
  const monthIncome = sum(monthRows, 'income');
  let budgetLine = '';
  if (overall && Number(overall.amount) > 0) {
    const pct = Math.round(monthExpense / Number(overall.amount) * 100);
    const left = Math.max(Number(overall.amount) - monthExpense, 0);
    budgetLine = `\n🎯 <b>Budget</b> ${bar(pct)} ${pct}% · ${R(left)} left`;
  }
  return `${tx.type === 'income' ? '🎉' : '✅'} <b>${tx.type === 'income' ? 'Income added!' : 'Expense added!'}</b>\n` +
    `${catEmoji(tx.category)} <b>${R(tx.amount)} · ${esc(catLabel(tx.category))}</b>\n` +
    `📝 ${esc(tx.note || catLabel(tx.category))} · ${modeEmoji(tx.mode)} ${esc(tx.mode)}\n` +
    `━━━━━━━━━━━━━━\n` +
    `📅 <b>Today:</b> 🔴 ${R(sum(todayRows,'expense'))} · 🟢 ${R(sum(todayRows,'income'))}\n` +
    `🗓 <b>Month balance:</b> ${R(monthIncome - monthExpense)}${budgetLine}\n` +
    `<i>${funLine(tx)}</i>${fresh ? '\n⏰ <i>I will check in again in 1 hour.</i>' : ''}${unknown ? '\n\n🤔 <b>Which category fits best?</b>' : ''}`;
}

async function refreshEntryMessage(chat, messageId, uid, tx) {
  return tg('editMessageText', {
    chat_id: chat,
    message_id: messageId,
    text: await entryMessage(uid, tx),
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: mainButtons(tx) }
  });
}

const helpText = () => `👋 <b>Welcome to MoneyMitra!</b>\n` +
  `Just type naturally. I will understand the amount, type and category.\n\n` +
  `🍔 <code>50 idli</code> → Food expense\n` +
  `🎉 <code>1000 profit</code> → Income\n` +
  `🚗 <code>500 petrol UPI</code> → Travel expense\n` +
  `💼 <code>25000 salary bank</code> → Salary income\n` +
  `🛒 <code>1200 kirana</code> → Groceries\n` +
  `💡 <code>999 mobile recharge</code> → Bills\n\n` +
  `✨ Every entry appears on your website instantly.`;
const addText = () => `➕ <b>Add an entry</b>\nJust send it like this:\n\n` +
  `🍔 <code>50 idli</code>\n🎉 <code>1000 profit</code>\n🚗 <code>500 petrol UPI</code>\n💼 <code>25000 salary bank</code>\n\n` +
  `No forms. No dropdowns. Just type and done ⚡`;

async function sendToday(chat, uid) {
  const r = (await rows(uid, today())).filter(x => x.date === today());
  const lines = r.slice(0, 10).map(x => `${catEmoji(x.category)} ${x.type === 'income' ? '🟢 +' : '🔴 -'}${R(x.amount)} · ${esc(x.note || catLabel(x.category))}`).join('\n');
  return say(chat, `📅 <b>Today</b>\n━━━━━━━━━━━━━━\n🔴 Expenses: <b>${R(sum(r,'expense'))}</b>\n🟢 Income: <b>${R(sum(r,'income'))}</b>\n🧾 Entries: <b>${r.length}</b>${lines ? `\n\n${lines}` : '\n\nNo entries yet. Try <code>50 idli</code> 🍔'}`, { reply_markup: KB });
}
async function sendMonth(chat, uid) {
  const r = await rows(uid, monthStart()), by = {};
  r.filter(x => x.type === 'expense').forEach(x => by[x.category] = (by[x.category] || 0) + Number(x.amount));
  const totalExpense = sum(r,'expense');
  const lines = Object.entries(by).sort((a,b) => b[1]-a[1]).map(([k,v]) => {
    const pct = totalExpense ? Math.round(v / totalExpense * 100) : 0;
    return `${catEmoji(k)} <b>${esc(catLabel(k))}</b> ${R(v)}\n${bar(pct)} ${pct}%`;
  }).join('\n');
  return say(chat, `🗓 <b>This Month</b>\n━━━━━━━━━━━━━━\n🟢 Income: <b>${R(sum(r,'income'))}</b>\n🔴 Expenses: <b>${R(totalExpense)}</b>\n💰 Savings: <b>${R(sum(r,'income')-totalExpense)}</b>${lines ? `\n\n${lines}` : '\n\nNo expenses yet.'}`, { reply_markup: KB });
}
async function sendBudget(chat, uid) {
  const ex = (await rows(uid, monthStart())).filter(x => x.type === 'expense');
  const { data: b } = await sb.from('budgets').select('*').eq('user_id', uid);
  if (!b || !b.length) return say(chat, '🎯 <b>No budget yet</b>\nSet one in the Budget tab of the web app.', { reply_markup: KB });
  const lines = b.map(x => {
    const spent = ex.filter(e => x.category === 'ALL' || e.category === x.category).reduce((a,e) => a + Number(e.amount), 0);
    const pct = Number(x.amount) ? Math.round(spent / Number(x.amount) * 100) : 0;
    return `${x.category === 'ALL' ? '🎯' : catEmoji(x.category)} <b>${esc(x.category === 'ALL' ? 'Overall' : catLabel(x.category))}</b>\n${bar(pct)} ${pct}% · ${R(spent)} / ${R(x.amount)}`;
  }).join('\n\n');
  return say(chat, `🎯 <b>Your Budget</b>\n━━━━━━━━━━━━━━\n${lines}`, { reply_markup: KB });
}
async function sendLoans(chat, uid) {
  const { data: d } = await sb.from('udhar').select('*').eq('user_id', uid).eq('settled', false);
  if (!d || !d.length) return say(chat, '🤝 <b>No pending loans</b> 🎉\nAll clear!', { reply_markup: KB });
  const gave = d.filter(x => x.direction === 'gave').reduce((a,x) => a + Number(x.amount), 0);
  const took = d.filter(x => x.direction === 'took').reduce((a,x) => a + Number(x.amount), 0);
  const lines = d.map(x => `${x.direction === 'gave' ? '🟢 To receive' : '🔴 To pay'} · <b>${esc(x.person)}</b> ${R(x.amount)}`).join('\n');
  return say(chat, `🤝 <b>Pending Loans</b>\n━━━━━━━━━━━━━━\n🟢 To receive: <b>${R(gave)}</b>\n🔴 To pay: <b>${R(took)}</b>\n\n${lines}`, { reply_markup: KB });
}

async function sendReminders(chat, uid) {
  const { data } = await sb.from('notification_settings').select('enabled').eq('user_id', uid).maybeSingle();
  const enabled = !data || data.enabled !== false;
  return say(chat,
    `🔔 <b>Daily Reminders</b>\n━━━━━━━━━━━━━━\n` +
    `Status: <b>${enabled ? '🟢 ON' : '🔴 OFF'}</b>\n\n` +
    `☀️ <b>9:00 AM</b> — Morning reminder\n` +
    `🌤️ <b>2:00 PM</b> — Afternoon check-in\n` +
    `🌙 <b>9:00 PM</b> — Evening wrap-up\n\n` +
    `I will remind you to add entries and show today's total.\n⏰ Plus, 1 hour after every entry, I will check in again so you don't forget the next one.`,
    { reply_markup: { inline_keyboard: [
      [{ text: enabled ? '🔕 Turn Off' : '🔔 Turn On', callback_data: enabled ? 'notify_off' : 'notify_on' },
       { text: '🧪 Send Test', callback_data: 'notify_test' }],
      [{ text: '➕ Add Entry', callback_data: 'add' }, { text: '📅 Today', callback_data: 'today' }]
    ] } });
}
async function setReminders(chat, uid, enabled) {
  const { error } = await sb.from('notification_settings').upsert({ user_id: uid, enabled });
  if (error) {
    return say(chat, '🔔 <b>Reminders are ON by default.</b>\nThe on/off setting needs the notification database setup, but your 9 AM, 2 PM and 9 PM reminders will still arrive.', { reply_markup: KB });
  }
  return say(chat, enabled
    ? '🔔 <b>Reminders ON!</b>\n☀️ 9:00 AM · 🌤️ 2:00 PM · 🌙 9:00 PM'
    : '🔕 <b>Reminders OFF.</b>\nYou can turn them on anytime from 🔔 Reminders.', { reply_markup: KB });
}
async function sendTestReminder(chat, uid) {
  const r = (await rows(uid, today())).filter(x => x.date === today());
  return say(chat,
    `🧪 <b>Test Reminder</b>\n━━━━━━━━━━━━━━\n` +
    `This is how your daily reminder will look.\n\n` +
    `📅 <b>Today:</b> 🔴 ${R(sum(r,'expense'))} · 🟢 ${R(sum(r,'income'))} · 🧾 ${r.length} entries\n\n` +
    `Just type naturally:\n🍔 <code>50 idli</code>\n🎉 <code>1000 profit</code>`,
    { reply_markup: { inline_keyboard: [
      [{ text: '➕ Add Entry', callback_data: 'add' }, { text: '📅 Today', callback_data: 'today' }]
    ] } });
}

async function setupBot(chat) {
  await tg('setMyCommands', { commands: [
    { command: 'start', description: 'Start MoneyMitra' },
    { command: 'help', description: 'How to add entries' },
    { command: 'today', description: "Today's summary" },
    { command: 'month', description: 'Monthly summary' },
    { command: 'budget', description: 'Budget progress' },
    { command: 'loans', description: 'Pending loans' },
    { command: 'recent', description: 'Last 5 entries' },
    { command: 'export', description: 'Export CSV' },
    { command: 'reminders', description: 'Daily reminder settings' }
  ]});
  if (WEB) await tg('setChatMenuButton', { chat_id: chat, menu_button: { type: 'web_app', text: 'MoneyMitra', web_app: { url: WEB } } });
}

const rateMap = new Map();
function rateLimited(chat) {
  const now = Date.now();
  const arr = (rateMap.get(chat) || []).filter(t => now - t < 60000);
  arr.push(now); rateMap.set(chat, arr);
  return arr.length > 30;
}
async function codeLocked(chat) {
  try {
    const { data } = await sb.from('telegram_code_attempts').select('locked_until').eq('chat_id', chat).maybeSingle();
    return !!(data && data.locked_until && new Date(data.locked_until) > new Date());
  } catch (e) { return false; }
}
async function codeFailed(chat) {
  try {
    const { data } = await sb.from('telegram_code_attempts').select('attempts').eq('chat_id', chat).maybeSingle();
    const attempts = (data?.attempts || 0) + 1;
    const locked_until = attempts >= 5 ? new Date(Date.now() + 15 * 60000).toISOString() : null;
    await sb.from('telegram_code_attempts').upsert({ chat_id: chat, attempts: locked_until ? 0 : attempts, locked_until, updated_at: new Date().toISOString() });
    return !!locked_until;
  } catch (e) { return false; }
}
async function handlePhoto(m) {
  const chat = m.chat.id;
  const { data: link } = await sb.from('telegram_links').select('user_id').eq('chat_id', chat).maybeSingle();
  if (!link) return say(chat, '🔗 <b>Connect your account first</b>\nOpen the web app → Settings → Telegram.', { reply_markup: KB });
  const uid = link.user_id;
  await tg('sendChatAction', { chat_id: chat, action: 'typing' });
  try {
    const photo = m.photo[m.photo.length - 1];
    const fileRes = await (await fetch(API + 'getFile?file_id=' + encodeURIComponent(photo.file_id))).json();
    if (!fileRes.ok) throw new Error('photo download failed');
    const imgUrl = `https://api.telegram.org/file/bot${TOKEN}/${fileRes.result.file_path}`;
    const form = new FormData();
    form.append('url', imgUrl);
    form.append('OCREngine', '2');
    form.append('scale', 'true');
    let ocr = await (await fetch('https://api.ocr.space/parse/image', {
      method: 'POST',
      headers: { apikey: process.env.OCR_SPACE_API_KEY || 'helloworld' },
      body: form
    })).json();
    let text = (ocr.ParsedResults && ocr.ParsedResults[0] && ocr.ParsedResults[0].ParsedText) || '';
    if (!/(?:₹|rs\.?|inr)\s*\d/i.test(text)) {
      const form2 = new FormData();
      form2.append('url', imgUrl);
      form2.append('OCREngine', '1');
      form2.append('scale', 'true');
      form2.append('isTable', 'true');
      ocr = await (await fetch('https://api.ocr.space/parse/image', {
        method: 'POST',
        headers: { apikey: process.env.OCR_SPACE_API_KEY || 'helloworld' },
        body: form2
      })).json();
      const text2 = (ocr.ParsedResults && ocr.ParsedResults[0] && ocr.ParsedResults[0].ParsedText) || '';
      if (text2.trim()) text = text + '\n' + text2;
    }
    if (!text.trim()) return say(chat, '📸 <b>Photo ma text vachayu nahi.</b>\nClear screenshot moklo, athva entry lakhi ne moklo jem ke <code>500 petrol upi</code>', { reply_markup: KB });

    const lines = text.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const clean = text.replace(/,/g, '');
    let amounts = [...clean.matchAll(/(?:₹|rs\.?|inr|\u20b9|\?)\s*(\d+(?:\.\d{1,2})?)/gi)].map(x => Number(x[1])).filter(x => x > 0 && x < 10000000);
    if (!amounts.length) {
      amounts = clean.split(/\r?\n/).map(l => l.trim())
        .filter(l => /^\D{0,3}\d+(?:\.\d{1,2})?\D{0,3}$/.test(l) && !/\d{6,}/.test(l))
        .map(l => Number((l.match(/\d+(?:\.\d{1,2})?/) || [0])[0]))
        .filter(x => x > 0 && x < 10000000);
    }
    const decimalAmounts = [...clean.matchAll(/(\d+)\.(\d{2})\b/g)]
      .map(x => ({ v: Number(x[1] + '.' + x[2]), raw: x[1] }))
      .filter(x => x.v > 0 && x.v < 10000000 && x.raw.length <= 7);
    let amount = 0;
    if (decimalAmounts.length) {
      amount = decimalAmounts[0].v;
      // OCR often reads the ₹ symbol as digit 7 (₹60.00 -> 760.00)
      const raw = decimalAmounts[0].raw;
      // The big amount line starts with ₹, which OCR reads as 7:
      // ₹60.00 -> "760.00", real ₹760.00 -> "7760.00". Strip one leading 7.
      if (raw.length > 1 && raw.startsWith('7')) amount = Number(raw.slice(1) + '.' + String(amount.toFixed(2)).split('.')[1]);
    } else if (amounts.length) {
      amount = amounts[0];
    }
    if (!amount) return say(chat, '📸 <b>Photo ma amount malyo nahi.</b>\nAmount clear dekhay evo screenshot moklo.', { reply_markup: KB });

    const low = text.toLowerCase();
    const income = /received|credited|payment received|money received|aavya|malya/.test(low) && !/paid to|payment successful|sent to|debited/.test(low);
    const bankIdx = lines.findIndex(l => /banking name/i.test(l));
    const nameLine = (bankIdx >= 0 ? lines.slice(bankIdx + 1, bankIdx + 3).join(' ') : '') || lines.find(l => /paid to|sent to|received from|to:/i.test(l)) || lines.find(l => /^[a-z][a-z .&'-]{2,40}$/i.test(l) && !/payment|successful|transaction|upi|bank|google pay|phonepe|paytm|bhim/i.test(l)) || '';
    const name = nameLine.replace(/^(paid to|sent to|received from|to:)\s*/i, '').replace(/transaction id.*$/i, '').trim().slice(0, 60);
    const dateMatch = text.match(/(\d{1,2})(?:st|nd|rd|th)?[\s\/-](jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s\/-](\d{2,4})/i) || text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    let date = today();
    if (dateMatch) {
      const months = { jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11 };
      const yr = Number(dateMatch[3]) < 100 ? 2000 + Number(dateMatch[3]) : Number(dateMatch[3]);
      const d = isNaN(Number(dateMatch[2])) ? new Date(yr, months[dateMatch[2].slice(0,3).toLowerCase()], Number(dateMatch[1])) : new Date(Number(dateMatch[3]), Number(dateMatch[2]) - 1, Number(dateMatch[1]));
      if (!isNaN(d)) date = d.toLocaleDateString('en-CA');
    }
    const timeMatch = text.match(/(\d{1,2}:\d{2}\s*(?:am|pm)?)/i);
    const note = (name || (income ? 'Payment received' : 'Payment')) + (timeMatch ? ' · ' + timeMatch[1] : '');
    const { data: customRows } = await sb.from('categories').select('name').eq('user_id', uid);
    const parsed = parse(amount + ' ' + note + ' upi', (customRows || []).map(x => x.name));
    const category = income ? 'Other' : (parsed ? parsed.category : 'Other');
    const { data: tx, error } = await sb.from('transactions')
      .insert({ user_id: uid, type: income ? 'income' : 'expense', amount, category, mode: 'UPI', note, date })
      .select().single();
    if (error) return say(chat, '❌ <b>Could not save:</b> ' + esc(error.message), { reply_markup: KB });
    await tg('setMessageReaction', { chat_id: chat, message_id: m.message_id, reaction: [{ type: 'emoji', emoji: income ? '🎉' : '👍' }] }).catch(() => {});
    return say(chat, `📸 <b>Screenshot mathi entry thai gai!</b>\n${income ? '🟢' : '🔴'} ${R(amount)} · ${esc(catLabel(category))} · UPI\n📝 ${esc(note)}\n📅 ${date}`, { reply_markup: { inline_keyboard: mainButtons(tx) } });
  } catch (e) {
    console.error(e);
    return say(chat, '📸 <b>Screenshot vachvama problem aavi.</b>\nFari try karo, athva entry lakhi ne moklo.', { reply_markup: KB });
  }
}


async function handle(u) {
  if (u.callback_query) {
    const q = u.callback_query, chat = q.message.chat.id;
    const { data: l } = await sb.from('telegram_links').select('user_id').eq('chat_id', chat).maybeSingle();
    if (!l) return tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Please connect your account first.' });
    const uid = l.user_id;
    const parts = String(q.data || '').split('|');
    const action = parts[0], id = parts[1];

    if (action === 'add') await say(chat, addText(), { reply_markup: KB });
    else if (action === 'notify_on') await setReminders(chat, uid, true);
    else if (action === 'notify_off') await setReminders(chat, uid, false);
    else if (action === 'notify_test') await sendTestReminder(chat, uid);
    else if (action === 'reminders') await sendReminders(chat, uid);
    else if (action === 'today') await sendToday(chat, uid);
    else if (action === 'month') await sendMonth(chat, uid);
    else if (action === 'budget') await sendBudget(chat, uid);
    else if (action === 'loans') await sendLoans(chat, uid);
    else if (action === 'd') {
      await sb.from('transactions').delete().eq('id', id).eq('user_id', uid);
      await tg('editMessageText', { chat_id: chat, message_id: q.message.message_id, text: '↩️ <b>Entry removed.</b>\nNo worries, mistakes happen 🙂', parse_mode: 'HTML' });
    } else {
      const { data: tx } = await sb.from('transactions').select('*').eq('id', id).eq('user_id', uid).maybeSingle();
      if (!tx) {
        await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'This entry is no longer available.' });
        return;
      }
      if (action === 'catmenu') {
        await tg('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: { inline_keyboard: catButtons(id) } });
      } else if (action === 'modmenu') {
        await tg('editMessageReplyMarkup', { chat_id: chat, message_id: q.message.message_id, reply_markup: { inline_keyboard: modeButtons(id) } });
      } else if (action === 'main') {
        await refreshEntryMessage(chat, q.message.message_id, uid, tx);
      } else if (action === 'c') {
        const cat = parts.slice(2).join('|');
        const { data: updated } = await sb.from('transactions').update({ category: cat }).eq('id', id).eq('user_id', uid).select().single();
        await refreshEntryMessage(chat, q.message.message_id, uid, updated || { ...tx, category: cat });
      } else if (action === 'm') {
        const mode = parts.slice(2).join('|');
        const { data: updated } = await sb.from('transactions').update({ mode }).eq('id', id).eq('user_id', uid).select().single();
        await refreshEntryMessage(chat, q.message.message_id, uid, updated || { ...tx, mode });
      } else if (action === 'toggle') {
        const type = tx.type === 'income' ? 'expense' : 'income';
        let category = tx.category;
        if (type === 'income' && category !== 'Salary') category = 'Other';
        if (type === 'expense' && category === 'Salary') category = 'Other';
        const { data: updated } = await sb.from('transactions').update({ type, category }).eq('id', id).eq('user_id', uid).select().single();
        await refreshEntryMessage(chat, q.message.message_id, uid, updated || { ...tx, type, category });
      }
    }
    return tg('answerCallbackQuery', { callback_query_id: q.id });
  }

  const m = u.message;
  if (m && m.photo) return handlePhoto(m);
  if (!m || !m.text) return;
  const chat = m.chat.id, text = m.text.trim();
  if (rateLimited(chat)) return say(chat, '⏳ <b>Too many messages.</b>\nPlease wait a minute and try again.', { reply_markup: KB });

  if (text.startsWith('/start')) {
    await setupBot(chat);
    const code = text.split(' ')[1];
    if (code) {
      if (await codeLocked(chat)) return say(chat, '🔒 <b>Too many wrong codes.</b>\nPlease try again after 15 minutes.', { reply_markup: KB });
      const { data: l } = await sb.from('telegram_links').select('user_id, code_expires_at').eq('code', code).maybeSingle();
      const expired = !l || (l.code_expires_at && new Date(l.code_expires_at) < new Date());
      if (expired) {
        const locked = await codeFailed(chat);
        return say(chat, locked ? '🔒 <b>Too many wrong codes.</b>\nPlease try again after 15 minutes.' : '❌ <b>This code is invalid or expired.</b>\nCodes work for 10 minutes. Generate a new code in the web app.', { reply_markup: KB });
      }
      await sb.from('telegram_code_attempts').delete().eq('chat_id', chat);
      await sb.from('telegram_links').update({ chat_id: null }).eq('chat_id', chat);
      await sb.from('telegram_links').update({ chat_id: chat, code: null, code_expires_at: null }).eq('user_id', l.user_id);
      return say(chat, `🎉 <b>Telegram connected!</b>\n\n${helpText()}`, { reply_markup: KB });
    }
    return say(chat, `${helpText()}\n\n🔗 Connect your account from <b>Settings → Telegram</b> in the web app.`, { reply_markup: KB });
  }

  const { data: link } = await sb.from('telegram_links').select('user_id').eq('chat_id', chat).maybeSingle();
  if (!link) return say(chat, '🔗 <b>Connect your account first</b>\nOpen the web app → Settings → Telegram.', { reply_markup: KB });
  const uid = link.user_id;
  const cmd = text.toLowerCase().replace(/^[^a-z/]+/, '').replace(/^\//, '').split('@')[0].split(' ')[0];

  if (cmd === 'help') return say(chat, helpText(), { reply_markup: KB });
  if (['reminders','reminder','notify','notification','notifications'].includes(cmd)) return sendReminders(chat, uid);
  if (cmd === 'add') return say(chat, addText(), { reply_markup: KB });
  if (cmd === 'today') return sendToday(chat, uid);
  if (cmd === 'month') return sendMonth(chat, uid);
  if (cmd === 'budget') return sendBudget(chat, uid);
  if (cmd === 'udhar' || cmd === 'loans') return sendLoans(chat, uid);
  if (cmd === 'recent') {
    const r = (await rows(uid, '2000-01-01')).slice(0, 5);
    return say(chat, r.length ? '🕘 <b>Last 5 entries</b>\n━━━━━━━━━━━━━━\n' + r.map(x => `${catEmoji(x.category)} ${x.type === 'income' ? '🟢 +' : '🔴 -'}${R(x.amount)} · ${esc(x.note || catLabel(x.category))}\n${x.date} · ${esc(x.mode)}`).join('\n') : 'No entries yet. Try <code>50 idli</code> 🍔', { reply_markup: KB });
  }
  if (cmd === 'export') {
    const r = await rows(uid, '2000-01-01');
    const csv = 'date,type,amount,category,mode,note\n' + r.map(x => [x.date, x.type, x.amount, x.category, x.mode, `"${(x.note || '').replace(/"/g, '""')}"`].join(',')).join('\n');
    const f = new FormData();
    f.append('chat_id', String(chat));
    f.append('document', new Blob([csv], { type: 'text/csv' }), 'expenses.csv');
    return fetch(API + 'sendDocument', { method: 'POST', body: f });
  }


  if (/^petrol\b/i.test(text.trim())) {
    const nums = [...text.replace(/,/g, '').matchAll(/\d+(?:\.\d+)?/g)].map(x => Number(x[0]));
    if (nums.length < 3) return say(chat, '⛽ Write like: <code>petrol 500 95.5 12450</code>\n(amount, price per litre, odometer km). Full tank hoy to chhelle <code>full</code> lakho.', { reply_markup: KB });
    const [amount, price, odometer] = nums;
    const full_tank = /full/i.test(text);
    const { error } = await sb.from('petrol_fills').insert({ user_id: uid, date: today(), amount, price, odometer, full_tank });
    if (error) return say(chat, '❌ <b>Could not save petrol:</b> ' + esc(error.message), { reply_markup: KB });
    await sb.from('transactions').insert({ user_id: uid, type: 'expense', amount, category: 'Travel', mode: 'UPI', note: 'Petrol ' + (amount / price).toFixed(2) + ' L', date: today() });
    const { data: fills } = await sb.from('petrol_fills').select('*').eq('user_id', uid).order('odometer', { ascending: true });
    let totalKm = 0, totalLitres = 0, lastFull = null;
    (fills || []).forEach(f => {
      const litres = Number(f.amount) / Number(f.price);
      if (f.full_tank) {
        if (lastFull) { const km = Number(f.odometer) - lastFull.odo; const used = lastFull.pending + litres; if (km > 0 && used > 0) { totalKm += km; totalLitres += used; } }
        lastFull = { odo: Number(f.odometer), pending: 0 };
      } else if (lastFull) lastFull.pending += litres;
    });
    const avg = totalLitres > 0 ? totalKm / totalLitres : 0;
    return say(chat, `⛽ <b>Petrol added!</b>\n${R(amount)} · ${(amount / price).toFixed(2)} litre · ${R(price)}/litre\n🛵 Odometer: ${odometer.toLocaleString('en-IN')} km${full_tank ? ' · Full tank' : ''}${avg ? `\n📊 Bike average: <b>${avg.toFixed(1)} km/litre</b>\n🛣️ Aa petrol ma andaje <b>${Math.round(amount / price * avg)} km</b> chalse` : '\n📊 Average mate biju full tank joie chhe.'}`, { reply_markup: KB });
  }

  if (/\bemi\b/i.test(text)) {
    const amtMatch = text.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(k|hajar|hazaar|lakh|lac)?/i);
    const amount = amtMatch ? Number(amtMatch[1]) * (/k|hajar|hazaar/i.test(amtMatch[2]||'') ? 1000 : /lakh|lac/i.test(amtMatch[2]||'') ? 100000 : 1) : 0;
    const { data: loans } = await sb.from('loans').select('*').eq('user_id', uid).order('id', { ascending: false });
    if (!loans || !loans.length) return say(chat, '🏦 <b>No bank loan added yet.</b>\nAdd your loan in the web app → Loans → Add bank loan.', { reply_markup: KB });
    const low = text.toLowerCase();
    const loan = loans.find(l => low.includes(String(l.name).toLowerCase())) || loans.find(l => low.includes(String(l.type||'').toLowerCase().replace(' loan',''))) || (loans.length === 1 ? loans[0] : null);
    if (!loan) return say(chat, '🏦 <b>Which loan?</b>\nWrite like: <code>emi 10624 ' + esc(loans[0].name.toLowerCase()) + '</code>\nYour loans: ' + loans.map(l => esc(l.name)).join(', '), { reply_markup: KB });
    if (!(amount > 0)) return say(chat, '🏦 Write EMI amount like: <code>emi 10624 ' + esc(loan.name.toLowerCase()) + '</code>', { reply_markup: KB });
    const mode = /upi|gpay|phonepe|paytm/i.test(text) ? 'UPI' : /bank|neft|imps/i.test(text) ? 'Bank' : /cash|rokda/i.test(text) ? 'Cash' : 'Bank';
    const { error: e1 } = await sb.from('loan_payments').insert({ user_id: uid, loan_id: loan.id, amount, date: today(), mode });
    if (e1) return say(chat, '❌ <b>Could not save EMI:</b> ' + esc(e1.message), { reply_markup: KB });
    await sb.from('transactions').insert({ user_id: uid, type: 'expense', amount, category: 'Bills', mode, note: 'EMI - ' + loan.name, date: today() });
    const { data: pays } = await sb.from('loan_payments').select('amount').eq('loan_id', loan.id);
    const paid = (pays || []).reduce((a, x) => a + Number(x.amount || 0), 0);
    const r = Number(loan.rate) / 1200, n = Number(loan.months);
    const emi = r > 0 ? Number(loan.amount) * r * Math.pow(1 + r, n) / (Math.pow(1 + r, n) - 1) : Number(loan.amount) / n;
    const remaining = Math.max(emi * n - paid, 0);
    return say(chat, `✅ <b>EMI paid!</b>\n🏦 ${esc(loan.name)} · ${R(amount)} · ${mode}\n📉 Remaining: <b>${R(remaining)}</b> (${Math.ceil(remaining / emi)} EMI left)`, { reply_markup: KB });
  }

  const { data: customRows } = await sb.from('categories').select('name').eq('user_id', uid);
  const p = parse(text, (customRows || []).map(x => x.name));
  if (!p) return say(chat, `🤔 <b>I could not understand that.</b>\n\n${addText()}`, { reply_markup: KB });

  await tg('sendChatAction', { chat_id: chat, action: 'typing' });
  const { data: tx, error } = await sb.from('transactions')
    .insert({ user_id: uid, type: p.type, amount: p.amount, category: p.category, mode: p.mode, note: p.note, date: today() })
    .select().single();
  if (error) return say(chat, '❌ <b>Could not save:</b> ' + esc(error.message), { reply_markup: KB });

  await tg('setMessageReaction', {
    chat_id: chat,
    message_id: m.message_id,
    reaction: [{ type: 'emoji', emoji: p.type === 'income' ? '🎉' : '👍' }]
  }).catch(() => {});

  await say(chat, await entryMessage(uid, tx, p.unknown, true), {
    reply_markup: { inline_keyboard: p.unknown && p.type === 'expense' ? catButtons(tx.id) : mainButtons(tx) }
  });
  if (p.type === 'expense') await alerts(uid, chat, p.category, p.amount);
}

module.exports = async (req, res) => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret) {
    const given = String(req.headers['x-telegram-bot-api-secret-token'] || '');
    const a = Buffer.from(given), b = Buffer.from(secret);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return res.status(401).send('unauthorized');
  }
  try { if (req.method === 'POST') await handle(req.body); } catch (e) { console.error(e); }
  res.status(200).send('ok');
};

module.exports.parse = parse;
