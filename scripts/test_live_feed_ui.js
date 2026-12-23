// Live Feed UI contract test (task t3).
// Run with: node scripts/test_live_feed_ui.js
//
// Static contract checks across static/live.html, static/debate.js, static/debate.css and
// static/live.css, plus a best-effort vm/fake-DOM behaviour test for window.renderDebate.
// No network, no writes. Prints OK: / FAIL: per check, a final summary, and exits non-zero on failure.
// Written with indexOf/includes + small brace scanners (see test_llm_god_frontend_contract.js) and a
// minimal fake DOM (see test_astra_ui.js).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, 'static', f), 'utf8');

const ROLES = [
  ['frequentist_statistician', 'นักสถิติความถี่นิยม'],
  ['bayesian_statistician', 'นักสถิติแบบเบย์'],
  ['experimental_designer', 'นักออกแบบการทดลอง'],
  ['multiple_testing_analyst', 'นักวิเคราะห์การทดสอบพหุคูณ'],
  ['power_and_effect_analyst', 'นักวิเคราะห์อำนาจทดสอบและขนาดผล'],
  ['ml_theorist', 'นักทฤษฎีแมชชีนเลิร์นนิง'],
  ['sequence_modeler', 'นักสร้างแบบจำลองลำดับ'],
  ['feature_and_signal_engineer', 'วิศวกรคุณลักษณะและสัญญาณ'],
  ['calibration_specialist', 'ผู้เชี่ยวชาญการปรับเทียบความเชื่อมั่น'],
  ['leakage_auditor', 'ผู้ตรวจสอบการรั่วไหลของข้อมูล'],
  ['pattern_miner', 'นักขุดค้นรูปแบบ'],
  ['time_series_analyst', 'นักวิเคราะห์อนุกรมเวลา'],
  ['regime_detector', 'ผู้ตรวจจับการเปลี่ยนสภาวะ'],
  ['anomaly_hunter', 'นักล่าความผิดปกติ'],
  ['null_hypothesis_critic', 'นักวิจารณ์สมมติฐานว่าง'],
  ['p_hacking_critic', 'นักวิจารณ์การแสวงหาค่า p'],
  ['selection_bias_critic', 'นักวิจารณ์อคติจากการคัดเลือก'],
  ['replication_judge', 'ผู้ตัดสินการทำซ้ำผลวิจัย'],
  ['evidence_synthesizer', 'นักสังเคราะห์หลักฐาน'],
  ['exploratory_verdict_judge', 'ผู้พิพากษาข้อสรุปเชิงสำรวจ'],
];
const ROLE_IDS = ROLES.map(r => r[0]);
const ROLE_LABELS = ROLES.map(r => r[1]);
const PHASES = [
  'การประเมินแบบอำพราง',
  'การตรวจสอบข้อมูล',
  'การวิเคราะห์เชิงปริมาณ',
  'การโต้แย้งเพื่อท้าทายข้อสรุป',
  'การทำซ้ำผลวิจัย',
  'การปรับแก้การทดสอบพหุคูณ',
  'การวิเคราะห์กลไกเชิงสาเหตุ',
  'การประเมินความเสี่ยง',
  'การหาข้อยุติร่วม',
  'บทสรุปขั้นสุดท้าย',
];
const VOTE_TEXT = { support: 'สนับสนุน', reject: 'คัดค้าน', abstain: 'งดออกเสียง', waiting: 'รอเสียง' };

let passed = 0;
let mode = 'static';
const counts = { static: 0, behaviour: 0 };
const failures = [];

function check(label, cond, detail) {
  if (cond) {
    passed++;
    counts[mode]++;
    console.log('OK: ' + label);
  } else {
    const msg = label + (detail ? ' [' + detail + ']' : '');
    failures.push(msg);
    console.log('FAIL: ' + msg);
  }
}

function escapeRe(text) { return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function hasToken(src, tok) {
  // Boundary-aware literal presence so "lf-round" does not get satisfied by "lf-rounds".
  return new RegExp('(?:^|[^A-Za-z0-9_-])' + escapeRe(tok) + '(?![A-Za-z0-9_-])').test(src);
}

function findOpenTag(html, tagName, attr, value) {
  const re = new RegExp('<' + tagName + '\\b[^>]*>', 'gi');
  let m;
  const want = new RegExp('\\b' + attr + '\\s*=\\s*["\']' + escapeRe(value) + '["\']', 'i');
  while ((m = re.exec(html))) {
    if (want.test(m[0])) return { tag: m[0], index: m.index, end: m.index + m[0].length };
  }
  return null;
}

function sectionContent(html, openEnd) {
  const re = /<section\b|<\/section\s*>/gi;
  re.lastIndex = openEnd;
  let depth = 1, m;
  while ((m = re.exec(html))) {
    if (m[0].toLowerCase().startsWith('</')) {
      depth--;
      if (depth === 0) return html.slice(openEnd, m.index);
    } else {
      depth++;
    }
  }
  return null;
}

function stripTags(html) {
  return String(html).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function stripCssComments(css) { return css.replace(/\/\*[\s\S]*?\*\//g, ''); }

function walkCss(text) {
  const rules = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    while (i < n && /[\s;]/.test(text[i])) i++;
    if (i >= n) break;
    let j = i, quote = null;
    while (j < n) {
      const ch = text[j];
      if (quote) { if (ch === quote && text[j - 1] !== '\\') quote = null; }
      else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '{' || ch === ';') break;
      j++;
    }
    if (j >= n) break;
    if (text[j] === ';') { i = j + 1; continue; }
    const prelude = text.slice(i, j).trim();
    let depth = 1, k = j + 1;
    quote = null;
    while (k < n && depth > 0) {
      const ch = text[k];
      if (quote) { if (ch === quote && text[k - 1] !== '\\') quote = null; }
      else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '{') depth++;
      else if (ch === '}') depth--;
      k++;
    }
    rules.push({ prelude, body: text.slice(j + 1, Math.max(j + 1, k - 1)) });
    i = k;
  }
  return rules;
}

function flattenCss(cssText, media = []) {
  const out = [];
  for (const rule of walkCss(cssText)) {
    if (/^@(media|supports|layer|container|document)\b/i.test(rule.prelude)) {
      out.push(...flattenCss(rule.body, media.concat(rule.prelude)));
    } else if (/^@/.test(rule.prelude)) {
      continue; // @keyframes / @font-face bodies are not selectors
    } else {
      out.push({ selector: rule.prelude, body: rule.body, media });
    }
  }
  return out;
}

function splitTopLevel(text, sep) {
  const parts = [];
  let cur = '', depth = 0, quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      cur += ch;
      if (ch === quote && text[i - 1] !== '\\') quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[') { depth++; cur += ch; continue; }
    if (ch === ')' || ch === ']') { depth--; cur += ch; continue; }
    if (ch === sep && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  parts.push(cur);
  return parts;
}

function hasColumns(body, count) {
  const m = body.match(/grid-template-columns\s*:\s*([^;}]+)/i);
  if (!m) return false;
  const value = m[1].trim();
  if (new RegExp('repeat\\(\\s*' + count + '\\s*,', 'i').test(value)) return true;
  if (count === 1 && /^(?:minmax\([^)]*\)|1fr|100%|min-content|max-content)$/i.test(value)) return true;
  const singleTracks = value.match(/(?:minmax\([^)]*\)|1fr)/gi) || [];
  if (!/repeat\(/i.test(value) && singleTracks.length === count) return true;
  return false;
}

function pxSize(value) {
  const m = String(value).match(/(\d+(?:\.\d+)?)\s*(px|rem)/i);
  if (!m) return null;
  return parseFloat(m[1]) * (m[2].toLowerCase() === 'rem' ? 16 : 1);
}

// ---------------------------------------------------------------------------
// Fake DOM (minimal but tolerant: createElement, textContent, append/replaceChildren,
// className/classList, dataset/attributes, listeners with click bubbling, simple querySelector)
// ---------------------------------------------------------------------------
function createFakeDom() {
  function camelToKebab(name) { return name.replace(/[A-Z]/g, ch => '-' + ch.toLowerCase()); }

  class TextNode {
    constructor(text) { this.nodeType = 3; this.textContent = String(text); this.parentNode = null; this.children = []; }
  }

  function parseCompound(part) {
    const tests = [];
    let rest = part.trim();
    if (!rest) return () => false;
    const tagMatch = rest.match(/^([a-zA-Z][\w-]*|\*)/);
    if (tagMatch) {
      const tagName = tagMatch[1].toUpperCase();
      tests.push(el => tagName === '*' || el.tagName === tagName);
      rest = rest.slice(tagMatch[0].length);
    }
    while (rest.length) {
      let m;
      if ((m = rest.match(/^\.([\w-]+)/))) {
        const cls = m[1];
        tests.push(el => el._classes.has(cls));
        rest = rest.slice(m[0].length);
      } else if ((m = rest.match(/^#([\w-]+)/))) {
        const id = m[1];
        tests.push(el => el.getAttribute('id') === id);
        rest = rest.slice(m[0].length);
      } else if ((m = rest.match(/^\[([\w-]+)(?:([~^$*|]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/))) {
        const name = m[1].toLowerCase();
        const op = m[2];
        const raw = m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : m[5];
        tests.push(el => {
          const val = el.getAttribute(name);
          if (op === undefined) return val !== null;
          if (val === null) return false;
          const target = raw === undefined ? '' : raw.trim();
          if (op === '=') return val === target;
          if (op === '~=') return val.split(/\s+/).includes(target);
          if (op === '^=') return val.startsWith(target);
          if (op === '$=') return val.endsWith(target);
          if (op === '*=') return val.includes(target);
          if (op === '|=') return val === target || val.startsWith(target + '-');
          return false;
        });
        rest = rest.slice(m[0].length);
      } else if ((m = rest.match(/^:[\w-]+(?:\([^)]*\))?/))) {
        tests.push(m[0] === ':scope' ? (() => true) : (() => false));
        rest = rest.slice(m[0].length);
      } else {
        rest = rest.slice(1);
      }
    }
    return el => tests.every(fn => fn(el));
  }

  function prevSibling(node) {
    if (!node.parentNode) return null;
    const list = node.parentNode.children;
    const i = list.indexOf(node);
    return i > 0 ? list[i - 1] : null;
  }

  function tokenizeSelector(part) {
    const list = [];
    let buf = '', pending = null, i = 0;
    const flush = () => {
      const v = buf.trim();
      if (v) { list.push({ compound: v, combinator: pending }); pending = null; }
      buf = '';
    };
    while (i < part.length) {
      const ch = part[i];
      if (ch === '>' || ch === '+' || ch === '~') {
        flush();
        pending = ch;
        i++;
        continue;
      }
      if (/\s/.test(ch)) {
        flush();
        let j = i;
        while (j < part.length && /\s/.test(part[j])) j++;
        if (j < part.length && !/[>+~]/.test(part[j]) && pending === null) pending = ' ';
        i++;
        continue;
      }
      buf += ch;
      i++;
    }
    flush();
    return list;
  }

  function matchComplex(el, part) {
    const list = tokenizeSelector(part);
    if (!list.length) return false;
    const matchFrom = (node, idx) => {
      if (!node || node.nodeType !== 1) return false;
      if (!parseCompound(list[idx].compound)(node)) return false;
      if (idx === 0) return true;
      const comb = list[idx].combinator || ' ';
      if (comb === '>') return matchFrom(node.parentNode, idx - 1);
      if (comb === ' ') {
        let p = node.parentNode;
        while (p && p.nodeType === 1) { if (matchFrom(p, idx - 1)) return true; p = p.parentNode; }
        return false;
      }
      if (comb === '+') { const sib = prevSibling(node); return !!sib && matchFrom(sib, idx - 1); }
      if (comb === '~') {
        let sib = prevSibling(node);
        while (sib) { if (matchFrom(sib, idx - 1)) return true; sib = prevSibling(sib); }
        return false;
      }
      return false;
    };
    return matchFrom(el, list.length - 1);
  }

  function matchSelector(el, selector) {
    return splitTopLevel(selector, ',').some(part => matchComplex(el, part.trim()));
  }

  class Element {
    constructor(tag) {
      this.nodeType = 1;
      this.tagName = String(tag).toUpperCase();
      this._attrs = new Map();
      this._classes = new Set();
      this.children = [];
      this.parentNode = null;
      this._text = '';
      this._listeners = new Map();
      this.onclick = null;
      this.style = {};
      this.type = '';
      this.hidden = false;
      this.disabled = false;
      this.dataset = new Proxy({}, {
        get: (target, prop) => {
          if (typeof prop !== 'string') return undefined;
          const val = this._attrs.get('data-' + camelToKebab(prop));
          return val === undefined ? undefined : val;
        },
        set: (target, prop, value) => {
          if (typeof prop === 'string') this._attrs.set('data-' + camelToKebab(prop), String(value));
          return true;
        },
        has: (target, prop) => typeof prop === 'string' && this._attrs.has('data-' + camelToKebab(prop)),
        deleteProperty: (target, prop) => {
          if (typeof prop === 'string') this._attrs.delete('data-' + camelToKebab(prop));
          return true;
        },
      });
    }
    get id() { return this._attrs.get('id') || ''; }
    set id(value) { this._attrs.set('id', String(value)); }
    get className() { return Array.from(this._classes).join(' '); }
    set className(value) {
      this._classes = new Set(String(value === null || value === undefined ? '' : value).split(/\s+/).filter(Boolean));
      this._syncClassAttr();
    }
    _syncClassAttr() {
      if (this._classes.size) this._attrs.set('class', Array.from(this._classes).join(' '));
      else this._attrs.delete('class');
    }
    get classList() {
      const self = this;
      return {
        add(...names) { names.forEach(n => self._classes.add(String(n))); self._syncClassAttr(); },
        remove(...names) { names.forEach(n => self._classes.delete(String(n))); self._syncClassAttr(); },
        contains(name) { return self._classes.has(String(name)); },
        toggle(name, force) {
          const n = String(name);
          const on = force === undefined ? !self._classes.has(n) : !!force;
          if (on) self._classes.add(n); else self._classes.delete(n);
          self._syncClassAttr();
          return on;
        },
        get length() { return self._classes.size; },
        toString() { return Array.from(self._classes).join(' '); },
      };
    }
    setAttribute(name, value) {
      const key = String(name).toLowerCase();
      if (key === 'class') { this.className = value; return; }
      this._attrs.set(key, String(value));
    }
    getAttribute(name) {
      const key = String(name).toLowerCase();
      const v = this._attrs.get(key);
      return v === undefined ? null : v;
    }
    hasAttribute(name) { return this.getAttribute(name) !== null; }
    removeAttribute(name) {
      const key = String(name).toLowerCase();
      if (key === 'class') { this._classes.clear(); this._attrs.delete('class'); return; }
      this._attrs.delete(key);
    }
    get textContent() {
      let out = this._text;
      for (const child of this.children) out += child.textContent;
      return out;
    }
    set textContent(value) {
      for (const child of this.children) child.parentNode = null;
      this.children = [];
      this._text = value === null || value === undefined ? '' : String(value);
    }
    get childNodes() { return this.children.slice(); }
    get firstChild() { return this.children.length ? this.children[0] : null; }
    get lastChild() { return this.children.length ? this.children[this.children.length - 1] : null; }
    get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
    appendChild(node) {
      if (!node) return node;
      if (node.nodeType === 11) {
        for (const c of node.children.slice()) this.appendChild(c);
        return node;
      }
      if (node.parentNode) node.parentNode.removeChild(node);
      node.parentNode = this;
      this.children.push(node);
      return node;
    }
    append(...items) {
      for (const item of items) {
        if (item === null || item === undefined) continue;
        this.appendChild(typeof item === 'object' ? item : new TextNode(item));
      }
    }
    prepend(...items) {
      for (const item of items.slice().reverse()) {
        if (item === null || item === undefined) continue;
        const node = typeof item === 'object' ? item : new TextNode(item);
        if (node.parentNode) node.parentNode.removeChild(node);
        node.parentNode = this;
        this.children.unshift(node);
      }
    }
    removeChild(node) {
      const idx = this.children.indexOf(node);
      if (idx >= 0) { this.children.splice(idx, 1); node.parentNode = null; }
      return node;
    }
    replaceChildren(...items) { this.textContent = ''; this.append(...items); }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    contains(node) {
      if (node === this) return true;
      for (const c of this.children) {
        if (c === node || (c.nodeType === 1 && c.contains(node))) return true;
      }
      return false;
    }
    addEventListener(type, handler) {
      if (typeof handler !== 'function') return;
      const list = this._listeners.get(type) || [];
      list.push(handler);
      this._listeners.set(type, list);
    }
    removeEventListener(type, handler) {
      const list = this._listeners.get(type);
      if (list) { const i = list.indexOf(handler); if (i >= 0) list.splice(i, 1); }
    }
    dispatchEvent(ev) {
      if (!ev || !ev.type) return true;
      if (!ev.target) ev.target = this;
      if (typeof ev.preventDefault !== 'function') ev.preventDefault = function () { this.defaultPrevented = true; };
      if (typeof ev.stopPropagation !== 'function') ev.stopPropagation = function () { this._stopped = true; };
      let cur = this;
      while (cur && cur.nodeType === 1) {
        ev.currentTarget = cur;
        const on = cur['on' + ev.type];
        if (typeof on === 'function') on.call(cur, ev);
        const list = cur._listeners.get(ev.type);
        if (list) {
          for (const fn of list.slice()) {
            fn.call(cur, ev);
            if (ev._stopped) break;
          }
        }
        if (ev._stopped || ev.bubbles === false) break;
        cur = cur.parentNode;
      }
      return ev.defaultPrevented !== true;
    }
    click() {
      this.dispatchEvent({ type: 'click', target: this, bubbles: true, defaultPrevented: false });
    }
    closest(selector) {
      let cur = this;
      while (cur && cur.nodeType === 1) {
        if (matchSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    matches(selector) { return matchSelector(this, selector); }
    querySelectorAll(selector) {
      const result = [];
      const visit = node => {
        for (const child of node.children) {
          if (child.nodeType === 1) {
            if (matchSelector(child, selector)) result.push(child);
            visit(child);
          }
        }
      };
      visit(this);
      return result;
    }
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
    focus() {}
    blur() {}
  }

  const documentElement = new Element('html');
  const bodyEl = new Element('body');
  documentElement.appendChild(bodyEl);
  const debateBody = new Element('div');
  debateBody.setAttribute('id', 'debate-body');
  bodyEl.appendChild(debateBody);

  const document = {
    documentElement,
    body: bodyEl,
    head: new Element('head'),
    createElement(tag) { return new Element(tag); },
    createTextNode(text) { return new TextNode(text); },
    createDocumentFragment() { const frag = new Element('#fragment'); frag.nodeType = 11; return frag; },
    getElementById(id) { return documentElement.querySelector('#' + id); },
    querySelector(selector) { return documentElement.querySelector(selector); },
    querySelectorAll(selector) { return documentElement.querySelectorAll(selector); },
    addEventListener() {},
    removeEventListener() {},
    get activeElement() { return null; },
  };

  const sandbox = {
    document,
    console,
    window: null,
    self: null,
    setTimeout: () => 0,
    clearTimeout() {},
    setInterval: () => 0,
    clearInterval() {},
  };
  sandbox.window = sandbox;
  sandbox.self = sandbox;

  return { sandbox, document, body: debateBody };
}

function allElements(root, predicate) {
  const out = [];
  const visit = node => {
    for (const child of node.children) {
      if (child.nodeType === 1) {
        if (predicate(child)) out.push(child);
        visit(child);
      }
    }
  };
  visit(root);
  return out;
}

// ---------------------------------------------------------------------------
// Fixtures (synthetic only)
// ---------------------------------------------------------------------------
function voteMap(assign) {
  const votes = {};
  ROLES.forEach(([id], i) => {
    const v = assign(i, id);
    if (v !== undefined && v !== null) votes[id] = v;
  });
  return votes;
}

function incompleteDebate() {
  const rounds = [];
  rounds.push({ round: 1, votes: voteMap(i => (i % 3 === 0 ? 'support' : i % 3 === 1 ? 'reject' : 'abstain')) });
  rounds.push({ round: 2, votes: voteMap(i => (i < 10 ? 'support' : i < 16 ? 'reject' : i < 19 ? 'abstain' : undefined)) });
  rounds.push({ round: 3, votes: voteMap(i => (i === 4 ? 'veto' : i === 5 ? undefined : 'support')) });
  for (let r = 4; r <= 10; r++) rounds.push({ round: r, votes: voteMap(() => 'support') });
  return rounds;
}

function completeDebate() {
  return Array.from({ length: 10 }, (_, i) => ({ round: i + 1, votes: voteMap(() => 'support') }));
}

function roundVotes(debate, round) {
  const item = debate.find(x => x.round === round) || { votes: {} };
  return ROLES.map(([id]) => {
    const v = item.votes[id];
    return v === 'support' || v === 'reject' || v === 'abstain' ? v : 'waiting';
  });
}

function expectedProgress(debate) {
  let cast = 0, fullRounds = 0;
  for (let r = 1; r <= 10; r++) {
    const votes = roundVotes(debate, r);
    const n = votes.filter(v => v !== 'waiting').length;
    cast += n;
    if (n === 20) fullRounds++;
  }
  return 'คำตอบ ' + cast + ' / 200 · รอบ ' + fullRounds + ' / 10';
}

function normalizedText(el) {
  return el ? el.textContent.replace(/\s+/g, ' ').trim() : '';
}

function roundButtons(body) {
  return allElements(body, el => el.tagName === 'BUTTON' && el.getAttribute('data-round') !== null);
}

function roleNodes(body) {
  return allElements(body, el => el.getAttribute('data-role') !== null);
}

function shellNodes(body) {
  return allElements(body, el => el.classList.contains('lf-shell'));
}

function tallyOf(body) {
  const out = {};
  for (const key of ['support', 'reject', 'abstain', 'waiting']) {
    const box = allElements(body, el => el.classList.contains('lf-count') && el.classList.contains('lf-' + key))[0];
    const strong = box ? allElements(box, el => el.tagName === 'STRONG')[0] : null;
    out[key] = strong ? normalizedText(strong) : null;
  }
  return out;
}

function textByClass(body, cls) {
  const el = allElements(body, node => node.classList.contains(cls))[0];
  return normalizedText(el);
}

function lfMetric(body, name) {
  const el = allElements(body, node => node.getAttribute('data-lf') === name)[0];
  return normalizedText(el);
}

function chipsMatch(body, expectedTokens) {
  const nodes = roleNodes(body);
  if (nodes.length !== 20) return false;
  return nodes.every((node, i) => {
    const token = expectedTokens[i];
    const chip = allElements(node, el => el.classList.contains('lf-vote'))[0];
    if (!chip) return false;
    return chip.textContent.trim() === VOTE_TEXT[token] && chip.classList.contains('lf-vote-' + token);
  });
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
function run() {
  const html = read('live.html');
  const debateJs = read('debate.js');
  const debateCssRaw = read('debate.css');
  const liveCss = read('live.css');
  const liveJs = read('live.js');

  // ===== 1. live.html =====
  mode = 'static';
  const section = findOpenTag(html, 'section', 'id', 'live-feed');
  check('live.html has a <section id="live-feed">', !!section);
  if (section) {
    check('live-feed section has aria-labelledby="live-feed-title"',
      /\baria-labelledby\s*=\s*["']live-feed-title["']/.test(section.tag));
    check('live-feed section carries the live-feed-panel class',
      /\bclass\s*=\s*["'][^"']*\blive-feed-panel\b[^"']*["']/.test(section.tag));

    const inner = sectionContent(html, section.end);
    check('live-feed section has a matching </section>', inner !== null);
    const content = inner === null ? '' : inner;

    const heading = content.match(/<h2\b[^>]*\bid\s*=\s*["']live-feed-title["'][^>]*>([\s\S]*?)<\/h2>/i);
    check('live-feed section has <h2 id="live-feed-title"> with the AI Council · AI Debate title',
      !!heading && stripTags(heading[1]).includes('AI Council · AI Debate'),
      heading ? stripTags(heading[1]) : 'h2 not found');

    check('debate-body lives inside the live-feed section',
      /<[a-z][^>]*\bid\s*=\s*["']debate-body["']/i.test(content));
    check('debate-body id appears exactly once in the page',
      (html.match(/\bid\s*=\s*["']debate-body["']/gi) || []).length === 1);
    check('live-feed section contains the 2-second auto-update hint',
      content.includes('อัปเดตอัตโนมัติทุก 2 วินาที'));
    check('live-feed section keeps the live-feed-intro block',
      /\bclass\s*=\s*["'][^"']*\blive-feed-intro\b/.test(content));
  } else {
    // Keep the remaining live.html checks meaningful when the section is missing.
    check('live-feed section has aria-labelledby="live-feed-title"', false);
    check('live-feed section carries the live-feed-panel class', false);
    check('live-feed section has a matching </section>', false);
    check('live-feed section has <h2 id="live-feed-title"> with the AI Council · AI Debate title', false);
    check('debate-body lives inside the live-feed section', false);
    check('debate-body id appears exactly once in the page',
      (html.match(/\bid\s*=\s*["']debate-body["']/gi) || []).length === 1);
    check('live-feed section contains the 2-second auto-update hint', false);
    check('live-feed section keeps the live-feed-intro block', false);
  }

  check('live.html still loads debate.css',
    /<link\b[^>]*\bhref\s*=\s*["'][^"']*debate\.css["'][^>]*>/i.test(html));
  check('live.html still loads debate.js',
    /<script\b[^>]*\bsrc\s*=\s*["'][^"']*debate\.js["'][^>]*>/i.test(html));
  check('live.html still loads live.css',
    /<link\b[^>]*\bhref\s*=\s*["'][^"']*live\.css["'][^>]*>/i.test(html));
  check('live.html still loads live.js',
    /<script\b[^>]*\bsrc\s*=\s*["'][^"']*live\.js["'][^>]*>/i.test(html));
  check('old db-intro block is gone from live.html', !html.includes('db-intro'));
  check('omega panel keeps its dd[data-omega] metrics',
    html.includes('data-omega="council.roles"') && html.includes('data-omega="council.tokens"'));

  // ===== 2. debate.js =====
  check('debate.js assigns window.renderDebate', /window\.renderDebate\s*=/.test(debateJs));
  const globalWrites = [...debateJs.matchAll(/\bwindow\.([A-Za-z_$][\w$]*)\s*=/g)].map(m => m[1]);
  check('window.renderDebate is the only global entry point in debate.js',
    globalWrites.length > 0 && globalWrites.every(name => name === 'renderDebate'),
    globalWrites.join(', '));
  check('debate.js never calls createElement("style")',
    !/createElement\s*\(\s*['"]style['"]\s*\)/i.test(debateJs));
  check('debate.js never creates a style element through a helper call',
    !/\b[A-Za-z_$][\w$]*\s*\(\s*['"]style['"]\s*\)/i.test(debateJs));
  check('debate.js has no STYLE constant or variable', !/\bSTYLE\b/.test(debateJs));
  check('debate.js embeds no <style> markup', !/<style\b/i.test(debateJs));
  const innerWrites = debateJs.match(/\.innerHTML\s*\+?=\s*[^;\n]*/g) || [];
  const badInnerWrites = innerWrites.filter(s => !/^\.innerHTML\s*=\s*(?:''|"")\s*;?$/.test(s.trim()));
  check('debate.js never injects markup through innerHTML', badInnerWrites.length === 0, badInnerWrites.join(' | '));
  check('debate.js does not use insertAdjacentHTML', !/insertAdjacentHTML/.test(debateJs));

  const missingIds = ROLE_IDS.filter(id => !debateJs.includes(id));
  check('debate.js contains all 20 role ids verbatim', missingIds.length === 0, 'missing: ' + missingIds.join(', '));
  const missingLabels = ROLE_LABELS.filter(label => !debateJs.includes(label));
  check('debate.js contains all 20 Thai role labels verbatim', missingLabels.length === 0, 'missing: ' + missingLabels.join(', '));
  const missingPhases = PHASES.filter(phase => !debateJs.includes(phase));
  check('debate.js contains all 10 Thai phase names verbatim', missingPhases.length === 0, 'missing: ' + missingPhases.join(', '));

  const requiredTokens = [
    'data-round', 'aria-pressed', 'data-role', 'data-vote',
    'lf-shell', 'lf-round', 'lf-roles',
    'lf-vote-support', 'lf-vote-reject', 'lf-vote-abstain', 'lf-vote-waiting',
  ];
  for (const tok of requiredTokens) check('debate.js contains ' + tok, hasToken(debateJs, tok));
  for (const word of Object.values(VOTE_TEXT)) check('debate.js contains vote word ' + word, debateJs.includes(word));
  check('debate.js contains the empty-state title ยังไม่มีข้อมูลการโต้วาที', debateJs.includes('ยังไม่มีข้อมูลการโต้วาที'));
  check('debate.js contains the empty-state body text',
    debateJs.includes('เมื่อ AI Council ส่งเสียงในแต่ละรอบ ข้อมูลการอภิปรายจะแสดงที่นี่'));
  check('debate.js contains the incomplete state text ยังไม่สมบูรณ์', debateJs.includes('ยังไม่สมบูรณ์'));
  check('debate.js contains the complete state text จบแล้ว · ผลที่บันทึกไว้',
    debateJs.includes('จบแล้ว · ผลที่บันทึกไว้'));
  for (const cls of ['lf-empty', 'lf-progress', 'lf-council', 'lf-tally', 'lf-phase-tag', 'lf-phase-name', 'lf-state']) {
    check('debate.js references .' + cls, hasToken(debateJs, cls));
  }

  // ===== 3. debate.css =====
  const debateCss = stripCssComments(debateCssRaw);
  const cssRules = flattenCss(debateCss);
  const selectors = cssRules.map(r => r.selector);

  check('debate.css defines live-feed (.lf-*) rules', selectors.some(s => /\.lf-/.test(s)));
  const unscoped = [];
  for (const rule of cssRules) {
    for (const sel of splitTopLevel(rule.selector, ',')) {
      const s = sel.trim();
      if (!s) continue;
      if (!/(#live-feed|#debate-body|\.lf-|\.live-feed-)/.test(s)) unscoped.push(s);
    }
  }
  check('debate.css rules are scoped through #live-feed / #debate-body / .lf-',
    unscoped.length === 0 && cssRules.length > 0, unscoped.slice(0, 4).join(' | '));
  check('debate.css removed the legacy .db-* rules',
    selectors.every(s => !/\.db-/.test(s)) && !/\bdb-intro\b/.test(debateCss));
  check('debate.css uses the live.css custom properties (var(--)',
    debateCss.includes('var(--'));
  for (const [label, token] of [
    ['support', '--ok'], ['reject', '--danger'], ['abstain', '--warn'], ['waiting', '--dim'],
  ]) {
    check('debate.css uses var(' + token + ')', new RegExp('var\\(\\s*' + escapeRe(token) + '\\b').test(debateCss));
  }
  const rulesFor = pattern => cssRules.filter(r => pattern.test(r.selector));
  check('support colour maps to var(--ok)',
    rulesFor(/support/i).some(r => /var\(\s*--ok\s*\)/.test(r.body)));
  check('reject colour maps to var(--danger)',
    rulesFor(/reject/i).some(r => /var\(\s*--danger\s*\)/.test(r.body)));
  check('abstain colour maps to var(--warn)',
    rulesFor(/abstain/i).some(r => /var\(\s*--warn\s*\)/.test(r.body)));
  const waitingRules = rulesFor(/waiting/i);
  check('waiting state is dashed', waitingRules.some(r => /dashed/.test(r.body)));
  check('waiting state uses var(--dim)', waitingRules.some(r => /var\(\s*--dim\s*\)/.test(r.body)));

  const desktopRules = cssRules.filter(r => r.media.length === 0);
  const mediaRules = px => cssRules.filter(r => r.media.some(m => new RegExp('max-width\\s*:\\s*' + px + 'px\\b', 'i').test(m)));
  check('debate.css has @media blocks for mobile widths',
    cssRules.some(r => r.media.some(m => /@media/i.test(m) && /max-width/i.test(m))));
  check('debate.css sets .lf-roles to 4 desktop columns',
    desktopRules.filter(r => /\.lf-roles(?![-\w])/.test(r.selector)).some(r => hasColumns(r.body, 4)));
  check('debate.css sets .lf-roles to 2 columns at max-width 860px',
    mediaRules(860).filter(r => /\.lf-roles(?![-\w])/.test(r.selector)).some(r => hasColumns(r.body, 2)));
  check('debate.css sets .lf-roles to 1 column at max-width 520px',
    mediaRules(520).filter(r => /\.lf-roles(?![-\w])/.test(r.selector)).some(r => hasColumns(r.body, 1)));
  check('debate.css sets .lf-rounds to 10 desktop columns',
    desktopRules.filter(r => /\.lf-rounds(?![-\w])/.test(r.selector)).some(r => hasColumns(r.body, 10)));
  check('debate.css sets .lf-rounds to 5 columns at max-width 760px',
    mediaRules(760).filter(r => /\.lf-rounds(?![-\w])/.test(r.selector)).some(r => hasColumns(r.body, 5)));

  const roundTargetRules = cssRules.filter(r =>
    /\.lf-round(?![-\w])/.test(r.selector) || /\.lf-rounds[^{]*\bbutton\b/.test(r.selector));
  const bigEnough = roundTargetRules.some(r => {
    const declRe = /(?:min-height|min-block-size|height)\s*:\s*([^;}]+)/gi;
    let m;
    while ((m = declRe.exec(r.body))) {
      const sizes = (m[1].match(/-?\d+(?:\.\d+)?\s*(?:px|rem)/gi) || []).map(pxSize).filter(v => v !== null);
      if (sizes.some(v => v >= 40)) return true;
    }
    return false;
  });
  check('round/tap targets are at least 40px tall', bigEnough);

  check('debate.css sets overflow-wrap: anywhere', /overflow-wrap\s*:\s*anywhere/i.test(debateCss));
  check('debate.css sets min-width: 0 on flex/grid children', /min-width\s*:\s*0(?:px)?\s*(?:;|}|!)/.test(debateCss));
  check('debate.css :focus-visible outline uses var(--cyan)',
    cssRules.some(r => /:focus-visible/.test(r.selector) && /var\(\s*--cyan\s*\)/.test(r.body)));

  const reduceBlocks = walkCss(debateCss)
    .filter(r => /prefers-reduced-motion\s*:\s*reduce/i.test(r.prelude))
    .map(r => r.body);
  check('prefers-reduced-motion: reduce disables transitions',
    reduceBlocks.length > 0 && reduceBlocks.some(b =>
      /transition[^;}]*\b(?:none|0(?:\.\d+)?m?s|0\.001m?s|0\.01m?s)\b/i.test(b) ||
      /transition-duration\s*:\s*0(?:\s*;|\s*})/i.test(b)));

  check('debate.css has no #f8fafc light surface', !/#f8fafc/i.test(debateCss));
  check('debate.css has no #eef5f7 light surface', !/#eef5f7/i.test(debateCss));
  check('debate.css has no #cbd5e1 light surface', !/#cbd5e1/i.test(debateCss));
  const backgroundDecls = [];
  debateCss.replace(/background(?:-color|-image)?\s*:\s*([^;}]+)/gi, (m, value) => { backgroundDecls.push(value); return m; });
  const lightBackgrounds = backgroundDecls.filter(v =>
    /#(?:fff|ffffff)(?![0-9a-f])|#f8fafc|#eef5f7|#cbd5e1|\bwhite\b/i.test(v));
  check('debate.css uses no white/light page backgrounds', lightBackgrounds.length === 0, lightBackgrounds.slice(0, 3).join(' | '));

  // ===== 4. live.css + live.js read-only assertions =====
  const definedLiveTokens = [
    '--ok', '--danger', '--warn', '--cyan', '--violet', '--text', '--muted',
    '--panel-soft', '--line', '--line-soft', '--cyan-soft', '--violet-soft', '--dim', '--mono', '--radius',
  ];
  for (const tok of definedLiveTokens) {
    check('live.css still defines ' + tok, new RegExp(escapeRe(tok) + '\\s*:').test(liveCss));
  }
  const definedVars = new Set([
    ...definedLiveTokens,
    ...[...liveCss.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]),
    ...[...debateCss.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]),
  ]);
  const usedVars = [...new Set([...debateCss.matchAll(/var\(\s*(--[\w-]+)/g)].map(m => m[1]))];
  const missingVars = usedVars.filter(v => !definedVars.has(v));
  check('debate.css only references tokens defined by live.css/debate.css',
    missingVars.length === 0, missingVars.join(', '));

  check('live.js still polls every 2000 ms', /setInterval\s*\([\s\S]{0,160}?,\s*2000\s*\)/.test(liveJs));
  check('live.js still calls window.renderDebate', /window\.renderDebate\s*(?:\?\.)?\s*\(/.test(liveJs));
  check('live.js still fills dd[data-omega] metrics', /dd\[data-omega\]/.test(liveJs) && liveJs.includes('data-omega'));
  check('live.js still polls /api/llm-god/live', liveJs.includes('/api/llm-god/live'));

  // ===== 5. Behaviour (vm + fake DOM) =====
  mode = 'behaviour';
  const renderIn = (debateSource) => {
    const dom = createFakeDom();
    vm.createContext(dom.sandbox);
    vm.runInContext(debateSource, dom.sandbox, { filename: 'debate.js' });
    return dom;
  };

  // A. incomplete 10-round synthetic omega
  const a = renderIn(debateJs);
  check('debate.js exposes window.renderDebate in a fake DOM',
    typeof a.sandbox.window.renderDebate === 'function');
  if (typeof a.sandbox.window.renderDebate !== 'function') {
    check('behaviour suite can render the feed', false, 'renderDebate is not a function');
  } else {
    const debate = incompleteDebate();
    const omega = { council: { roles: 20, rounds: 3, calls: 5, tokens: 10, debate } };
    a.sandbox.window.renderDebate(omega);
    const body = a.body;

    const shell = shellNodes(body)[0];
    check('renderDebate mounts one .lf-shell', shellNodes(body).length === 1 && !!shell);
    check('incomplete 197/200 votes sets data-state="incomplete"',
      !!shell && shell.getAttribute('data-state') === 'incomplete',
      shell ? String(shell.getAttribute('data-state')) : 'no shell');
    check('incomplete state label is ยังไม่สมบูรณ์',
      textByClass(body, 'lf-state') === 'ยังไม่สมบูรณ์', textByClass(body, 'lf-state'));
    check('lf-progress counts cast answers and full rounds',
      textByClass(body, 'lf-progress') === expectedProgress(debate),
      textByClass(body, 'lf-progress') + ' vs ' + expectedProgress(debate));

    const buttons = roundButtons(body);
    check('renders 10 button[data-round] nodes in order 1..10',
      buttons.length === 10 && buttons.map(b => b.getAttribute('data-round')).join(',') === '1,2,3,4,5,6,7,8,9,10',
      buttons.map(b => b.getAttribute('data-round')).join(','));
    check('round buttons are labelled รอบ N',
      buttons.length === 10 && buttons.every((b, i) => normalizedText(b) === 'รอบ ' + (i + 1)),
      buttons.map(b => normalizedText(b)).slice(0, 3).join(' | '));
    const pressed = () => roundButtons(body).filter(b => b.getAttribute('aria-pressed') === 'true');
    check('exactly one round button has aria-pressed="true"', pressed().length === 1,
      String(pressed().length));
    check('default selection is the first round with a missing vote (round 2)',
      pressed().length === 1 && pressed()[0].getAttribute('data-round') === '2',
      pressed().length ? pressed()[0].getAttribute('data-round') : 'none');

    const roles = roleNodes(body);
    check('renders exactly 20 [data-role] nodes', roles.length === 20, String(roles.length));
    check('role nodes follow the fixed 20-role order',
      roles.map(r => r.getAttribute('data-role')).join('|') === ROLE_IDS.join('|'));
    check('role nodes carry all 20 Thai labels in order',
      roles.length === 20 && roles.every((r, i) => r.textContent.includes(ROLE_LABELS[i])));

    const round2 = roundVotes(debate, 2);
    check('default round data-vote values match round 2 (10 support / 6 reject / 3 abstain / 1 waiting)',
      roles.map(r => r.getAttribute('data-vote')).join(',') === round2.join(','),
      roles.map(r => r.getAttribute('data-vote')).join(','));
    check('vote chips use lf-vote-<token> classes and the four Thai vote words',
      chipsMatch(body, round2));

    const t2 = tallyOf(body);
    check('tally counts equal the selected round votes (10/6/3/1)',
      [t2.support, t2.reject, t2.abstain, t2.waiting].join('/') === '10/6/3/1',
      [t2.support, t2.reject, t2.abstain, t2.waiting].join('/'));
    check('phase tag and phase name reflect selected round 2',
      textByClass(body, 'lf-phase-tag') === 'เฟสของรอบ 02' &&
      textByClass(body, 'lf-phase-name') === PHASES[1],
      textByClass(body, 'lf-phase-tag') + ' / ' + textByClass(body, 'lf-phase-name'));

    const metrics = ['roles', 'rounds', 'calls', 'tokens'].map(k => lfMetric(body, k));
    const expectedMetrics = [20, 3, 5, 10].map(v => v.toLocaleString('th-TH'));
    check('lf-council dd metrics come from omega.council formatted toLocaleString("th-TH")',
      metrics.join('|') === expectedMetrics.join('|'),
      metrics.join('|') + ' vs ' + expectedMetrics.join('|'));

    // Clicking round 3: unknown vote ('veto') and missing vote both become waiting.
    const btn3 = roundButtons(body).find(b => b.getAttribute('data-round') === '3');
    check('round 3 button exists for click simulation', !!btn3);
    if (btn3) btn3.click();
    check('clicking round 3 moves the single aria-pressed="true" to round 3',
      pressed().length === 1 && pressed()[0].getAttribute('data-round') === '3',
      pressed().length ? pressed()[0].getAttribute('data-round') : 'none');

    const round3 = roundVotes(debate, 3);
    const rolesAfter = roleNodes(body);
    check('clicking round 3 refreshes all 20 data-vote values (18 support / 2 waiting)',
      rolesAfter.map(r => r.getAttribute('data-vote')).join(',') === round3.join(','),
      rolesAfter.map(r => r.getAttribute('data-vote')).join(','));
    check('unknown vote string "veto" becomes waiting in data-vote and chip',
      rolesAfter[4] && rolesAfter[4].getAttribute('data-vote') === 'waiting' &&
      chipsMatch(body, round3),
      rolesAfter[4] ? String(rolesAfter[4].getAttribute('data-vote')) : 'missing');
    const t3 = tallyOf(body);
    check('clicking round 3 refreshes tally counts (18/0/0/2)',
      [t3.support, t3.reject, t3.abstain, t3.waiting].join('/') === '18/0/0/2',
      [t3.support, t3.reject, t3.abstain, t3.waiting].join('/'));
    check('clicking round 3 refreshes phase tag and phase name',
      textByClass(body, 'lf-phase-tag') === 'เฟสของรอบ 03' &&
      textByClass(body, 'lf-phase-name') === PHASES[2],
      textByClass(body, 'lf-phase-tag') + ' / ' + textByClass(body, 'lf-phase-name'));

    // Unchanged poll must not rebuild and must keep the selected round.
    const shellBefore = shellNodes(body)[0];
    a.sandbox.window.renderDebate(JSON.parse(JSON.stringify(omega)));
    const shellAfter = shellNodes(body)[0];
    check('unchanged poll keeps the same .lf-shell node (no rebuild)',
      !!shellBefore && shellBefore === shellAfter);
    check('unchanged poll keeps the selected round (round 3)',
      pressed().length === 1 && pressed()[0].getAttribute('data-round') === '3');

    // Changed poll keeps selection and refreshes values.
    const changed = incompleteDebate();
    changed.find(x => x.round === 3).votes[ROLE_IDS[5]] = 'support';
    a.sandbox.window.renderDebate({ council: { roles: 20, rounds: 3, calls: 5, tokens: 10, debate: changed } });
    check('changed poll preserves the user-selected round (round 3)',
      pressed().length === 1 && pressed()[0].getAttribute('data-round') === '3',
      pressed().length ? pressed()[0].getAttribute('data-round') : 'none');
    check('changed poll refreshes role values in place (role 6 becomes support)',
      roleNodes(body)[5] && roleNodes(body)[5].getAttribute('data-vote') === 'support',
      roleNodes(body)[5] ? String(roleNodes(body)[5].getAttribute('data-vote')) : 'missing');
  }

  // B. complete 200/200 fixture in a fresh harness
  const b = renderIn(debateJs);
  if (typeof b.sandbox.window.renderDebate === 'function') {
    const complete = completeDebate();
    b.sandbox.window.renderDebate({ council: { roles: 20, rounds: 10, calls: 384, tokens: 722469, debate: complete } });
    const shellB = shellNodes(b.body)[0];
    check('complete 200/200 votes sets data-state="complete"',
      !!shellB && shellB.getAttribute('data-state') === 'complete',
      shellB ? String(shellB.getAttribute('data-state')) : 'no shell');
    check('complete state label is จบแล้ว · ผลที่บันทึกไว้',
      textByClass(b.body, 'lf-state') === 'จบแล้ว · ผลที่บันทึกไว้', textByClass(b.body, 'lf-state'));
    check('complete lf-progress reads 200/200 · 10/10',
      textByClass(b.body, 'lf-progress') === 'คำตอบ 200 / 200 · รอบ 10 / 10',
      textByClass(b.body, 'lf-progress'));
    check('when no round has a waiting role the default selection is round 10',
      roundButtons(b.body).filter(n => n.getAttribute('aria-pressed') === 'true').map(n => n.getAttribute('data-round')).join(',') === '10');
    const tb = tallyOf(b.body);
    check('complete all-support round tallies 20/0/0/0',
      [tb.support, tb.reject, tb.abstain, tb.waiting].join('/') === '20/0/0/0',
      [tb.support, tb.reject, tb.abstain, tb.waiting].join('/'));
    check('complete fixture shows round 10 phase',
      textByClass(b.body, 'lf-phase-tag') === 'เฟสของรอบ 10' &&
      textByClass(b.body, 'lf-phase-name') === PHASES[9]);
  } else {
    check('behaviour suite can render the complete fixture', false, 'renderDebate is not a function');
  }

  // C. empty states in a fresh harness
  const c = renderIn(debateJs);
  if (typeof c.sandbox.window.renderDebate === 'function') {
    c.sandbox.window.renderDebate({ council: { roles: 20, rounds: 0, calls: 0, tokens: 0 } });
    let empty = allElements(c.body, el => el.classList.contains('lf-shell') && el.classList.contains('lf-empty'));
    check('missing debate renders .lf-shell.lf-empty',
      empty.length === 1 && roundButtons(c.body).length === 0,
      'empty shells: ' + empty.length + ', buttons: ' + roundButtons(c.body).length);
    check('empty state shows the two Thai empty-state texts',
      normalizedText(empty[0]).includes('ยังไม่มีข้อมูลการโต้วาที') &&
      normalizedText(empty[0]).includes('เมื่อ AI Council ส่งเสียงในแต่ละรอบ ข้อมูลการอภิปรายจะแสดงที่นี่'),
      normalizedText(empty[0]));

    c.sandbox.window.renderDebate({ council: { roles: 20, rounds: 3, calls: 5, tokens: 10, debate: incompleteDebate() } });
    check('a valid omega replaces the empty state with 10 round buttons and 20 roles',
      roundButtons(c.body).length === 10 && roleNodes(c.body).length === 20 &&
      !allElements(c.body, el => el.classList.contains('lf-empty')).some(el => el.classList.contains('lf-shell')),
      'buttons: ' + roundButtons(c.body).length + ', roles: ' + roleNodes(c.body).length);

    c.sandbox.window.renderDebate({ council: { debate: 'not-an-array' } });
    empty = allElements(c.body, el => el.classList.contains('lf-shell') && el.classList.contains('lf-empty'));
    check('non-array debate falls back to the empty state',
      empty.length === 1 && roundButtons(c.body).length === 0,
      'empty shells: ' + empty.length + ', buttons: ' + roundButtons(c.body).length);

    c.sandbox.window.renderDebate({ council: { debate: [] } });
    empty = allElements(c.body, el => el.classList.contains('lf-shell') && el.classList.contains('lf-empty'));
    check('empty debate array falls back to the empty state',
      empty.length === 1 && roundButtons(c.body).length === 0,
      'empty shells: ' + empty.length + ', buttons: ' + roundButtons(c.body).length);
  } else {
    check('behaviour suite can render the empty state', false, 'renderDebate is not a function');
  }
}

try {
  run();
} catch (err) {
  const msg = err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : String(err);
  failures.push('unexpected: ' + msg);
  console.log('FAIL: unexpected error: ' + msg);
}

console.log('\n' + passed + ' checks passed, ' + failures.length + ' failed (static: ' + counts.static +
  ', behaviour: ' + counts.behaviour + ')');
if (failures.length) process.exitCode = 1;
