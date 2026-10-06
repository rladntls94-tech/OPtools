/* 펄 상점 공지 크로스체크 — core (parse excel rows + notice HTML, compare) */
(function (G) {
  'use strict';

  // ---------- text utils ----------
  const SP = /[\s 　  ​]+/g;
  function norm(s) {
    if (s == null) return '';
    return String(s).normalize('NFKC').replace(/[’‘`]/g, "'").replace(/[“”]/g, '"')
      .replace(/[～〜]/g, '~').replace(SP, ' ').trim();
  }
  function key(s) { return norm(s).toLowerCase().replace(/[\s.,·:;!！?？'"()\[\]【】「」-]/g, ''); }
  function lev(a, b) {
    if (a === b) return 0; const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let p = Array.from({ length: n + 1 }, (_, i) => i), c = new Array(n + 1);
    for (let i = 1; i <= m; i++) { c[0] = i; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); [p, c] = [c, p]; }
    return p[n];
  }
  function sim(a, b) { a = key(a); b = key(b); if (!a && !b) return 1; return 1 - lev(a, b) / Math.max(a.length, b.length); }
  function lines(v) { return v == null ? [] : String(v).split(/\r?\n/).map(norm).filter(x => x); }
  function blank(v) { return v == null || norm(v) === '' || norm(v) === '-'; }

  // ---------- language ----------
  const LANGS = ['KR', 'EN', 'DE', 'FR', 'JP'];
  const L = {
    base: /^(구성품|contents?|構成品|パッケージの構成品|inhalte?|contenus?)$/i,
    bonus: /^(보너스|bonus|ボーナス)$/i,
    pearl: /펄|pearls?|perlen?|perles?|パール/i,
    silver: /은화|silver|silber|argent|シルバー/i,
    periodLabel: /판매\s*기간|할인\s*기간|sales? period|販売期間|verkaufszeitraum|période de vente/i,
    limitLabel: /구매\s*제한|purchase (restriction|limit)|購入制限|kaufeinschränkung|kauflimit|restriction d.achat|limite d.achat/i,
    afterMaint: /정기\s*점검\s*후|after (the )?maintenance|メンテナンス後|nach der wartung|après la maintenance/i,
    permanent: /상시|permanent|常時|permanente|dauerhaft|toujours disponible/i,
    beforeMaint: /점검\s*전|before (the )?maintenance|メンテナンス前|bis zur wartung|avant la maintenance|jusqu'au/i,
    scope: [['가문', /가문|family|familie|famille|家門/i], ['계정', /계정|account|konto|compte|アカウント/i], ['캐릭', /캐릭|character|charakter|personnage|キャラクター/i]],
    reset: [['주간', /매주|weekly|every (week|monday)|毎週|wöchentlich|jede[nr]? (woche|montag)|chaque semaine|tous les lundis|hebdo/i],
      ['일간', /매일|daily|every day|毎日|täglich|jeden tag|chaque jour|tous les jours/i],
      ['월간', /매월|monthly|every month|毎月|monatlich|jeden monat|chaque mois|tous les mois/i],
      ['없음', /초기화\s*없음|no (scheduled )?reset|there is no|初期化無し|初期化なし|nicht geplant|kein zurücksetzen|pas de réinitialisation|aucune réinitialisation/i]],
    belgium: /벨기에|belgi|ベルギー/i,
    shai: /샤이|shai|シャイ/i,
    coupon: /쿠폰|coupon|クーポン|gutschein|bon de réduction/i,
  };
  const RESET_KR = { '주간': '매주 월요일 자정에 초기화', '없음': '기간 초기화 없음', '일간': '매일 자정에 초기화', '월간': '매월 1일 자정에 초기화' };
  const SCOPE_KR = { '가문': '가문', '계정': '계정', '캐릭': '캐릭터' };

  // ---------- dates ----------
  const WD = { KR: '일월화수목금토', JP: '日月火水木金土', EN: ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] };
  const MON = {
    EN: ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'],
    DE: ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'],
    FR: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  };
  function monIdx(lang, w) {
    w = w.toLowerCase().replace(/\.$/, '');
    for (const arr of [MON[lang] || [], MON.EN, MON.DE, MON.FR]) { const i = arr.findIndex(m => m === w || (w.length >= 3 && m.startsWith(w))); if (i >= 0) return i + 1; }
    return 0;
  }
  // returns [{y,m,d,wd,time,idx,raw}]
  function findDates(text, lang, defYear) {
    text = norm(text); const out = [];
    const T = '(?:\\s*(\\d{1,2})\\s*[:h]\\s*(\\d{2})(?:\\s*uhr)?)?';
    const res = [
      // KR / JP: 2026년 10월 1일(목) 06:00   2026年10月1日(木) 06:00   (year optional)
      [new RegExp('(?:(\\d{4})\\s*[년年]\\s*)?(\\d{1,2})\\s*[월月]\\s*(\\d{1,2})\\s*[일日](?:\\s*\\(\\s*([^)\\s]{1,4})\\s*\\))?' + T, 'g'), m => ({ y: m[1], m: m[2], d: m[3], wd: m[4], hh: m[5], mm: m[6] })],
      // DE / FR: 1. Oktober 2026 06:00 Uhr   1er octobre 2026 06h00
      [new RegExp('(?<!\\d)(\\d{1,2})(?:\\.|er)?\\s+([A-Za-zÀ-ÿ]{3,9})\\.?\\s*(\\d{4})?' + T, 'g'), m => ({ d: m[1], mon: m[2], y: m[3], hh: m[4], mm: m[5] })],
      // EN: October 1, 2026 (Thu.) 06:00
      [new RegExp('\\b([A-Za-z]{3,9})\\.?\\s+(\\d{1,2})(?!\\d)(?:st|nd|rd|th)?,?\\s*(\\d{4})?(?:\\s*\\(\\s*([A-Za-z]{2,4})\\.?\\s*\\))?' + T, 'g'), m => ({ mon: m[1], d: m[2], y: m[3], wd: m[4], hh: m[5], mm: m[6] })],
      // numeric 2026-10-01 06:00 / 2026.10.01
      [new RegExp('(\\d{4})[-./](\\d{1,2})[-./](\\d{1,2})' + T, 'g'), m => ({ y: m[1], m: m[2], d: m[3], hh: m[4], mm: m[5] })],
    ];
    const taken = [];
    for (const [re, f] of res) {
      let m; re.lastIndex = 0;
      while ((m = re.exec(text))) {
        const s = m.index, e = s + m[0].length;
        if (taken.some(([a, b]) => s < b && e > a)) continue;
        const r = f(m); let mo = r.m ? +r.m : (r.mon ? monIdx(lang, r.mon) : 0);
        if (!mo || mo > 12 || +r.d < 1 || +r.d > 31) continue;
        taken.push([s, e]);
        const y = r.y ? +r.y : defYear;
        out.push({ y, m: mo, d: +r.d, wd: r.wd || null, time: r.hh != null ? String(r.hh).padStart(2, '0') + ':' + r.mm : null, idx: s, raw: m[0].trim(), yearGiven: !!r.y });
      }
    }
    return out.sort((a, b) => a.idx - b.idx);
  }
  function wdCheck(dt, lang) {
    if (!dt.wd || !dt.y) return null;
    const real = new Date(Date.UTC(dt.y, dt.m - 1, dt.d)).getUTCDay();
    const w = dt.wd.replace(/\./g, '').toLowerCase();
    let got = -1;
    if (WD.KR.includes(w[0]) && w.length <= 2) got = WD.KR.indexOf(w[0]);
    else if (WD.JP.includes(w[0])) got = WD.JP.indexOf(w[0]);
    else { got = WD.EN.findIndex(x => w.startsWith(x)); }
    if (got < 0) return null;
    return got === real ? null : { expected: (lang === 'JP' ? WD.JP[real] : lang === 'EN' ? WD.EN[real] : WD.KR[real]), got: dt.wd };
  }
  function serialToParts(v) {
    if (typeof v === 'number' && v > 20000 && v < 80000) {
      const ms = Math.round((v - 25569) * 86400 * 1000 / 60000) * 60000; const d = new Date(ms);
      return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), time: String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0') };
    }
    if (v instanceof Date) return { y: v.getFullYear(), m: v.getMonth() + 1, d: v.getDate(), time: String(v.getHours()).padStart(2, '0') + ':' + String(v.getMinutes()).padStart(2, '0') };
    return null;
  }
  function fmtD(p) { if (!p) return '-'; if (p === '상시') return '상시'; return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}` + (p.time ? ' ' + p.time : ''); }
  function sameDay(a, b) { return a && b && a.y === b.y && a.m === b.m && a.d === b.d; }

  // ---------- items ----------
  function parseItem(s) {
    let t = norm(s).replace(/^[-•·■▶▷※]\s*/, '');
    let m;
    if ((m = t.match(/^(\d+)\s*[x×]\s+(.+)$/i))) return { name: m[2].trim(), qty: +m[1], raw: t };
    if ((m = t.match(/^(.+?)\s*[x×]\s*(\d+)$/i))) return { name: m[1].trim(), qty: +m[2], raw: t };
    if ((m = t.match(/^(.+?)\s*(\d+)\s*(개|個|stk\.?|pcs?\.?)$/i))) return { name: m[1].trim(), qty: +m[2], raw: t };
    return { name: t, qty: null, raw: t };
  }
  const SELECT_HDR = /선택|select|choose|wählt|au choix|選択|重複/i;
  function parseSelect(v) {
    const ls = String(v == null ? '' : v).split(/\r?\n/).map(norm);
    const nonEmpty = ls.filter(x => x);
    if (!nonEmpty.length) return null;
    let header = null, rest = nonEmpty;
    if (SELECT_HDR.test(nonEmpty[0]) && !/^[-•]/.test(nonEmpty[0])) { header = nonEmpty[0]; rest = nonEmpty.slice(1); }
    const dashed = rest.some(x => /^[-•]/.test(x));
    const groups = [], items = [];
    for (const x of rest) {
      if (dashed && !/^[-•]/.test(x)) { groups.push(x.replace(/^■\s*/, '').replace(/\s*:$/, '')); continue; }
      items.push(parseItem(x));
    }
    return { header, groups, items };
  }

  // ---------- excel sheet ----------
  function colLetter(i) { let s = ''; i++; while (i) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }
  function parseSheet(name, rows) {
    // header row: contains '명칭'
    let hr = -1;
    for (let i = 0; i < Math.min(rows.length, 10); i++) if ((rows[i] || []).some(v => norm(v) === '명칭')) { hr = i; break; }
    if (hr < 0) return { name, ok: false, reason: '헤더(명칭) 행을 찾을 수 없음' };
    const H = rows[hr].map(norm);
    const idx = k => H.findIndex(v => v === k);
    const c = { week: idx('주차'), name: idx('명칭'), base: idx('기본상품'), bonus: idx('증정상품'), sel: idx('선택상품'), limit: idx('구매제한'), normal: idx('정상가'), sale: idx('할인가'), rate: idx('할인율'), end: idx('판매'), dend: idx('할인'), cat: idx('카테고리'), note: idx('비고') };
    if (c.week < 0 || c.name < 0) return { name, ok: false, reason: '주차/명칭 열을 찾을 수 없음' };
    let lang = null;
    for (let i = 0; i < hr; i++) for (const v of rows[i] || []) { const n = norm(v).toUpperCase(); if (LANGS.includes(n)) lang = n; }
    if (!lang) { const m = name.match(/(?:^|_)(KR|EN|DE|FR|JP)(?:_|$)/i); lang = m ? m[1].toUpperCase() : 'KR'; }
    const tr = (r, i) => { const t = r[i + 1]; return lang !== 'KR' && !blank(t) ? t : r[i]; };
    const products = [], sections = [];
    let curSection = null;
    for (let i = hr + 1; i < rows.length; i++) {
      const r = rows[i] || []; const wk = r[c.week]; const nm = r[c.name];
      const start = serialToParts(wk);
      if (!start) {
        // section row: text in week col, name col empty
        const rest = r.filter((v, j) => j !== c.week && j !== c.name && j !== c.week + 1 && !blank(v));
        if (!blank(wk) && typeof wk === 'string' && !rest.length) {
          const t = lang !== 'KR' && !blank(nm) ? nm : (lang !== 'KR' && !blank(r[c.week + 1]) ? r[c.week + 1] : wk);
          curSection = { title: norm(t), titleKR: norm(wk), row: i + 1 }; sections.push(curSection);
        }
        continue;
      }
      if (blank(nm)) continue;
      const endRaw = r[c.end], dendRaw = r[c.dend];
      const end = serialToParts(endRaw) || (norm(endRaw) === '상시' ? '상시' : null);
      const dend = serialToParts(dendRaw) || (norm(dendRaw) === '상시' ? '상시' : null);
      const num = v => { if (typeof v === 'number') return v; const s = norm(v).replace(/[,\s]/g, ''); return /^\d+(\.\d+)?$/.test(s) ? +s : null; };
      let rate = num(r[c.rate]); if (rate != null && rate > 1) rate = rate / 100;
      const limRaw = norm(r[c.limit]);
      let limit = null;
      if (limRaw && limRaw !== '-') {
        if (limRaw === '없음') limit = { none: true, raw: limRaw };
        else { const m = limRaw.match(/^(가문|계정|캐릭(?:터)?)\s*\/?\s*(\d+)\s*\/?\s*(없음|주간|일간|월간)?$/); limit = m ? { scope: m[1].startsWith('캐릭') ? '캐릭' : m[1], n: +m[2], reset: m[3] || '없음', raw: limRaw } : { raw: limRaw, unparsed: true }; }
      }
      const cat = lines(r[c.cat]);
      products.push({
        row: i + 1, sheet: name, lang,
        name: norm(tr(r, c.name)), nameKR: norm(r[c.name]),
        base: lines(tr(r, c.base)).map(parseItem), bonus: lines(tr(r, c.bonus)).map(parseItem),
        select: parseSelect(tr(r, c.sel)),
        limit, normal: num(r[c.normal]), sale: num(r[c.sale]), rate,
        start, end, dend, cat, silver: cat.some(x => /은화/.test(x)) || /은화\]/.test(norm(r[c.name])),
        notes: lines(r[c.note]), section: curSection ? curSection.title : null,
        cell: col => colLetter(c[col]) + (i + 1),
      });
    }
    // sheet date from name
    const m = name.match(/(\d{2})(\d{2})(\d{2})/);
    const date = m ? { y: 2000 + +m[1], m: +m[2], d: +m[3] } : (products[0] && products[0].start);
    return { name, ok: true, lang, products, sections, date };
  }

  // ---------- notice ----------
  function getRoot(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return doc.querySelector('.contents_area') || doc.body;
  }
  function txt(el) { return el ? norm(el.textContent) : ''; }
  function parseNotice(html) {
    const root = getRoot(html);
    const out = { products: [], headers: [], toc: [], intro: '', allText: norm(root.textContent) };
    const toc = root.querySelector('.table_contents');
    if (toc) out.toc = [...toc.querySelectorAll('li, p, a')].map(txt).filter(x => /^\d+\s*[.)]/.test(x)).map(x => x.replace(/^\d+\s*[.)]\s*/, '')).filter((x, i, a) => a.indexOf(x) === i);
    if (toc && !out.toc.length) out.toc = (toc.innerText || toc.textContent).split(/\n/).map(norm).filter(x => /^\d+\s*[.)]/.test(x)).map(x => x.replace(/^\d+\s*[.)]\s*/, ''));
    const nodes = root.querySelectorAll('.tpl_title_bullet, .tpl_shop_title, .tpl_shop_product_set, ul, ol, a');
    let pendingPeriod = null, pendingTitle = null, pendingDescs = null, curHeader = null, last = null;
    const inSet = el => el.closest('.tpl_shop_product_set');
    for (const el of nodes) {
      if (el.closest('.table_contents')) continue;
      if (el.matches('.tpl_title_bullet')) { curHeader = txt(el.querySelector('.title') || el); out.headers.push(curHeader); last = null; continue; }
      if (el.matches('.tpl_shop_title')) {
        const t = [...el.querySelectorAll(':scope > p.title')].find(x => txt(x)); const descs = [...el.querySelectorAll(':scope > p.desc')].map(txt);
        if (!t && !descs.length) continue;
        if (!out.intro && descs.length && !out.products.length && !out.headers.length) { out.intro = descs.join(' '); }
        const per = descs.find(d => L.periodLabel.test(d)) || null;
        if (t || per) { pendingTitle = t ? txt(t) : pendingTitle; pendingPeriod = per; pendingDescs = descs; }
        continue;
      }
      if (el.matches('.tpl_shop_product_set')) {
        const big = el.querySelector('.list_item.big') || el;
        const names = [...big.querySelectorAll('.item_name_wrap')].map(txt).filter(x => x);
        if (!names.length) continue; // 빈 템플릿(이미지만 있는 세트) 무시
        const name = names.join(' ');
        const ps = big.querySelector('.price_side');
        const badge = ps && ps.querySelector('.percent_badge');
        const del = ps && ps.querySelector('del');
        const orange = ps && (ps.querySelector('.price_orange') || ps.querySelector('.price'));
        const priceText = txt(ps);
        const store = /[$€£¥₩]|USD|EUR|JPY|KRW/.test(priceText);
        const numOf = s => {
          s = norm(s);
          if (store) { const m = s.match(/\d[\d,.\s]*/); if (!m) return null; let v = m[0].replace(/\s/g, ''); if (/,\d{2}$/.test(v)) v = v.replace(/\./g, '').replace(',', '.'); else v = v.replace(/,/g, ''); return parseFloat(v); }
          const m = s.match(/\d{1,3}(?:[.,\s]\d{3})+|\d+/); return m ? +m[0].replace(/\D/g, '') : null; };
        const p = {
          name, names, title: pendingTitle, period: pendingPeriod, descs: pendingDescs || [], header: curHeader,
          rate: badge ? numOf(badge.textContent) : null,
          normal: del ? numOf(del.textContent) : null,
          sale: orange ? numOf(orange.textContent.replace(del ? del.textContent : '', '')) : null,
          currency: store ? '스토어' : L.silver.test(priceText) ? '은화' : L.pearl.test(priceText) ? '펄' : null, priceText,
          sections: [], notes: [], links: [], idx: out.products.length,
        };
        if (!del && orange) p.sale = numOf(orange.textContent);
        // 세트 안을 문서 순서대로 훑으며 '구성품/보너스/선택' 제목 뒤에 오는 아이템을 해당 제목에 배정
        // (한 shop_item_list 안에 제목이 여러 개 있거나 list_title이 중첩된 경우도 처리)
        let cur = null, curLT = null, lastWasTitle = false;
        for (const node of el.querySelectorAll('.list_title p.title, .item_name_wrap')) {
          if (node.closest('.list_item.big')) continue;
          const t = txt(node);
          if (node.matches('p.title')) {
            if (!t) continue;
            const lt = node.closest('.list_title');
            if (cur && lastWasTitle && lt === curLT) cur.title += ' ' + t;
            else { cur = { title: t, items: [] }; p.sections.push(cur); }
            curLT = lt; lastWasTitle = true;
          } else {
            if (!t) continue;
            if (!cur) { cur = { title: '', items: [] }; p.sections.push(cur); }
            cur.items.push(t); lastWasTitle = false;
          }
        }
        el.querySelectorAll('a').forEach(a => p.links.push({ text: txt(a), href: a.getAttribute('href') || '' }));
        out.products.push(p); last = p; pendingPeriod = null; pendingTitle = null; pendingDescs = null;
        continue;
      }
      if (inSet(el)) continue;
      if (el.matches('ul, ol') && last) { el.querySelectorAll(':scope > li').forEach(li => last.notes.push(txt(li))); continue; }
      if (el.matches('a') && last) { last.links.push({ text: txt(el), href: el.getAttribute('href') || '' }); }
    }
    return out;
  }
  // ---------- compare ----------
  function classifySections(p) {
    const base = [], bonus = [], select = { headers: [], items: [] };
    let mode = null;
    for (const s of p.sections) {
      const t = s.title.replace(/\s*:$/, '');
      if (L.base.test(t)) mode = 'base'; else if (L.bonus.test(t)) mode = 'bonus';
      else if (t) { mode = 'select'; select.headers.push(t); }
      const list = mode === 'base' ? base : mode === 'bonus' ? bonus : mode === 'select' ? select.items : base;
      list.push(...s.items.map(parseItem));
    }
    return { base, bonus, select };
  }
  function cmpItems(exp, got) {
    // exp/got: [{name,qty,raw}] ; returns {ok, diffs:[{type,exp,got}]}
    const diffs = []; const g = got.map(x => ({ ...x, used: false }));
    const unmatched = [];
    for (const e of exp) {
      let hit = g.find(x => !x.used && key(x.name) === key(e.name) && (e.qty == null || x.qty == null ? true : x.qty === e.qty));
      if (hit) { hit.used = true; if (e.qty != null && hit.qty == null) diffs.push({ type: '수량 표기 누락', exp: e.raw, got: hit.raw }); continue; }
      hit = g.find(x => !x.used && key(x.name) === key(e.name));
      if (hit) { hit.used = true; diffs.push({ type: '수량 불일치', exp: e.raw, got: hit.raw }); continue; }
      unmatched.push(e);
    }
    for (const e of unmatched) {
      let best = null, bs = 0;
      for (const x of g) if (!x.used) { const s = sim(e.name, x.name); if (s > bs) { bs = s; best = x; } }
      if (best && bs >= 0.6) { best.used = true; diffs.push({ type: (e.qty != null && best.qty != null && e.qty !== best.qty) ? '이름·수량 불일치' : '이름 불일치', exp: e.raw, got: best.raw }); }
      else diffs.push({ type: '공지에 누락', exp: e.raw, got: '' });
    }
    for (const x of g) if (!x.used) diffs.push({ type: '엑셀에 없음', exp: '', got: x.raw });
    return diffs;
  }

  function expectedEnd(e) {
    const disc = e.rate && e.rate > 0;
    if (disc && e.dend && e.dend !== '상시') return e.dend;
    if (e.end && e.end !== '상시') return e.end;
    if (e.dend && e.dend !== '상시') return e.dend;
    if (e.end === '상시' || e.dend === '상시') return '상시';
    return null;
  }

  function parsePeriod(text, lang, year) {
    if (!text) return null;
    const ds = findDates(text, lang, year);
    const parts = norm(text).split(/\s(?:~|～|-|–|—|au|bis)\s|~/);
    const r = { raw: text, dates: ds, start: ds[0] || null, end: ds[1] || null, afterMaint: false, beforeMaint: L.beforeMaint.test(text), permanent: false, utc: /UTC/i.test(text) };
    if (ds.length === 1 && r.beforeMaint && !L.permanent.test(text) && !/~/.test(norm(text).replace(/まで$/, ''))) { r.end = ds[0]; r.start = null; r.endOnly = true; }
    if (parts.length >= 2) { r.afterMaint = L.afterMaint.test(parts[0]); r.permanent = L.permanent.test(parts.slice(1).join(' ')) && ds.length < 2; }
    else { r.afterMaint = L.afterMaint.test(text); r.permanent = L.permanent.test(text) && ds.length < 2; }
    return r;
  }

  function parseLimit(notes) {
    const line = notes.find(n => L.limitLabel.test(n));
    if (!line) return null;
    const body = line.replace(L.limitLabel, '');
    const n = (body.match(/\d+/) || [])[0];
    const scope = (L.scope.find(([, re]) => re.test(body)) || [])[0] || null;
    const reset = (L.reset.find(([, re]) => re.test(body)) || [])[0] || null;
    return { line, n: n ? +n : null, scope, reset };
  }

  function check(e, p, lang) {
    // returns array of {field, status: ok|err|warn|info, exp, got, msg}
    const R = []; const add = (field, status, exp, got, msg) => R.push({ field, status, exp: exp == null ? '' : String(exp), got: got == null ? '' : String(got), msg: msg || '' });
    // name
    const cands = [p.title, p.name, ...(p.names || [])].filter(x => x);
    const shown = p.title || p.name;
    const exact = cands.find(x => norm(x) === norm(e.name));
    if (exact) add('상품명', 'ok', e.name, exact);
    else { const k = cands.find(x => key(x) === key(e.name)); if (k) add('상품명', 'warn', e.name, k, '띄어쓰기/기호 차이'); else add('상품명', 'err', e.name, shown, '상품명이 다릅니다'); }
    if (p.title && norm(p.title) !== norm(p.name) && !(p.names || []).some(n => norm(n) === norm(p.title))) add('상품 박스 이름', 'info', p.title, p.name, '제목과 상품 박스 이름이 다릅니다 (의도된 표기인지 확인)');

    // price
    const disc = e.rate != null && e.rate > 0;
    const isCatDisc = e.normal == null && e.sale == null && disc;
    const isStore = p.currency === '스토어' || [e.normal, e.sale].some(v => v != null && !Number.isInteger(v));
    const cur = isStore ? '스토어' : e.silver ? '은화' : '펄';
    if (isCatDisc) {
      const pct = Math.round(e.rate * 100);
      add('할인율', p.rate === pct ? 'ok' : 'err', pct + '%', p.rate != null ? p.rate + '%' : '(없음)');
    } else {
      if (disc) {
        const pct = Math.round(e.rate * 100);
        add('할인율', p.rate === pct ? 'ok' : 'err', pct + '%', p.rate != null ? p.rate + '%' : '(표시 없음)');
        add('정상가', p.normal === e.normal ? 'ok' : 'err', fmtN(e.normal), p.normal != null ? fmtN(p.normal) : '(표시 없음)');
        add('할인가', p.sale === e.sale ? 'ok' : 'err', fmtN(e.sale), p.sale != null ? fmtN(p.sale) : '(없음)');
        if (e.normal != null && e.sale != null) {
          const calc = Math.floor(e.normal * (1 - e.rate) + 1e-6);
          const implied = Math.round((1 - e.sale / e.normal) * 100);
          if (Math.abs(calc - e.sale) > 1 && implied !== pct) add('엑셀 계산', 'warn', `${fmtN(e.normal)} × (1-${pct}%) ≈ ${fmtN(calc)}`, fmtN(e.sale), '엑셀의 정상가·할인율·할인가가 서로 맞지 않습니다 (원본 확인 필요)');
        }
      } else {
        const price = e.sale != null ? e.sale : e.normal;
        if (e.normal != null && e.sale != null && e.normal !== e.sale) add('가격', 'warn', `${fmtN(e.normal)} → ${fmtN(e.sale)}`, p.priceText, '엑셀에 할인율 없이 정상가와 할인가가 다릅니다');
        add('가격', p.sale === price && p.normal == null ? 'ok' : 'err', fmtN(price), p.normal != null ? `${fmtN(p.normal)} → ${fmtN(p.sale)}` : fmtN(p.sale));
        if (p.rate != null) add('할인율', 'err', '(할인 없음)', p.rate + '%', '엑셀에 할인이 없는데 할인 배지가 있습니다');
      }
      if (p.currency && p.currency !== cur) add('재화', 'err', cur, p.currency);
    }

    // items
    if (!isCatDisc) {
      const s = classifySections(p);
      if (!p.sections.length) { if (e.base.length + e.bonus.length > 0) add('구성품 (엑셀 기본상품)', 'info', [...e.base, ...e.bonus].map(x => x.raw).join('\n'), '(공지에 구성품 목록 없음)', '구성품 목록을 표시하지 않는 형식'); }
      else {
      const cmp = (label, exp, got) => {
        if (!exp.length && !got.length) return;
        const d = cmpItems(exp, got);
        if (!d.length) add(label, 'ok', exp.map(x => x.raw).join('\n'), got.map(x => x.raw).join('\n'));
        else d.forEach(x => add(label, x.type === '수량 표기 누락' ? 'warn' : 'err', x.exp, x.got, x.type));
      };
      // 엑셀 기본상품 ↔ 공지 '구성품', 엑셀 증정상품 ↔ 공지 '보너스'
      const LB = '구성품 (엑셀 기본상품)', LN = '보너스 (엑셀 증정상품)';
      const dB = (e.base.length || s.base.length) ? cmpItems(e.base, s.base) : [];
      const dN = (e.bonus.length || s.bonus.length) ? cmpItems(e.bonus, s.bonus) : [];
      // 구성품과 보너스가 서로 뒤바뀐 항목 찾기
      const moved = [];
      for (const [from, to, fromL, toL] of [[dB, dN, '구성품', '보너스'], [dN, dB, '보너스', '구성품']]) {
        for (const m of from.filter(x => x.type === '공지에 누락')) {
          const it = parseItem(m.exp);
          const j = to.findIndex(x => x.type === '엑셀에 없음' && key(parseItem(x.got).name) === key(it.name));
          if (j >= 0) { moved.push({ exp: `${m.exp} → ${fromL}`, got: `${to[j].got} → ${toL}에 표기`, msg: `엑셀은 ${fromL === '구성품' ? '기본상품' : '증정상품'}인데 공지는 '${toL}'에 넣었습니다` }); to.splice(j, 1); m.type = '_moved'; }
        }
      }
      const report = (label, exp, got, d) => {
        d = d.filter(x => x.type !== '_moved');
        if (!exp.length && !got.length) return;
        if (!d.length) add(label, 'ok', exp.map(x => x.raw).join('\n') || '(없음)', got.map(x => x.raw).join('\n') || '(없음)');
        else d.forEach(x => add(label, x.type === '수량 표기 누락' ? 'warn' : 'err', x.exp || '(없음)', x.got || '(없음)', x.type));
      };
      report(LB, e.base, s.base, dB);
      report(LN, e.bonus, s.bonus, dN);
      moved.forEach(m => add('구성품 ↔ 보너스 위치', 'err', m.exp, m.got, m.msg));
      const es = e.select || { header: null, groups: [], items: [] };
      if (es.items.length || s.select.items.length) {
        cmp('선택 상품 (엑셀 선택상품)', es.items, s.select.items);
        const hdr = s.select.headers.filter(h => !/^■/.test(h));
        if (es.header) {
          const got = hdr[0] || '';
          const ok = norm(es.header).replace(/:$/, '') === norm(got).replace(/:$/, '');
          const nE = (es.header.match(/\d+/) || [])[0], nG = (got.match(/\d+/) || [])[0];
          if (ok) add('선택 조건', 'ok', es.header, got);
          else if (nE && nG && nE !== nG) add('선택 조건', 'err', es.header, got || '(없음)', '선택 개수가 다릅니다');
          else if (lang === 'KR') add('선택 조건', key(es.header) === key(got) ? 'warn' : 'err', es.header, got || '(없음)', '선택 조건 문구가 다릅니다');
          else add('선택 조건', 'info', es.header, got || '(없음)', '문구 차이 — 직접 확인');
        }
      }
      }
    }

    // period
    const year = e.start ? e.start.y : null;
    const per = parsePeriod(p.period, lang, year);
    const expEnd = expectedEnd(e);
    if (!per) add('판매기간', 'err', `${fmtD(e.start)} ~ ${fmtD(expEnd)}`, '(판매기간 없음)');
    else {
      if (per.endOnly) add('시작일', 'info', fmtD(e.start), '(종료일만 표기)', '공지에 시작일이 없는 형식입니다');
      const sOk = per.endOnly || per.start && sameDay(per.start, e.start) && (per.start.time ? per.start.time === e.start.time : per.afterMaint);
      const sTxt = per.start ? fmtD(per.start) + (per.afterMaint && !per.start.time ? ' 점검 후' : '') : '?';
      if (per.endOnly) {} else if (sOk) add('시작일', per.afterMaint && !per.start.time ? 'info' : 'ok', fmtD(e.start), sTxt, per.afterMaint && !per.start.time ? '"정기점검 후" 표기 — 엑셀 시작 시각 ' + e.start.time : '');
      else add('시작일', 'err', fmtD(e.start), sTxt);
      if (expEnd === '상시') add('종료일', per.permanent ? 'ok' : 'err', '상시', per.permanent ? '상시' : (per.end ? fmtD(per.end) : '?'));
      else if (expEnd) {
        const eOk = per.end && sameDay(per.end, expEnd) && (!per.end.time || per.end.time === expEnd.time);
        if (eOk && per.beforeMaint && !per.end.time) add('종료 시각', 'info', expEnd.time, '정기점검 전', '점검 전 표기 — 시각 직접 확인');
        let alt = false;
        if (!eOk && e.end && e.end !== '상시' && e.dend && e.dend !== '상시' && per.end) alt = sameDay(per.end, e.end) || sameDay(per.end, e.dend);
        add('종료일', eOk ? 'ok' : alt ? 'warn' : 'err', fmtD(expEnd), per.permanent ? '상시' : per.end ? fmtD(per.end) : '?', alt ? '판매 종료일/할인 종료일 중 다른 쪽과 일치' : '');
        if (eOk && !per.end.time && !per.beforeMaint) add('종료 시각', 'warn', expEnd.time, '(시각 없음)');
      }
      for (const d of per.dates) { const w = wdCheck(d, lang); if (w) add('요일', 'err', w.expected, w.got, `${d.m}/${d.d} 의 요일이 틀렸습니다`); }
      if (!per.utc && !per.afterMaint && !per.beforeMaint) add('UTC 표기', 'warn', '(UTC)', '없음');
    }

    // limit
    const lim = parseLimit(p.notes);
    if (e.limit) {
      if (e.limit.none) { if (lim) add('구매 제한', 'warn', '없음', lim.line, '엑셀은 구매 제한 없음'); else add('구매 제한', 'ok', '없음', '(표시 없음)'); }
      else if (e.limit.unparsed) add('구매 제한', 'info', e.limit.raw, lim ? lim.line : '(없음)', '엑셀 구매제한 형식을 해석하지 못했습니다');
      else {
        const L2 = e.limit; const expTxt = `${SCOPE_KR[L2.scope]} 당 ${L2.n}개 (${RESET_KR[L2.reset]})`;
        if (!lim) add('구매 제한', 'err', expTxt, '(없음)', '공지에 구매 제한 문구가 없습니다');
        else {
          const errs = [];
          if (lim.n !== L2.n) errs.push('수량');
          if (lim.scope && lim.scope !== L2.scope) errs.push('대상(가문/계정/캐릭터)');
          if (lim.reset && lim.reset !== L2.reset) errs.push('초기화 주기');
          if (!lim.reset) errs.push('초기화 문구 인식 불가');
          if (errs.length) add('구매 제한', 'err', expTxt, lim.line, errs.join(', ') + ' 다름');
          else if (lang === 'KR' && norm(lim.line).replace(/\s/g, '') !== ('구매 제한 : ' + expTxt).replace(/\s/g, '')) add('구매 제한', 'warn', '구매 제한 : ' + expTxt, lim.line, '내용은 맞지만 표준 문구와 다릅니다');
          else add('구매 제한', 'ok', expTxt, lim.line);
        }
      }
    } else if (lim) add('구매 제한', 'info', '(엑셀 미기재)', lim.line);

    // notes
    const notesTxt = p.notes.join('\n');
    const has = re => p.notes.some(n => re.test(n));
    const want = { belgium: false, shai: false, coupon: false, links: [] };
    const others = [];
    for (const n of e.notes) {
      if (/벨기에|네덜란드/.test(n)) want.belgium = true;
      else if (/확률\s*링/.test(n)) want.links.push(n.replace(/\s*확률\s*링\S*\s*$/, '').trim());
      else if (/샤이/.test(n)) { want.shai = true; if (/에이전트/.test(n)) want.agent = true; }
      else if (/쿠폰/.test(n)) want.coupon = true;
      else if (/UTC\s*등장|등장$|^https?:|^(PC_)?(KR|JP|NA|EU|NA\/EU)\s*:?$|PC\s*공지|^LINK$|참고용/i.test(n)) continue;
      else others.push(n);
    }
    if (want.belgium) add('벨기에·네덜란드 문구', has(L.belgium) ? 'ok' : 'err', '필요', has(L.belgium) ? '있음' : '없음');
    else if (has(L.belgium)) add('벨기에·네덜란드 문구', 'warn', '엑셀에 없음', '공지에 있음');
    if (want.shai) {
      const line = p.notes.find(n => L.shai.test(n));
      add('샤이 개봉 불가 문구', line ? 'ok' : 'err', '필요', line || '없음');
      if (line && want.agent && !/에이전트|agent|エージェント/i.test(line)) add('샤이 개봉 불가 문구', 'err', '샤이, 에이전트', line, '에이전트가 빠져 있습니다');
    }
    if (want.coupon) add('쿠폰 사용기한 문구', has(L.coupon) ? 'ok' : 'err', '필요', has(L.coupon) ? '있음' : '없음');
    if (want.links.length) {
      const links = p.links.filter(l => l.href && !/^#/.test(l.href));
      if (links.length >= want.links.length) add('확률 링크', 'ok', want.links.join(', '), links.map(l => l.text || l.href).join(', '));
      else add('확률 링크', 'err', want.links.join(', ') + ` (${want.links.length}개)`, links.length ? links.map(l => l.text || l.href).join(', ') : '(링크 없음)', '확률 링크 개수가 부족합니다');
      if (lang === 'KR') for (const b of want.links) if (!links.some(l => key(l.text).includes(key(b)))) add('확률 링크', 'warn', b, links.map(l => l.text).join(', ') || '(없음)', `"${b}" 링크 텍스트를 찾지 못했습니다`);
    } else if (p.links.some(l => l.href && !/^#/.test(l.href))) add('확률 링크', 'info', '(엑셀에 없음)', p.links.map(l => l.text || l.href).join(', '));
    for (const n of others) {
      if (lang === 'KR') {
        const best = p.notes.reduce((a, x) => { const s = sim(n, x); return s > a.s ? { s, x } : a; }, { s: 0, x: '' });
        const contains = key(notesTxt).includes(key(n));
        add('비고', contains || best.s > 0.9 ? 'ok' : best.s > 0.6 ? 'warn' : 'info', n, best.x || '(없음)', contains || best.s > 0.9 ? '' : best.s > 0.6 ? '문구가 조금 다릅니다' : '공지에서 찾지 못함 — 직접 확인');
      } else add('비고', 'info', n, '', '번역 문구라 자동 비교 불가 — 직접 확인');
    }
    return R;
  }
  function fmtN(n) { return n == null ? '-' : Number(n).toLocaleString('en-US'); }

  function matchProducts(sheetProducts, notice) {
    const N = notice.products.map(p => ({ p, used: false, group: (p.names || []).length > 1, keys: [p.title, p.name, ...(p.names || [])].filter(x => x) }));
    const pairs = sheetProducts.map(e => ({ e, p: null }));
    const per = p => { const r = parsePeriod(p.period, null, null); return r && r.start; };
    const free = x => x.group || !x.used;
    // 1) 정확히 일치 (제목/박스 이름 중 하나)
    for (const pr of pairs) {
      const e = pr.e;
      const cands = N.filter(x => free(x) && x.keys.some(k => key(k) === key(e.name)));
      const hit = cands.find(x => { const s = per(x.p); return s && e.start && s.m === e.start.m && s.d === e.start.d; }) || cands[0];
      if (hit) { hit.used = true; pr.p = hit.p; pr.how = 'exact'; }
    }
    // 2) 유사도 매칭 (점수 높은 순으로 배정)
    const cand = [];
    pairs.forEach((pr, i) => { if (pr.p) return; N.forEach((x, j) => { if (!free(x)) return; const sc = Math.max(...x.keys.map(k => sim(pr.e.name, k))); if (sc >= 0.55) cand.push([sc, i, j]); }); });
    cand.sort((a, b) => b[0] - a[0]);
    for (const [sc, i, j] of cand) { const pr = pairs[i], x = N[j]; if (pr.p || !free(x)) continue; x.used = true; pr.p = x.p; pr.how = 'fuzzy'; pr.score = sc; }
    const extra = N.filter(x => !x.used).map(x => x.p);
    let last = -1;
    pairs.forEach((pr, i) => { pr.order = pr.p ? pr.p.idx : last + 0.001 * (i + 1); if (pr.p) last = pr.p.idx; });
    pairs.sort((a, b) => a.order - b.order);
    return { pairs, extra };
  }

  function globalChecks(sheet, notice, lang) {
    const R = []; const add = (field, status, exp, got, msg) => R.push({ field, status, exp: exp == null ? '' : String(exp), got: got == null ? '' : String(got), msg: msg || '' });
    const year = sheet.date ? sheet.date.y : null;
    // intro date
    if (notice.intro && sheet.date) {
      const d = findDates(notice.intro, lang, year)[0];
      if (d) add('도입부 날짜', sameDay({ ...d, y: d.y || year }, sheet.date) ? 'ok' : 'err', fmtD(sheet.date), d.raw);
    }
    // weekday sweep over whole text
    const seen = new Set();
    for (const d of findDates(notice.allText, lang, year)) {
      const w = wdCheck(d, lang); const k = d.raw;
      if (w && !seen.has(k)) { seen.add(k); add('요일 (전체 본문)', 'err', w.expected, d.raw, `${d.y}-${d.m}-${d.d} 은(는) ${w.expected}요일입니다`); }
    }
    // headers vs excel sections
    const xs = sheet.sections.map(s => s.title), hs = notice.headers;
    const used = new Set();
    for (const s of xs) {
      const i = hs.findIndex((h, j) => !used.has(j) && key(h) === key(s));
      if (i >= 0) { used.add(i); add('섹션 제목', norm(hs[i]) === norm(s) ? 'ok' : 'info', s, hs[i], norm(hs[i]) === norm(s) ? '' : '기호/띄어쓰기 차이'); continue; }
      let b = -1, bs = 0; hs.forEach((h, j) => { if (!used.has(j)) { const v = sim(h, s); if (v > bs) { bs = v; b = j; } } });
      if (b >= 0 && bs > 0.6) { used.add(b); add('섹션 제목', 'warn', s, hs[b], '섹션 제목이 다릅니다'); }
      else add('섹션 제목', 'warn', s, '(없음)', '공지에 해당 섹션이 없습니다');
    }
    hs.forEach((h, j) => { if (!used.has(j)) add('섹션 제목', 'info', '(엑셀에 없음)', h); });
    // toc vs headers
    if (notice.toc.length) {
      const tk = notice.toc.map(key), hk = hs.map(key);
      let bad = 0;
      notice.toc.forEach((t, i) => { if (!hk.includes(tk[i])) { bad++; const near = hs.reduce((a, h) => { const v = sim(h, t); return v > a.s ? { s: v, h } : a; }, { s: 0, h: '' }); add('목차 ↔ 본문 제목', 'err', near.s > 0.5 ? near.h : '(본문에 없음)', t, `목차 ${i + 1}번 항목이 본문 섹션 제목과 다릅니다`); } });
      hs.forEach((h, i) => { if (!tk.includes(hk[i]) && !notice.toc.some(t => sim(t, h) > 0.5)) { bad++; add('목차 ↔ 본문 제목', 'err', h, '(목차에 없음)', '본문 섹션이 목차에 빠져 있습니다'); } });
      if (!bad) {
        const order = tk.filter(k => hk.includes(k)).join('|') === hk.filter(k => tk.includes(k)).join('|');
        add('목차 ↔ 본문 제목', order ? 'ok' : 'warn', hs.length + '개 섹션', notice.toc.length + '개 목차', order ? '' : '목차 순서가 본문과 다릅니다');
      }
    }
    return R;
  }

  function run(sheets, noticeHtml) {
    const notice = parseNotice(noticeHtml);
    const lang = sheets[0].lang;
    const prods = sheets.flatMap(s => s.products);
    const merged = { ...sheets[0], products: prods, sections: sheets.flatMap(s => s.sections) };
    const { pairs, extra } = matchProducts(prods, notice);
    const results = pairs.map(pr => ({ e: pr.e, p: pr.p, how: pr.how, score: pr.score, checks: pr.p ? check(pr.e, pr.p, lang) : [{ field: '상품', status: 'err', exp: pr.e.name, got: '(공지에 없음)', msg: '공지에서 이 상품을 찾지 못했습니다' }] }));
    for (const r of results) if (r.p && r.e.section && r.p.header && key(r.e.section) !== key(r.p.header) && sim(r.e.section, r.p.header) < 0.6) r.checks.push({ field: '소속 섹션', status: 'warn', exp: r.e.section, got: r.p.header, msg: '다른 섹션 아래에 있습니다' });
    const global = globalChecks(merged, notice, lang);
    return { notice, lang, results, extra, global };
  }

  function scoreSheet(sheet, notice) {
    if (!sheet.ok || !sheet.products.length) return 0;
    const ks = new Set(notice.products.map(p => key(p.name)));
    return sheet.products.filter(p => ks.has(key(p.name))).length;
  }

  G.PearlCheck = { parseSheet, parseNotice, run, scoreSheet, norm, key, findDates, parseItem };
})(typeof window !== 'undefined' ? window : globalThis);
