/* 生成会计分录-Rjxerp · Web 版界面控制器 */
(function () {
  'use strict';
  const E = window.JournalEngine;
  const CFG_KEY = 'rjxerp_journal_config_v1';
  const HIST_KEY = 'rjxerp_journal_history_v1';
  const THEME_KEY = 'rjxerp_journal_theme_v1';
  const $ = id => document.getElementById(id);
  const clean = s => String(s || '').trim();
  const esc = s => String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let ocrWorker = null;
  let ocrWorkerLang = '';
  let ocrBusy = false;
  let ocrCancelFn = null;
  let ocrCancelPending = false;
  const OCR_LANGS = ['chi_sim+eng', 'chi_sim', 'eng'];
  const OcrUI = window.OcrEnhance;   // ocr.js：本地 OCR 增强引擎（预处理 + 版面分析 + 排版重建）
  let ocrPreviewShown = false;
  let paymentAutoFilled = false;   // 款项收付方式是否由票据识别自动填入
  let paymentAutoFillBackup = '';  // 自动填入前的收付方式，用于复位时还原用户原选择
  let invoiceResetSeq = 0;         // 票据录入模块重置序号：使清空前启动的识别结果失效
  let fileInfoInitialText = '';    // 上传区初始提示文案（模块回到空白态时恢复）

  let config = loadConfig();
  let history = loadHistory();
  let lastInput = null;
  let queue = [];
  let lastResultText = '';
  let lastResultOk = false;

  function loadConfig() {
    try {
      const saved = JSON.parse(localStorage.getItem(CFG_KEY) || 'null');
      if (!saved) return JSON.parse(JSON.stringify(E.DEFAULT_CONFIG));
      const base = JSON.parse(JSON.stringify(E.DEFAULT_CONFIG));
      const merged = Object.assign(base, saved, {
        policy: Object.assign({}, base.policy, saved.policy || {}),
        ai: Object.assign({}, base.ai, saved.ai || {}),
        ocr: Object.assign({ enhance: true }, base.ocr, saved.ocr || {})
      });
      if (typeof merged.ocr.enhance !== 'boolean') merged.ocr.enhance = true;
      if (saved && saved.chart) merged.chart = saved.chart; else merged.chart = base.chart;
      try { if (E.chartErrors(merged.chart).length) merged.chart = base.chart; } catch (e) { merged.chart = base.chart; }
      return merged;
    } catch (e) { return JSON.parse(JSON.stringify(E.DEFAULT_CONFIG)); }
  }
  function saveConfig() {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(config)); }
    catch (e) { toast('设置保存失败：浏览器本地存储不可用或已满'); }
  }
  function loadHistory() {
    try {
      const arr = JSON.parse(localStorage.getItem(HIST_KEY) || '[]');
      return Array.isArray(arr)
        ? arr.filter(h => h && typeof h.text === 'string' && h.text.trim()).slice(0, 20)
        : [];
    } catch (e) { return []; }
  }
  function saveHistory() {
    try { localStorage.setItem(HIST_KEY, JSON.stringify(history.slice(0, 20))); } catch (e) { /* 本地存储不可用时仅保留内存历史 */ }
  }

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }
  function now() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  /* ---------- 主题与设置 ---------- */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    $('btnTheme').textContent = theme === 'dark' ? '切换浅色' : '切换深色';
  }
  applyTheme(localStorage.getItem(THEME_KEY) || 'light');
  $('btnTheme').onclick = () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next); localStorage.setItem(THEME_KEY, next);
  };

  function fillSettings() {
    $('cfgEntities').value = (Array.isArray(config.entities) ? config.entities : []).join('，');
    $('cfgCash').value = config.cashAccount || '现金';
    $('cfgBank').value = config.bankDetail || '';
    $('cfgRent').value = config.policy.rentIncome || '';
    $('cfgDeposit').value = config.policy.deposit || '';
    $('cfgUtility').value = config.policy.utility || '';
    $('cfgRepair').value = config.policy.repairCapitalize || '';
    $('cfgChart').value = JSON.stringify(config.chart || E.DEFAULT_CHART, null, 2);
    $('cfgAiEnabled').checked = !!config.ai.enabled;
    $('cfgAiBase').value = config.ai.baseUrl || '';
    $('cfgAiModel').value = config.ai.model || '';
    $('cfgAiKey').value = config.ai.apiKey || '';
    $('cfgOcrEnabled').checked = !!config.ocr.enabled;
    $('cfgOcrLang').value = OCR_LANGS.includes(config.ocr.lang) ? config.ocr.lang : 'chi_sim+eng';
    $('ocrEnhance').checked = config.ocr.enhance !== false;
  }
  // 按已配置的本企业主体重建「做账主体」下拉框：单一主体保留「本公司入账」，多主体逐个列出
  function renderSubjectOptions() {
    const sel = $('subjectChoice');
    const prev = sel.value;
    const ents = (Array.isArray(config.entities) ? config.entities : []).map(clean).filter(Boolean);
    let html = '<option value="auto">按配置本企业 / 上下文判定</option>';
    if (ents.length <= 1) {
      html += `<option value="own">本公司入账${ents[0] ? '（' + esc(ents[0]) + '）' : ''}</option>`;
    } else {
      ents.forEach(e => { html += `<option value="entity:${esc(e)}">本公司入账 · ${esc(e)}</option>`; });
    }
    html += '<option value="buyer">票据购买方</option><option value="seller">票据销售方</option><option value="custom">自定义主体</option>';
    sel.innerHTML = html;
    const values = Array.from(sel.options).map(o => o.value);
    sel.value = values.includes(prev) ? prev : 'auto';
  }
  // 校验并合并外部导入的配置：字段类型与枚举不合法时回退默认值，API Key 缺省保留本机原值
  function mergeConfig(raw) {
    const base = JSON.parse(JSON.stringify(E.DEFAULT_CONFIG));
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const out = base;
    if (Array.isArray(src.entities)) out.entities = src.entities.filter(x => typeof x === 'string').map(clean).filter(Boolean).slice(0, 20);
    if (typeof src.bankDetail === 'string') out.bankDetail = clean(src.bankDetail).slice(0, 60);
    const pol = src.policy && typeof src.policy === 'object' ? src.policy : {};
    const allowedPolicy = {
      rentIncome: ['', '主营业务收入', '其他业务收入'], deposit: ['', '其他应付款', '预收账款'],
      utility: ['', '公司自用', '代收代付'], repairCapitalize: ['', '费用化', '资本化']
    };
    Object.keys(allowedPolicy).forEach(k => { out.policy[k] = allowedPolicy[k].includes(pol[k]) ? pol[k] : ''; });
    const ai = src.ai && typeof src.ai === 'object' ? src.ai : {};
    out.ai = {
      enabled: typeof ai.enabled === 'boolean' ? ai.enabled : base.ai.enabled,
      baseUrl: typeof ai.baseUrl === 'string' ? clean(ai.baseUrl).slice(0, 300) : '',
      model: typeof ai.model === 'string' ? clean(ai.model).slice(0, 100) : '',
      apiKey: typeof ai.apiKey === 'string' && ai.apiKey ? clean(ai.apiKey) : (config.ai.apiKey || '')
    };
    if (ai.timeoutMs !== undefined) {
      const t = Number(ai.timeoutMs);
      if (Number.isFinite(t) && t >= 1000 && t <= 120000) out.ai.timeoutMs = t;
    }
    const ocr = src.ocr && typeof src.ocr === 'object' ? src.ocr : {};
    out.ocr = {
      enabled: typeof ocr.enabled === 'boolean' ? ocr.enabled : base.ocr.enabled,
      lang: OCR_LANGS.includes(ocr.lang) ? ocr.lang : base.ocr.lang,
      enhance: typeof ocr.enhance === 'boolean' ? ocr.enhance : (base.ocr.enhance !== false)
    };
    if (src.chart && typeof src.chart === 'object' && !Array.isArray(src.chart) && !E.chartErrors(src.chart).length) {
      out.chart = E.cleanChart(src.chart);
    } else {
      out.chart = base.chart;
    }
    return out;
  }
  function reflectExternalOptions() {
    const aiOn = !!config.ai.enabled;
    $('btnAiParse').style.display = aiOn ? '' : 'none';
    $('aiConsentWrap').style.display = aiOn ? '' : 'none';
    $('btnLocalOcr').disabled = !config.ocr.enabled;
    $('btnLocalOcr').textContent = config.ocr.enabled ? '本地 OCR 识别' : '本地 OCR 识别（需在设置中启用）';
    $('privacyBadge').textContent = aiOn
      ? '● 已启用外部 AI（需逐次确认发送）· 本地规则与 OCR 不上传'
      : (config.ocr.enabled ? '● 本地离线运行，OCR 图片不上传' : '● 纯本地运行，账务数据不上传');
    $('privacyBadge').className = 'badge ' + (aiOn ? 'warn' : 'ok');
  }
  $('btnSettings').onclick = () => { fillSettings(); $('settingsMask').classList.add('open'); };
  $('btnCloseSettings').onclick = () => $('settingsMask').classList.remove('open');
  $('settingsMask').onclick = e => { if (e.target === $('settingsMask')) $('settingsMask').classList.remove('open'); };
  $('btnSaveSettings').onclick = () => {
    let chart;
    try { chart = JSON.parse($('cfgChart').value); }
    catch (e) { toast('科目表 JSON 格式有误，请修正后再保存'); return; }
    const chartErrs = E.chartErrors(chart);
    if (chartErrs.length) { toast('科目表校验未通过：' + chartErrs[0]); return; }
    config.entities = $('cfgEntities').value.split(/[,，\n]/).map(clean).filter(Boolean);
    config.cashAccount = $('cfgCash').value;
    config.bankDetail = clean($('cfgBank').value);
    config.policy = {
      rentIncome: $('cfgRent').value, deposit: $('cfgDeposit').value,
      utility: $('cfgUtility').value, repairCapitalize: $('cfgRepair').value
    };
    config.ai = Object.assign({}, config.ai, {
      enabled: $('cfgAiEnabled').checked, baseUrl: clean($('cfgAiBase').value),
      apiKey: clean($('cfgAiKey').value), model: clean($('cfgAiModel').value)
    });
    config.ocr = { enabled: $('cfgOcrEnabled').checked, lang: OCR_LANGS.includes($('cfgOcrLang').value) ? $('cfgOcrLang').value : 'chi_sim+eng', enhance: $('ocrEnhance').checked };
    config.chart = E.cleanChart(chart);
    saveConfig(); renderSubjectOptions(); reflectExternalOptions(); $('settingsMask').classList.remove('open');
    toast('设置已保存到本机浏览器');
  };
  $('btnResetSettings').onclick = () => {
    if (!window.confirm('恢复默认会清空已填的 API 地址、模型、API Key、OCR 语言、4 项核算政策，并把科目表恢复为内置参考科目表，确定继续吗？')) return;
    config = JSON.parse(JSON.stringify(E.DEFAULT_CONFIG));
    saveConfig(); fillSettings(); renderSubjectOptions(); reflectExternalOptions(); toast('已恢复默认设置');
  };
  // 导出设置：不含 API Key，避免密钥随 JSON 文件外传
  $('btnExportCfg').onclick = () => {
    const out = JSON.parse(JSON.stringify(config));
    if (out.ai) delete out.ai.apiKey;
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const name = `分录工具设置-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
    const blob = new Blob([JSON.stringify(out, null, 2)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('已导出 ' + name + '（不含 API Key）');
  };
  $('btnImportCfg').onclick = () => $('cfgFile').click();
  $('cfgFile').onchange = e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 200 * 1024) { toast('导入失败：设置文件超过 200KB，已忽略'); return; }
    const rd = new FileReader();
    rd.onload = () => {
      let raw;
      try { raw = JSON.parse(String(rd.result || '')); }
      catch (err) { toast('导入失败：文件不是合法 JSON'); return; }
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) { toast('导入失败：JSON 顶层必须是对象'); return; }
      config = mergeConfig(raw);
      saveConfig(); fillSettings(); renderSubjectOptions(); reflectExternalOptions();
      toast('设置已导入并保存到本机浏览器');
    };
    rd.onerror = () => toast('导入失败：无法读取文件');
    rd.readAsText(f, 'utf-8');
  };

  /* ---------- 标签页 ---------- */
  document.querySelectorAll('.tab').forEach(tab => {
    tab.onclick = () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      tab.classList.add('active');
      $('tab-text').style.display = tab.dataset.tab === 'text' ? '' : 'none';
      $('tab-invoice').style.display = tab.dataset.tab === 'invoice' ? '' : 'none';
    };
  });
  function switchTab(name) {
    const t = document.querySelector(`.tab[data-tab="${name}"]`);
    if (t) t.click();
  }

  /* ---------- 示例 ---------- */
  const examples = E.EXAMPLES;
  $('exampleChips').innerHTML = examples.slice(0, 12).map((ex, i) =>
    `<button class="chip" data-ex="${i}">${ex.name}</button>`).join('') +
    '<button class="chip" id="btnMoreEx">展开全部示例</button>';
  function bindExampleChips() {
    document.querySelectorAll('[data-ex]').forEach(b => {
      b.onclick = () => { $('bizText').value = examples[Number(b.dataset.ex)].text; $('bizText').focus(); };
    });
    const more = $('btnMoreEx');
    if (more) more.onclick = () => {
      $('exampleChips').innerHTML = examples.map((ex, i) => `<button class="chip" data-ex="${i}">${ex.name}</button>`).join('');
      bindExampleChips();
    };
  }
  bindExampleChips();
  $('btnFillTelecom').onclick = () => {
    switchTab('text');
    $('bizText').value = '本公司现金支付中国电信基础及增值电信服务费131.00元，公司自用';
  };

  /* ---------- 公共输入 ---------- */
  function common() {
    return {
      subjectChoice: $('subjectChoice').value,
      customSubject: clean($('customSubject').value),
      payment: $('payment').value,
      bankDetail: clean($('bankDetail').value)
    };
  }

  /* ---------- 结果展示 ---------- */
  function renderGates(result, mode) {
    const gates = $('gates');
    const missing = result.missing || [];
    const hit = kw => missing.some(m => m.includes(kw));
    // 因前置字段（票种等）缺失而提前中止时，政策闸门尚未执行，标为「未校验」而非「通过」
    const notReached = !result.ok && hit('票据类型');
    const detailIssue = hit('明细') || hit('科目表') || hit('总账') || hit('收入科目') || hit('款项') || hit('银行明细');
    const status = {
      subject: result.ok ? '通过' : (hit('做账主体') ? '信息不足' : '通过'),
      amount: result.ok ? '通过' : (hit('金额') || hit('价税合计') || hit('税额') ? '信息不足' : '通过'),
      policy: result.ok ? '通过' : notReached ? '未校验'
        : (hit('归类') || hit('押金') || hit('水电') || hit('资本化') || hit('折旧计入科目') || hit('业务实质') || detailIssue ? '信息不足' : '通过'),
      contract: result.ok ? '通过' : (hit('输出契约') ? '未通过' : '待补全')
    };
    const desc = {
      subject: result.ok ? `主体：${result.meta && result.meta.subject || '已确认'}` : (hit('做账主体') ? '票据购销方均非默认主体，需指定' : '主体视角已确认'),
      amount: result.ok ? '含税/不含税/税额校验一致' : (hit('金额') ? '金额缺失或口径冲突' : '金额口径已校验'),
      policy: result.ok ? '业务实质、核算政策与明细科目已匹配' : notReached ? '前置字段补齐后再执行本科目政策校验'
        : detailIssue ? '需补齐明细科目（往来单位/银行明细/税种）或维护科目表'
        : (hit('归类') || hit('押金') || hit('水电') || hit('资本化') ? '需先设置企业核算政策' : '业务实质待确认'),
      contract: result.ok ? '借贷相等、两位小数、摘要与匹配依据完整' : '仅在信息齐全后执行输出校验'
    };
    const items = [
      ['1. 主体闸门', status.subject, desc.subject],
      ['2. 金额校验', status.amount, desc.amount],
      ['3. 科目与政策闸门', status.policy, desc.policy],
      ['4. 输出契约自检', status.contract, desc.contract]
    ];
    gates.innerHTML = items.map(([name, st, d]) => {
      const cls = st === '通过' ? 'pass' : (st === '信息不足' || st === '未通过' ? 'fail' : 'pending');
      return `<div class="gate ${cls}"><div class="g-name">${esc(name)} <span>${esc(st)}</span></div><div class="g-desc">${esc(d)}</div></div>`;
    }).join('');
    $('resultBadge').textContent = result.ok ? (mode === 'queue' ? '队列全部通过' : '通过') : '信息不足';
    $('resultBadge').className = 'badge ' + (result.ok ? 'ok' : 'warn');
  }

  function fixPanelFor(result) {
    const panel = $('fixPanel');
    const missing = result.missing || [];
    if (result.ok || !missing.length) { panel.style.display = 'none'; panel.innerHTML = ''; return; }
    let html = '<div class="fix-title">快捷补全（补全后重新生成）</div>';
    if (missing.some(m => m.includes('明细') || m.includes('科目表') || m.includes('总账') || m.includes('银行明细'))) {
      html += '<div class="fix-row">科目/明细：<button class="btn sm" data-fix="open-settings">打开设置核对科目表与默认银行明细</button></div>';
    }
    if (missing.some(m => m.includes('做账主体'))) {
      html += '<div class="fix-row">做账主体：' +
        '<button class="btn sm" data-fix="subject-own">本公司入账</button>' +
        '<button class="btn sm" data-fix="subject-buyer">按购买方</button>' +
        '<button class="btn sm" data-fix="subject-seller">按销售方</button></div>';
    }
    if (missing.some(m => m.includes('收付方式'))) {
      html += '<div class="fix-row">支付方式：' +
        '<button class="btn sm" data-fix="pay-现金">现金</button>' +
        '<button class="btn sm" data-fix="pay-银行">银行</button>' +
        '<button class="btn sm" data-fix="pay-挂账">挂账</button></div>';
    }
    const policyMap = [
      ['rentIncome', '门面租金收入归类', ['主营业务收入', '其他业务收入']],
      ['deposit', '租赁押金科目', ['其他应付款', '预收账款']],
      ['utility', '租户水电口径', ['公司自用', '代收代付']],
      ['repairCapitalize', '大额修缮资本化标准', ['费用化', '资本化']]
    ];
    for (const [key, label, opts] of policyMap) {
      if (missing.some(m => m.includes(label))) {
        html += `<div class="fix-row">${label}：<select data-fix="policy-${key}"><option value="">请选择</option>` +
          opts.map(o => `<option value="${o}">${o}</option>`).join('') + '</select></div>';
      }
    }
    if (missing.some(m => m.includes('金额') || m.includes('票据') || m.includes('用途'))) {
      const isText = lastInput && lastInput.source === 'text';
      html += isText
        ? '<div class="fix-row"><button class="btn sm" data-fix="goto-text">返回文字描述核对金额</button></div>'
        : '<div class="fix-row"><button class="btn sm" data-fix="goto-invoice">前往票据表单核对字段</button></div>';
    }
    panel.innerHTML = html;
    panel.style.display = '';
    panel.querySelectorAll('[data-fix]').forEach(el => {
      const handler = () => {
        const v = el.dataset.fix;
        if (v.startsWith('subject-')) { $('subjectChoice').value = v.slice(8); }
        else if (v.startsWith('pay-')) { $('payment').value = v.slice(4); paymentAutoFilled = false; }
        else if (v === 'open-settings') { $('btnSettings').click(); return; }
        else if (v === 'goto-invoice') { switchTab('invoice'); return; }
        else if (v === 'goto-text') { switchTab('text'); $('bizText').focus(); return; }
        else if (v.startsWith('policy-')) {
          const key = v.slice(7);
          config.policy[key] = el.value;
          if (!el.value) return;
          saveConfig();
        }
        if (lastInput) generate(Object.assign({}, lastInput, common()));
      };
      if (el.tagName === 'SELECT') el.addEventListener('change', handler);
      else el.addEventListener('click', handler);
    });
  }

  // 结果区渲染：把「会计科目（借 / 贷 / 摘要）」与「依据」分区，中间插入虚线分隔
  // 仅改变显示结构；复制、导出、历史记录仍使用 lastResultText 纯文本，内容与顺序不变
  function fillResultBox(box, text) {
    const raw = String(text === null || text === undefined ? '' : text);
    const lines = raw.split(/\r?\n/);
    if (!lines.some(l => /^依据[：:]/.test(l.trim()))) { box.textContent = raw; return; }
    box.textContent = '';
    const frag = document.createDocumentFragment();
    let entry = [], basis = [], basisOpen = false;
    const flushEntry = () => {
      if (!entry.length) return;
      const d = document.createElement('div');
      d.className = 'res-entry';
      d.textContent = entry.join('\n');
      frag.appendChild(d);
      entry = [];
    };
    const flushBasis = () => {
      if (!basis.length) return;
      const d = document.createElement('div');
      d.className = 'res-basis';
      d.textContent = basis.join('\n');
      frag.appendChild(d);
      basis = [];
    };
    lines.forEach(line => {
      const t = line.trim();
      if (!t) {
        flushEntry(); flushBasis(); basisOpen = false;
        const gap = document.createElement('div');
        gap.className = 'res-gap';
        frag.appendChild(gap);
        return;
      }
      if (/^依据[：:]/.test(t)) {
        flushEntry();
        if (!basisOpen) {
          const sep = document.createElement('div');
          sep.className = 'res-divider';
          sep.setAttribute('role', 'separator');
          sep.setAttribute('aria-label', '会计科目与依据的分隔线');
          frag.appendChild(sep);
          basisOpen = true;
        }
        basis.push(line);
      } else {
        if (basisOpen) { flushBasis(); basisOpen = false; }
        entry.push(line);
      }
    });
    flushEntry(); flushBasis();
    box.appendChild(frag);
  }

  function showResult(result, mode, input) {
    if (input) lastInput = input;
    lastResultText = result.ok ? result.text : result.line;
    lastResultOk = result.ok;
    const box = $('resultBox');
    fillResultBox(box, lastResultText);
    box.className = 'result-box ' + (result.ok ? '' : 'insufficient');
    $('statusLine').textContent = result.ok
      ? `状态：已通过四道闸门（含明细科目匹配） · ${now()}`
      : `状态：信息不足，仅输出一行补充提示 · ${now()}`;
    $('btnCopy').disabled = false; $('btnExport').disabled = false; $('btnExportCsv').disabled = false; $('btnExportXlsx').disabled = false;
    renderGates(result, mode || 'single');
    fixPanelFor(result);
    if (result.ok) {
      // 相邻重复的分录不重复写入历史
      if (!history.length || history[0].text !== result.text) {
        history.unshift({ time: now(), text: result.text, summary: result.summary });
        history = history.slice(0, 20); saveHistory();
      }
      renderHistory();
    }
  }

  function generate(input, mode) {
    const result = E.generate(config, input);
    showResult(result, mode, input);
    return result;
  }

  $('btnGenText').onclick = () => {
    const text = clean($('bizText').value);
    if (!text) { toast('请输入业务描述'); return; }
    generate(Object.assign({ source: 'text', text }, common()));
  };

  /* ---------- 票据表单 ---------- */
  const INV_FIELDS = ['docType', 'invoiceNo', 'invoiceDate', 'buyer', 'seller', 'amountExTax', 'tax', 'total', 'purpose', 'expenseAccount', 'remark'];
  function readInvoiceForm() {
    const obj = { source: 'invoice' };
    INV_FIELDS.forEach(k => { obj[k] = clean($(k).value); });
    return Object.assign(obj, common());
  }
  const DOC_TYPES = ['增值税电子普通发票', '增值税普通发票', '增值税专用发票', '收据', '银行回单', '费用报销单'];
  function normalizeDocType(v) {
    const s = clean(v);
    if (!s) return '';
    if (DOC_TYPES.includes(s)) return s;
    if (/专用发票/.test(s)) return '增值税专用发票';
    if (/电子.*普通发票|普通发票.*电子|电子发票/.test(s)) return '增值税电子普通发票';
    if (/普通发票/.test(s)) return '增值税普通发票';
    if (/收据/.test(s)) return '收据';
    if (/银行回单|回单/.test(s)) return '银行回单';
    if (/报销单/.test(s)) return '费用报销单';
    return '';
  }
  function fillInvoiceForm(data) {
    const d = data || {};
    // 识别新票据时整体覆盖：本次未识别的字段清空，避免与上一张票的字段混用
    INV_FIELDS.forEach(k => {
      let v = d[k];
      if (k === 'docType') v = normalizeDocType(v);
      $(k).value = (v === undefined || v === null) ? '' : String(v);
    });
    if (d.payment && ['现金', '银行', '挂账'].includes(d.payment)) {
      if (!paymentAutoFilled) paymentAutoFillBackup = $('payment').value;   // 仅首次自动填入时记录用户原选择
      $('payment').value = d.payment; paymentAutoFilled = true;
    }
    updateAmountCheck();
  }
  // 用户手动改选收付方式后，不再视为识别自动填入，清空时保留用户选择
  $('payment').addEventListener('change', () => { paymentAutoFilled = false; });
  // 票据识别 / 录入模块：恢复初始空白状态（清空已上传或已识别图片、识别文本、票面字段与明细）
  function resetInvoiceModule() {
    invoiceResetSeq++;                                          // 使清空前启动的识别 / 解析结果失效
    if (ocrBusy) { ocrCancelPending = true; if (ocrCancelFn) ocrCancelFn(); }   // 中断进行中的本地识别
    $('btnCancelOcr').style.display = 'none';
    const fileInput = $('invoiceFile');
    if (fileInput) fileInput.value = '';                        // 已上传的文件
    const img = $('imgPreview');
    if (img) { img.removeAttribute('src'); img.style.display = 'none'; }   // 已识别的图片预览
    $('fileInfo').textContent = fileInfoInitialText;            // 上传区提示恢复初始文案
    $('ocrMeta').textContent = '';
    $('ocrPreview').innerHTML = '';
    $('ocrPanel').style.display = 'none';
    ocrPreviewShown = false;
    $('aiConsent').checked = false;
    clearInvoiceForm();                                         // 识别文本、票面字段、明细与金额校验
    if (paymentAutoFilled) { $('payment').value = paymentAutoFillBackup; paymentAutoFilled = false; }  // 还原被识别自动改写的收付方式
    // 本地 OCR 按钮回到初始可用状态（识别被中断时按钮可能仍停留在「识别中…」）
    $('btnLocalOcr').disabled = !config.ocr.enabled;
    $('btnLocalOcr').textContent = config.ocr.enabled ? '本地 OCR 识别' : '本地 OCR 识别（需在设置中启用）';
  }
  function clearInvoiceForm() {
    INV_FIELDS.forEach(k => { $(k).value = ''; });
    $('itemsBody').innerHTML = ''; $('itemsWrap').style.display = 'none';
    $('rawInvoiceText').value = ''; updateAmountCheck();
  }
  function updateAmountCheck() {
    const el = $('amountCheck');
    const raw = { ex: clean($('amountExTax').value), tx: clean($('tax').value), tot: clean($('total').value) };
    if (!raw.ex && !raw.tx && !raw.tot) { el.className = 'amount-check'; el.textContent = '填入金额后自动校验「不含税金额 + 税额 = 价税合计」'; return; }
    const ex = raw.ex ? E.parseAmount(raw.ex) : null;
    const tx = raw.tx ? E.parseAmount(raw.tx) : null;
    const tot = raw.tot ? E.parseAmount(raw.tot) : null;
    if ((raw.ex && ex === null) || (raw.tx && tx === null) || (raw.tot && tot === null)) {
      el.className = 'amount-check bad'; el.textContent = '金额格式无法识别：仅支持数字，最多两位小数'; return;
    }
    if ((ex !== null && ex < 0) || (tx !== null && tx < 0) || (tot !== null && tot < 0)) {
      el.className = 'amount-check bad'; el.textContent = '金额不得为负数，请核实业务方向'; return;
    }
    if (ex !== null && tx !== null && tot !== null) {
      if (E.amountsEqual(ex + tx, tot)) {
        el.className = 'amount-check ok'; el.textContent = `校验通过：${E.fmt(ex)} + ${E.fmt(tx)} = ${E.fmt(tot)}`;
      } else {
        el.className = 'amount-check bad'; el.textContent = `金额口径冲突：${E.fmt(ex)} + ${E.fmt(tx)} ≠ ${E.fmt(tot)}`;
      }
    } else {
      el.className = 'amount-check'; el.textContent = '尚未填齐三项金额；普通发票可只填价税合计，专用发票需按票面拆分';
    }
  }
  ['amountExTax', 'tax', 'total'].forEach(k => { $(k).addEventListener('input', updateAmountCheck); });

  function applyParsedInvoice(parsed) {
    fillInvoiceForm(parsed);
    if (parsed.items && parsed.items.length) {
      $('itemsBody').innerHTML = parsed.items.map(i =>
        `<tr><td>${esc(i.name)}</td><td>${esc(i.amount)}</td><td>${esc(i.rate)}</td><td>${esc(i.tax)}</td></tr>`).join('');
      $('itemsWrap').style.display = '';
    } else { $('itemsBody').innerHTML = ''; $('itemsWrap').style.display = 'none'; }
    const notes = [];
    const det = parsed.detected || {};
    if (parsed.invoiceNo) notes.push('发票号 ' + parsed.invoiceNo);
    if (det.amountOrder) notes.push('金额顺序 ' + det.amountOrder);
    if (det.itemsSum) notes.push('明细合计 ' + det.itemsSum);
    if (det.amountConflict) notes.push('金额行冲突：' + det.amountConflict);
    toast('识别完成，请核对购销方与金额' + (notes.length ? '（' + notes.join('；') + '）' : ''));
  }
  $('btnParseText').onclick = () => {
    const raw = clean($('rawInvoiceText').value);
    if (!raw) { toast('请先粘贴票据识别文本'); return; }
    applyParsedInvoice(E.parseInvoiceText(raw));
  };

  $('btnGenInvoice').onclick = () => generate(readInvoiceForm());
  $('btnClearInvoice').onclick = () => { clearInvoiceForm(); toast('票据表单已清空'); };
  $('btnAddQueue').onclick = () => {
    const data = readInvoiceForm();
    queue.push(data); renderQueue(); toast('已加入票据队列');
  };
  function renderQueue() {
    $('queueList').innerHTML = queue.length ? queue.map((q, i) =>
      `<div class="queue-item"><span>${i + 1}. ${esc(q.seller) || '未填销售方'} · ${esc(q.docType) || '未填票据类型'} · 价税合计 ${esc(q.total) || '待确认'} · ${esc(q.invoiceNo) || '无票号'}</span>` +
      `<button class="btn sm" data-qdel="${i}">移除</button></div>`).join('') : '<span class="hint">暂无队列票据。</span>';
    $('btnGenQueue').disabled = !queue.length; $('btnClearQueue').disabled = !queue.length;
  }
  $('queueList').addEventListener('click', e => {
    const btn = e.target.closest('[data-qdel]');
    if (!btn) return;
    queue.splice(Number(btn.dataset.qdel), 1);
    renderQueue();
  });
  $('btnGenQueue').onclick = () => {
    if (!queue.length) return;
    const results = queue.map(q => ({ input: q, res: E.generate(config, q) }));
    const okCount = results.filter(r => r.res.ok).length;
    const text = results.map(r => r.res.ok ? r.res.text : r.res.line).join('\n\n');
    lastResultText = text; lastResultOk = okCount === results.length;
    const box = $('resultBox'); fillResultBox(box, text);
    box.className = 'result-box ' + (lastResultOk ? '' : 'insufficient');
    $('btnCopy').disabled = false; $('btnExport').disabled = false; $('btnExportCsv').disabled = false; $('btnExportXlsx').disabled = false;
    $('statusLine').textContent = `状态：队列共 ${results.length} 张，通过 ${okCount} 张 · ${now()}`;
    $('resultBadge').textContent = lastResultOk ? '队列全部通过' : `部分需补充（${results.length - okCount} 张）`;
    $('resultBadge').className = 'badge ' + (lastResultOk ? 'ok' : 'warn');
    renderGates({ ok: lastResultOk, missing: results.flatMap(r => r.res.missing || []) }, 'queue');
    $('fixPanel').style.display = 'none';
    if (lastResultOk) {
      history.unshift({ time: now() + ' 队列', text, summary: `队列 ${results.length} 张票据` });
      history = history.slice(0, 20); saveHistory(); renderHistory();
    }
  };
  $('btnClearQueue').onclick = () => { queue = []; renderQueue(); };

  /* ---------- 可选外部 AI / 本地 OCR ---------- */
  $('btnAiParse').onclick = async () => {
    const seq = invoiceResetSeq;          // 记录启动时的模块版本，清空后本次结果作废
    const raw = clean($('rawInvoiceText').value);
    if (!raw) { toast('请先粘贴票据识别文本'); return; }
    if (!$('aiConsent').checked) { toast('请先勾选确认允许发送本次文本'); return; }
    try {
      $('btnAiParse').disabled = true; $('statusLine').textContent = '状态：正在调用外部 AI 提取字段…';
      const data = await E.aiParse(config, raw, true);
      if (seq !== invoiceResetSeq) return;   // 模块已清空：丢弃本次解析结果
      applyParsedInvoice(data);
      $('statusLine').textContent = '状态：外部 AI 提取完成，已填入票据字段，请核对后生成分录 · ' + now();
      toast('外部 AI 字段提取完成，请人工核对后生成分录');
    } catch (err) {
      $('statusLine').textContent = '状态：外部 AI 调用失败';
      toast('外部 AI 失败：' + err.message);
    } finally { $('btnAiParse').disabled = false; }
  };

  function setInvoiceFile(file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    $('invoiceFile').files = dt.files;
    $('invoiceFile').dispatchEvent(new Event('change'));
  }
  $('invoiceFile').onchange = e => {
    const file = e.target.files && e.target.files[0];
    const img = $('imgPreview');
    if (!file) { img.style.display = 'none'; $('fileInfo').textContent = '文件仅在本地浏览器内读取，不会自动上传。'; return; }
    $('fileInfo').textContent = `${file.name}（${(file.size / 1024).toFixed(1)} KB）· 仅本地读取`;
    if (file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file);
      img.src = url; img.onload = () => URL.revokeObjectURL(url); img.style.display = '';
    } else img.style.display = 'none';
  };
  // 上传区初始提示文案：静态文案留在 HTML，此处只读取一次用于模块复位
  fileInfoInitialText = $('fileInfo').textContent.trim();
  document.addEventListener('paste', e => {
    // 仅在票据标签页生效：在「文字业务描述」中粘贴截图不应替换票据文件
    const invTab = $('tab-invoice');
    if (!invTab || invTab.style.display === 'none') return;
    const items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (const it of items) {
      if (it.type && it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) { e.preventDefault(); setInvoiceFile(f); toast('已粘贴票据图片，点击「本地 OCR 识别」'); }
        return;
      }
    }
  });
  async function ensureOcrWorker() {
    const lang = config.ocr.lang || 'chi_sim+eng';
    if (ocrWorker && ocrWorkerLang === lang) return ocrWorker;
    if (ocrWorker) { try { await ocrWorker.terminate(); } catch (e) { /* 忽略终止异常 */ } ocrWorker = null; ocrWorkerLang = ''; }
    if (!window.Tesseract) {
      const src = new URL('vendor/tesseract.min.js', location.href).href;
      const ok = await new Promise(resolve => {
        const s = document.createElement('script');
        s.src = src; s.async = true;
        s.onload = () => resolve(!!window.Tesseract);
        s.onerror = () => { s.remove(); resolve(false); };
        document.head.appendChild(s);
      });
      if (!ok) throw new Error('OCR 脚本加载失败：请确认 vendor/ 目录完整并通过本地服务打开');
    }
    const base = new URL('./vendor/', location.href).href;
    ocrWorker = await window.Tesseract.createWorker(lang, 1, {
      logger: m => { if (m.status === 'recognizing text') $('statusLine').textContent = '状态：本地 OCR 识别中 ' + Math.round(m.progress * 100) + '%'; },
      workerPath: base + 'worker.min.js',
      corePath: base + 'core',
      langPath: base + 'tessdata/',
      gzip: false
    });
    ocrWorkerLang = lang;
    return ocrWorker;
  }
  async function resetOcrWorker() {
    if (ocrWorker) { try { await ocrWorker.terminate(); } catch (e) { /* 忽略终止异常 */ } }
    ocrWorker = null; ocrWorkerLang = '';
  }
  window.addEventListener('beforeunload', () => { if (ocrWorker) { try { ocrWorker.terminate(); } catch (e) { /* 忽略 */ } } });

  $('btnCancelOcr').onclick = async () => {
    if (!ocrBusy) return;
    ocrCancelPending = true;
    $('statusLine').textContent = '状态：正在取消本地 OCR 识别…';
    if (ocrCancelFn) ocrCancelFn();
    await resetOcrWorker();
  };

  // OCR 增强开关：立即保存到本机配置（下次打开仍生效）
  $('ocrEnhance').onchange = () => {
    config.ocr.enhance = !!$('ocrEnhance').checked;
    saveConfig();
    toast(config.ocr.enhance ? '已开启 OCR 增强（纠偏 / 去噪 / 去红章 / 排版重建）' : '已关闭 OCR 增强：将直接识别原图');
  };
  // 人工编辑识别文本后，旧排版预览不再对应当前内容，先收起避免误读
  $('rawInvoiceText').addEventListener('input', () => {
    if (ocrPreviewShown) { $('ocrPanel').style.display = 'none'; ocrPreviewShown = false; }
  });
  function ocrMetaText(info) {
    if (!info) return '';
    const st = info.stats || {};
    const bits = [];
    if (info.mode === 'plain') {
      bits.push('直接识别原图（未启用增强）');
    } else {
      bits.push('本地增强');
      if (info.scale && Math.abs(info.scale - 1) > 0.02) bits.push('缩放 ' + info.scale.toFixed(2) + '×');
      if (info.angle) bits.push('纠偏 ' + (info.angle > 0 ? '+' : '') + info.angle + '°');
      bits.push('去红章 / 光照归一 / 锐化');
      if (info.chosen && info.chosen.indexOf('二值') >= 0) bits.push('自适应二值化');
      if (info.columns === 2) bits.push('双栏（左栏 → 右栏）');
      if (info.layout && info.layout.hasTable) bits.push('检测到表格线');
    }
    bits.push('平均置信度 ' + (st.conf != null ? st.conf : 0) + '%');
    bits.push('行 ' + (st.lines || 0) + ' · 字 ' + (st.chars || 0));
    if (st.headings) bits.push('标题 ' + st.headings);
    if (st.lists) bits.push('列表 ' + st.lists);
    if (st.tables) bits.push('表格 ' + st.tables);
    return bits.join(' · ');
  }
  $('btnLocalOcr').onclick = async () => {
    if (ocrBusy) return;
    const seq = invoiceResetSeq;          // 记录启动时的模块版本，清空后本次结果作废
    const file = $('invoiceFile').files && $('invoiceFile').files[0];
    if (!file) { toast('请先选择本地图片或 PDF'); return; }
    if (!config.ocr.enabled) { toast('请先在设置中启用本地 OCR'); return; }
    if (!file.type.startsWith('image/')) { toast('本地 OCR 仅支持图片，PDF 请先复制票面文字粘贴'); return; }
    if (!OcrUI) { toast('OCR 增强脚本 ocr.js 未加载，请确认程序目录完整'); return; }
    ocrBusy = true;
    $('btnLocalOcr').disabled = true; $('btnLocalOcr').textContent = '本地 OCR 识别中…';
    $('btnCancelOcr').style.display = '';
    $('ocrPanel').style.display = 'none'; ocrPreviewShown = false;
    try {
      $('statusLine').textContent = '状态：正在加载本地离线 OCR 引擎（脚本与字库均在 vendor/，图片不上传）…';
      const worker = await ensureOcrWorker();
      if (!ocrBusy) { await resetOcrWorker(); return; } // 加载引擎期间已被取消：释放刚创建的 worker
      // 识别任务与「取消」竞速：取消时立即结束等待，不等 worker 自行抛错
      const job = OcrUI.run(worker, file, {
        enhance: config.ocr.enhance !== false,
        onStage: text => { if (ocrBusy && seq === invoiceResetSeq) $('statusLine').textContent = '状态：' + text; },
        isCancelled: () => !ocrBusy || !!ocrCancelPending
      });
      job.catch(() => { /* 取消后 worker 终止引发的拒绝在此吞掉，避免未处理拒绝 */ });
      const cancelled = new Promise((_, reject) => { ocrCancelFn = () => reject(new Error('OCR_CANCELLED')); });
      const res = await Promise.race([job, cancelled]);
      if (seq !== invoiceResetSeq) { await resetOcrWorker(); return; }   // 模块已清空：丢弃本次识别结果
      $('rawInvoiceText').value = res.text || '';
      $('ocrMeta').textContent = ocrMetaText(res.info) + (res.info && res.info.candidates && res.info.candidates.length > 1
        ? ' · 候选：' + res.info.candidates.map(c => c.name + ' ' + c.conf + '%').join(' / ') : '');
      $('ocrPreview').innerHTML = res.html || '';
      $('ocrPanel').style.display = ''; ocrPreviewShown = true;
      applyParsedInvoice(E.parseInvoiceText(res.text || ''));
      $('statusLine').textContent = '状态：本地 OCR 完成，已填入票据字段，请核对排版预览与字段后生成分录 · ' + now();
    } catch (err) {
      await resetOcrWorker();
      if (seq !== invoiceResetSeq) return;               // 模块已清空：不再提示，保持空白状态
      if (err && err.message === 'OCR_CANCELLED') {
        $('statusLine').textContent = '状态：已取消本地 OCR 识别 · ' + now();
        toast('已取消本地 OCR 识别');
      } else {
        const msg = (err && err.message) || (typeof err === 'string' ? err : JSON.stringify(err)) || '未知错误';
        const hint = window.location.protocol === 'file:' ? '（双击打开时浏览器可能拦截本地 WASM/字库，请通过 http://127.0.0.1 本地服务打开）' : '';
        $('statusLine').textContent = '状态：OCR 失败 · ' + msg + hint;
        toast('OCR 失败：' + msg);
      }
    }
    finally {
      ocrBusy = false; ocrCancelFn = null; ocrCancelPending = false;
      $('btnCancelOcr').style.display = 'none';
      reflectExternalOptions();
    }
  };

  /* ---------- 复制 / 导出 / 历史 / 清空 ---------- */
  $('btnCopy').onclick = async () => {
    if (!lastResultText) return;
    try { await navigator.clipboard.writeText(lastResultText); toast('已复制到剪贴板'); }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = lastResultText; document.body.appendChild(ta);
      ta.select(); document.execCommand('copy'); ta.remove(); toast('已复制到剪贴板');
    }
  };
  $('btnExport').onclick = () => {
    if (!lastResultText) return;
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const name = `会计分录-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.txt`;
    const blob = new Blob([lastResultText], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); toast('已导出 ' + name);
  };
  // 导出 CSV 凭证明细：每行一个借贷方向，列为 凭证序号 / 摘要 / 会计科目 / 借方金额 / 贷方金额
  $('btnExportCsv').onclick = () => {
    if (!lastResultText) return;
    const csv = E.vouchersToCsv(lastResultText);
    if (!csv) { toast('当前结果没有可导出的分录行'); return; }
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const name = `会计分录明细-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.csv`;
    // 加 UTF-8 BOM，Excel 直接打开中文不乱码
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('已导出 ' + name + '（' + (E.parseVoucherText(lastResultText).length) + ' 张凭证）');
  };
  // 导出原生 XLSX 凭证明细：单工作表「凭证明细」，首行冻结，序号与金额为数值型（金额两位小数）
  $('btnExportXlsx').onclick = () => {
    if (!lastResultText) return;
    const bytes = E.vouchersToXlsx(lastResultText);
    if (!bytes) { toast('当前结果没有可导出的分录行'); return; }
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const name = `会计分录明细-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.xlsx`;
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('已导出 ' + name + '（' + (E.parseVoucherText(lastResultText).length) + ' 张凭证）');
  };
  function renderHistory() {
    $('historyList').innerHTML = history.length ? history.map((h, i) =>
      `<div class="history-item" data-h="${i}"><span>${esc(h.time)} · ${esc(h.summary || '分录')}</span><span class="sum">${esc((String(h.text || '').split('\n')[0] || '').slice(0, 22))}</span></div>`).join('')
      : '<span class="hint">暂无历史记录。</span>';
  }
  $('historyList').addEventListener('click', e => {
    const el = e.target.closest('[data-h]');
    if (!el) return;
    const h = history[Number(el.dataset.h)];
    if (!h) return;
    const box = $('resultBox'); fillResultBox(box, h.text); box.className = 'result-box';
    lastResultText = h.text; lastResultOk = true;
    $('btnCopy').disabled = false; $('btnExport').disabled = false; $('btnExportCsv').disabled = false; $('btnExportXlsx').disabled = false;
    $('statusLine').textContent = '状态：已载入历史记录 · ' + h.time;
    $('resultBadge').textContent = '历史记录'; $('resultBadge').className = 'badge';
  });
  $('btnClearHistory').onclick = () => { history = []; saveHistory(); renderHistory(); toast('历史已清空'); };
  $('btnClearAll').onclick = () => {
    $('bizText').value = ''; resetInvoiceModule(); queue = []; renderQueue();
    lastInput = null; lastResultText = ''; lastResultOk = false;
    const box = $('resultBox');
    box.textContent = '点击「生成分录」后，此处仅输出符合输出契约的分录文本或一行「需补充：…」。';
    box.className = 'result-box empty';
    $('btnCopy').disabled = true; $('btnExport').disabled = true; $('btnExportCsv').disabled = true; $('btnExportXlsx').disabled = true;
    $('statusLine').textContent = '状态：等待输入'; $('resultBadge').textContent = '待生成'; $('resultBadge').className = 'badge';
    $('fixPanel').style.display = 'none';
    document.querySelectorAll('#gates .gate').forEach(g => { g.className = 'gate pending'; g.querySelectorAll('span')[0].textContent = '待处理'; });
    toast('输入与结果已清空');
  };

  fillSettings(); renderSubjectOptions(); reflectExternalOptions(); renderQueue(); renderHistory();
})();
