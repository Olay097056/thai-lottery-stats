/* AI Council · AI Debate — Live Feed renderer.
   DOM-only (no injected styles); all visual styling lives in static/debate.css. */
(function () {
  'use strict';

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
    ['exploratory_verdict_judge', 'ผู้พิพากษาข้อสรุปเชิงสำรวจ']
  ];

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
    'บทสรุปขั้นสุดท้าย'
  ];

  const VOTE = {
    support: { label: 'สนับสนุน', className: 'lf-vote lf-vote-support' },
    reject: { label: 'คัดค้าน', className: 'lf-vote lf-vote-reject' },
    abstain: { label: 'งดออกเสียง', className: 'lf-vote lf-vote-abstain' },
    waiting: { label: 'รอเสียง', className: 'lf-vote lf-vote-waiting' }
  };

  const TALLY = [
    ['support', 'สนับสนุน', 'lf-support'],
    ['reject', 'คัดค้าน', 'lf-reject'],
    ['abstain', 'งดออกเสียง', 'lf-abstain'],
    ['waiting', 'รอเสียง', 'lf-waiting']
  ];

  const ROUND_COUNT = 10;
  const ROLE_COUNT = ROLES.length;
  const TOTAL_VOTES = ROUND_COUNT * ROLE_COUNT;
  const EMPTY_TITLE = 'ยังไม่มีข้อมูลการโต้วาที';
  const EMPTY_TEXT = 'เมื่อ AI Council ส่งเสียงในแต่ละรอบ ข้อมูลการอภิปรายจะแสดงที่นี่';

  let view = null;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  function fmtCount(value) {
    if (typeof value === 'boolean' || value === null || value === undefined || value === '') return '—';
    const n = Number(value);
    return Number.isFinite(n) ? n.toLocaleString('th-TH') : '—';
  }

  // 10 rounds x 20 roles; anything missing or unexpected is 'waiting'.
  function normalize(source) {
    if (!Array.isArray(source) || source.length === 0) return null;
    const data = Array.from({ length: ROUND_COUNT }, () => new Array(ROLE_COUNT).fill('waiting'));
    source.forEach(item => {
      if (!item || typeof item !== 'object') return;
      const round = Number(item.round);
      if (!Number.isInteger(round) || round < 1 || round > ROUND_COUNT) return;
      const votes = item.votes;
      if (!votes || typeof votes !== 'object' || Array.isArray(votes)) return;
      ROLES.forEach(([id], index) => {
        const value = Object.prototype.hasOwnProperty.call(votes, id) ? votes[id] : undefined;
        if (value === 'support' || value === 'reject' || value === 'abstain') data[round - 1][index] = value;
      });
    });
    return data;
  }

  function totals(data) {
    let cast = 0;
    let fullRounds = 0;
    data.forEach(row => {
      let rowCast = 0;
      row.forEach(vote => { if (vote !== 'waiting') rowCast++; });
      cast += rowCast;
      if (rowCast === ROLE_COUNT) fullRounds++;
    });
    return { cast, fullRounds };
  }

  function defaultSelection(data) {
    const index = data.findIndex(row => row.indexOf('waiting') >= 0);
    return index < 0 ? ROUND_COUNT - 1 : index;
  }

  function refresh(st, data, council) {
    st.data = data;
    st.selected = Math.min(ROUND_COUNT - 1, Math.max(0, st.selected));
    const { cast, fullRounds } = totals(data);
    const complete = cast === TOTAL_VOTES && fullRounds === ROUND_COUNT;

    st.root.setAttribute('data-state', complete ? 'complete' : 'incomplete');
    st.state.textContent = complete ? 'จบแล้ว · ผลที่บันทึกไว้' : 'ยังไม่สมบูรณ์';
    st.progress.textContent = 'คำตอบ ' + cast + ' / ' + TOTAL_VOTES + ' · รอบ ' + fullRounds + ' / ' + ROUND_COUNT;

    st.council.roles.textContent = fmtCount(council.roles);
    st.council.rounds.textContent = fmtCount(council.rounds);
    st.council.calls.textContent = fmtCount(council.calls);
    st.council.tokens.textContent = fmtCount(council.tokens);

    st.buttons.forEach((button, index) => {
      button.setAttribute('aria-pressed', index === st.selected ? 'true' : 'false');
    });

    const row = data[st.selected];
    st.phaseTag.textContent = 'เฟสของรอบ ' + String(st.selected + 1).padStart(2, '0');
    st.phaseName.textContent = PHASES[st.selected];

    const tally = { support: 0, reject: 0, abstain: 0, waiting: 0 };
    row.forEach(vote => { tally[vote]++; });
    st.counts.support.textContent = String(tally.support);
    st.counts.reject.textContent = String(tally.reject);
    st.counts.abstain.textContent = String(tally.abstain);
    st.counts.waiting.textContent = String(tally.waiting);

    st.cards.forEach((card, index) => {
      const vote = row[index];
      const meta = VOTE[vote] || VOTE.waiting;
      card.item.setAttribute('data-vote', vote);
      card.item.className = 'lf-role';
      card.vote.className = meta.className;
      card.vote.textContent = meta.label;
    });
  }

  function select(index) {
    if (!view || !view.st || !view.st.buttons) return;
    if (!Number.isInteger(index) || index < 0 || index >= ROUND_COUNT) return;
    if (index === view.st.selected) return;
    view.st.selected = index;
    refresh(view.st, view.st.data, view.council);
  }

  function buildEmpty() {
    const root = el('div', 'lf-shell lf-empty');
    root.append(
      el('strong', 'lf-empty-title', EMPTY_TITLE),
      el('span', 'lf-empty-text', EMPTY_TEXT)
    );
    return root;
  }

  function build(body, data, council, selected) {
    body.textContent = '';
    const root = el('div', 'lf-shell');
    root.setAttribute('data-state', 'incomplete');

    const head = el('div', 'lf-head');
    const state = el('span', 'lf-state');
    const progress = el('span', 'lf-progress');
    head.append(state, progress);

    const councilList = el('dl', 'lf-council');
    const councilRefs = {};
    [['roles', 'บทบาท'], ['rounds', 'รอบ'], ['calls', 'การเรียก'], ['tokens', 'โทเค็น']].forEach(([key, label]) => {
      const cell = el('div');
      const dd = el('dd', '', '—');
      dd.setAttribute('data-lf', key);
      cell.append(el('dt', '', label), dd);
      councilList.append(cell);
      councilRefs[key] = dd;
    });

    const rounds = el('div', 'lf-rounds');
    rounds.setAttribute('role', 'group');
    rounds.setAttribute('aria-label', 'เลือกรอบการอภิปราย');
    const buttons = Array.from({ length: ROUND_COUNT }, (_, index) => {
      const button = el('button', 'lf-round', 'รอบ ' + (index + 1));
      button.type = 'button';
      button.setAttribute('data-round', String(index + 1));
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => select(index));
      rounds.append(button);
      return button;
    });

    const phase = el('div', 'lf-phase');
    const phaseTag = el('span', 'lf-phase-tag');
    const phaseName = el('strong', 'lf-phase-name');
    phase.append(phaseTag, phaseName);

    const tallyBox = el('div', 'lf-tally');
    const counts = {};
    TALLY.forEach(([key, label, modifier]) => {
      const box = el('div', 'lf-count ' + modifier);
      const value = el('strong', '', '0');
      box.append(el('span', '', label), value);
      tallyBox.append(box);
      counts[key] = value;
    });

    const roles = el('ul', 'lf-roles');
    roles.setAttribute('aria-label', 'สถานะรายบทบาท');
    const cards = ROLES.map(([id, label]) => {
      const item = el('li', 'lf-role');
      item.setAttribute('data-role', id);
      item.setAttribute('data-vote', 'waiting');
      const vote = el('span', VOTE.waiting.className, VOTE.waiting.label);
      item.append(el('strong', 'lf-role-name', label), vote);
      roles.append(item);
      return { item, vote };
    });

    root.append(head, councilList, rounds, phase, tallyBox, roles);
    body.append(root);

    const st = { root, state, progress, council: councilRefs, buttons, phaseTag, phaseName, counts, cards, data, selected };
    refresh(st, data, council);
    return st;
  }

  function councilOf(omega) {
    const council = omega && omega.council;
    return council && typeof council === 'object' ? council : {};
  }

  window.renderDebate = function (omega) {
    const body = document.getElementById('debate-body');
    if (!body) return;
    const council = councilOf(omega);
    const data = normalize(council.debate);
    const metrics = {
      roles: council.roles,
      rounds: council.rounds,
      calls: council.calls,
      tokens: council.tokens
    };
    const connected = !!(view && view.body === body && view.root && body.contains(view.root));

    if (!data) {
      if (connected && view.empty) return;
      const root = buildEmpty();
      body.textContent = '';
      body.append(root);
      view = { body, root, empty: true, st: null, sig: '' };
      return;
    }

    const sig = JSON.stringify(data) + '|' + JSON.stringify([metrics.roles, metrics.rounds, metrics.calls, metrics.tokens]);
    if (connected && !view.empty && view.sig === sig) return;

    if (connected && !view.empty && view.st) {
      view.council = metrics;
      refresh(view.st, data, metrics);
      view.sig = sig;
      return;
    }

    const st = build(body, data, metrics, defaultSelection(data));
    view = { body, root: st.root, empty: false, st, sig, council: metrics };
  };
})();
