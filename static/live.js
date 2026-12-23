(() => {
  'use strict';
  const API = '/api/llm-god/live';
  const RE_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const STAGE = { analyse: 'วิเคราะห์', propose: 'เสนอ', critique: 'วิจารณ์', select: 'คัดเลือก' };
  const STAGE_TITLE = { analyse: 'วิเคราะห์สถิติ', propose: 'เสนอชุดเลข', critique: 'ตรวจจุดอ่อน', select: 'คัดเลือก 5 ชุด' };
  const STAGE_ACTION = {
    analyse: 'ตรวจสอบรูปแบบและสถิติจากผลการออกรางวัลย้อนหลัง เพื่อดูแนวโน้มของตัวเลข',
    propose: 'สร้างชุดตัวเลขผู้สมัครจากสถิติย้อนหลังเพื่อนำไปตรวจสอบในขั้นถัดไป',
    critique: 'ให้คะแนนชุดตัวเลขผู้สมัครแต่ละชุด และปฏิเสธชุดที่ได้คะแนนต่ำหรือไม่ผ่านเงื่อนไขโดยตัดออกจากรายการ',
    select: 'เลือกชุดตัวเลข 5 ชุดสุดท้ายที่แตกต่างกันและผ่านเงื่อนไขจากชุดที่เหลือ'
  };
  const STATUS = { idle: 'ว่าง', waiting: 'รอ', running: 'กำลังทำงาน', done: 'เสร็จสิ้น', failed: 'ล้มเหลว' };
  const STATES = new Set(['waiting', 'running', 'done', 'failed']);
  const $ = id => document.getElementById(id);
  const el = { connection: $('connection'), date: $('date'), latest: $('latest'), status: $('status'), model: $('model'), current: $('current'), description: $('description'), stages: $('stages'), events: $('events') };
  const fmtTime = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const fmtDateTime = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const num = v => (v === null || v === undefined || v === '' ? NaN : Number(v));
  const fmtNum = v => (Number.isFinite(num(v)) ? num(v).toLocaleString('th-TH') : '—');
  const fmtDuration = ms => {
    const v = num(ms);
    return !Number.isFinite(v) || v < 0 ? '—' : v < 60000 ? (v / 1000).toFixed(1) + ' วินาที' : Math.floor(v / 60000) + ' นาที ' + Math.floor((v % 60000) / 1000) + ' วินาที';
  };
  const fmtTokens = v => (v === null || v === undefined ? '—' : fmtNum(v));
  const attemptOf = v => {
    const n = num(v);
    return Number.isFinite(n) && n >= 1 ? Math.trunc(n) : null;
  };
  const attemptLabel = a => (a === null ? '' : `ครั้งที่ ${a}${a > 1 ? ' (ลองใหม่)' : ''}`);
  const durationLabel = ms => {
    const v = num(ms);
    return Number.isFinite(v) && v >= 0 ? `ใช้เวลา ${fmtDuration(v)}` : '';
  };
  const tokenLabel = v => (Number.isFinite(num(v)) ? `${fmtNum(v)} โทเค็น` : '');
  const fmtEventTime = t => {
    const d = t === null || t === undefined ? null : new Date(t);
    return d && !Number.isNaN(d.getTime()) ? fmtDateTime.format(d) : 'ไม่ได้บันทึกเวลา';
  };
  const params = new URLSearchParams(window.location.search);
  let date = RE_DATE.test(params.get('date') || '') ? params.get('date') : '';
  let editingDate = false;
  if (el.date) el.date.value = date;
  function article(cls, title, details) {
    const a = document.createElement('article'), s = document.createElement('strong'), p = document.createElement('p');
    a.className = STATES.has(cls) ? cls : 'waiting'; s.textContent = title; p.textContent = details;
    a.append(s, p); return a;
  }
  const stageName = v => STAGE[v] || (typeof v === 'string' ? v : '');
  const stageTitle = v => STAGE_TITLE[v] || stageName(v);
  const stageLabel = s => (STATUS[s.status] || s.status || '');
  const isWaiting = s => !s || s.status === 'waiting' || !STATES.has(s.status);
  const attemptText = s => {
    const a = attemptOf(s.attempt);
    return a === null ? '' : attemptLabel(a);
  };
  const runMeta = s => {
    if (!s) return '';
    const parts = [];
    if (attemptText(s)) parts.push(attemptText(s));
    if (durationLabel(s.elapsed_ms)) parts.push(durationLabel(s.elapsed_ms));
    if (tokenLabel(s.tokens)) parts.push(tokenLabel(s.tokens));
    return parts.length ? ' · ' + parts.join(' · ') : '';
  };
  const stageDetails = s => {
    if (isWaiting(s)) return 'รอขั้นตอนก่อนหน้า';
    const parts = [stageLabel(s)];
    if (attemptText(s)) parts.push(attemptText(s));
    parts.push(durationLabel(s.elapsed_ms) || `ใช้เวลา ${fmtDuration(s.elapsed_ms)}`);
    parts.push(tokenLabel(s.tokens) || `${fmtTokens(s.tokens)} โทเค็น`);
    return parts.join(' · ');
  };
  const eventDetails = e => {
    if (isWaiting(e)) return 'รอขั้นตอนก่อนหน้า';
    const parts = [stageLabel(e), fmtEventTime(e.time)];
    if (attemptText(e)) parts.push(attemptText(e));
    return parts.join(' · ');
  };
  const findLast = (arr, fn) => {
    for (let i = arr.length - 1; i >= 0; i--) if (fn(arr[i])) return arr[i];
    return null;
  };
  const hero = (stages, status, statusLabel) => {
    let active = null;
    if (status === 'failed') active = findLast(stages, s => s && s.status === 'failed') || stages[stages.length - 1] || null;
    else if (status === 'done') active = stages[stages.length - 1] || null;
    else active = stages.find(s => s && s.status === 'running') || findLast(stages, s => s && s.status === 'failed') || null;
    const state = status === 'failed' ? 'failed' : status === 'done' ? 'done' : active && active.status === 'failed' ? 'failed' : active && active.status === 'done' ? 'done' : active && active.status === 'running' ? 'running' : status;
    const name = active ? stageTitle(active.stage) || stageLabel(active) || statusLabel : '';
    const action = active && STAGE_ACTION[active.stage] ? STAGE_ACTION[active.stage] : '';
    const meta = runMeta(active);
    if (state === 'failed') {
      const where = name ? `ที่ขั้น${name}` : '';
      return { title: `หยุดทำงาน${where}`, description: `หยุดทำงาน${where}${action ? ' — ' + action : ''}${meta}` };
    }
    if (state === 'done') {
      const where = name ? `ที่ขั้น${name}` : '';
      return { title: `เสร็จสิ้น${where}`, description: `เสร็จสิ้น${where}${action ? ' — ' + action : ''}${meta}` };
    }
    if (state === 'running' && active) {
      return { title: name || stageLabel(active), description: `${action || `${stageLabel(active)} ${stageName(active.stage)}`.trim()}${meta}` };
    }
    if (state === 'waiting') return { title: 'รอขั้นตอนก่อนหน้า', description: 'รอขั้นตอนก่อนหน้า' };
    if (state === 'idle') return { title: 'ยังไม่เริ่มทำงาน', description: 'ยังไม่เริ่มทำงาน' };
    return { title: name || statusLabel || '', description: `${name || statusLabel || ''}${meta}`.trim() };
  };
  function render(raw) {
    const data = raw && typeof raw === 'object' ? raw : {};
    const stages = Array.isArray(data.stages) ? data.stages : [], events = Array.isArray(data.events) ? data.events : [], status = typeof data.status === 'string' ? data.status : '', overall = STATUS[status] || status || '';
    if (el.date && !date && !editingDate && document.activeElement !== el.date && RE_DATE.test(data.date || '')) el.date.value = data.date;
    if (el.status) el.status.textContent = overall;
    if (el.model) el.model.textContent = data.model === null || data.model === undefined ? '' : String(data.model);
    const heading = hero(stages, status, overall);
    if (el.current) el.current.textContent = heading.title;
    if (el.description) el.description.textContent = heading.description;
    if (el.stages) el.stages.replaceChildren(...stages.map(s => { const x = s || {}; return article(x.status, stageName(x.stage), stageDetails(x)); }));
    if (el.events) {
      if (events.length) el.events.replaceChildren(...events.map(e => { const x = e || {}; return article(x.status, stageName(x.stage), eventDetails(x)); }));
      else el.events.replaceChildren(article('waiting', 'ยังไม่มีเหตุการณ์', 'รอขั้นตอนก่อนหน้าเพื่อบันทึกเหตุการณ์แรก'));
    }
    const omega = data.omega && typeof data.omega === 'object' ? data.omega : {};
    window.renderDebate?.(omega);
document.querySelectorAll('dd[data-omega]').forEach(dd => {
      const value = String(dd.getAttribute('data-omega') || '').split('.').filter(Boolean).reduce((obj, key) => (obj === null || obj === undefined ? undefined : obj[key]), omega);
      dd.textContent = value === null || value === undefined || (typeof value === 'object' && !Array.isArray(value)) ? '—' : Array.isArray(value) ? fmtNum(value.length) : typeof value === 'number' ? fmtNum(value) : typeof value === 'boolean' ? (value ? 'ใช่' : 'ไม่ใช่') : String(value);
    });
    if (el.latest) el.latest.textContent = fmtTime.format(new Date());
  }
  const setConnection = (text, state) => {
    if (!el.connection) return;
    el.connection.textContent = text;
    el.connection.className = state ? `badge ${state}` : 'badge';
  };
  let seq = 0, controller = null, busy = false, timer = null;
  async function load(force) {
    if (busy && !force) return;
    if (controller) controller.abort();
    controller = new AbortController();
    const my = ++seq, requested = date;
    busy = true; setConnection('กำลังเชื่อมต่อ...');
    try {
      const url = API + (requested ? '?date=' + encodeURIComponent(requested) : '');
      const res = await fetch(url, { signal: controller.signal, cache: 'no-store', headers: { Accept: 'application/json' } });
      if (res && res.ok === false) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (my !== seq || requested !== date) return;
      render(data); setConnection('เชื่อมต่อแล้ว', 'done');
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (my === seq) setConnection('ขาดการเชื่อมต่อ', 'failed');
    } finally { if (my === seq) busy = false; }
  }
  if (el.date) {
    el.date.addEventListener('focus', () => { editingDate = true; });
    el.date.addEventListener('input', () => { editingDate = true; });
    el.date.addEventListener('blur', () => { editingDate = false; });
    el.date.addEventListener('change', () => {
      editingDate = false;
      date = RE_DATE.test(el.date.value) ? el.date.value : '';
      try {
        const url = new URL(window.location.href); if (date) url.searchParams.set('date', date); else url.searchParams.delete('date');
        window.history.replaceState(null, '', url.href);
      } catch (_) {}
      load(true);
    });
  }
  const stopPolling = () => { if (timer) { clearInterval(timer); timer = null; } };
  const startPolling = () => { stopPolling(); if (!document.hidden) timer = setInterval(() => load(false), 2000); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopPolling(); else startPolling(); });
  startPolling(); load(true);
})();