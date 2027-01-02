/* 生成会计分录-Rjxerp · Web 版核心引擎
 * 纯本地运行，无外部依赖；外部 AI / OCR 仅在用户显式启用并确认后调用。
 * 四道闸门：主体闸门 → 输入与金额校验 → 科目与政策闸门 → 输出契约自检
 */
(function (global) {
  'use strict';

  /* ---------- 科目表（内置参考口径，可在「设置」中按账套调整） ---------- */
  const DEFAULT_CODE_RULE = { ledgerLength: 4, detailLength: 2, separator: '.' };
  const DEFAULT_CHART = {
    standard: '企业会计准则口径（内置参考科目表，请与本单位账套核对后使用）',
    codeRule: { ledgerLength: 4, detailLength: 2, separator: '.' },
    accounts: [
      { code: '1001', name: '库存现金', category: '资产', leaf: true, note: '一级科目核算，账套不设明细' },
      { code: '1002', name: '银行存款', category: '资产', dynamic: 'bank', dynamicLabel: '开户行及账号', note: '按开户行及账号设明细，明细取票据/业务描述原文或设置中的默认银行明细' },
      { code: '1122', name: '应收账款', category: '资产', dynamic: 'party', dynamicLabel: '租户/客户名称' },
      { code: '1123', name: '预付账款', category: '资产', dynamic: 'party', dynamicLabel: '供应商名称' },
      { code: '1221', name: '其他应收款', category: '资产', details: [
        { code: '1221.01', name: '备用金', keywords: ['备用金', '预借', '借支'] },
        { code: '1221.02', name: '代垫水电费', keywords: ['代垫', '代付水电', '代垫水电'] }
      ] },
      { code: '1403', name: '原材料', category: '资产', dynamic: 'item', dynamicLabel: '材料名称/类别' },
      { code: '1405', name: '库存商品', category: '资产', dynamic: 'item', dynamicLabel: '商品名称/类别' },
      { code: '1601', name: '固定资产', category: '资产', details: [
        { code: '1601.01', name: '房屋建筑物', keywords: ['房屋', '门面', '商铺', '房产', '建筑物', '办公楼'] },
        { code: '1601.02', name: '办公设备', keywords: ['办公设备', '电脑', '打印机', '复印机', '空调', '办公家具', '家具', '电子设备'] },
        { code: '1601.03', name: '运输设备', keywords: ['车辆', '汽车', '运输设备', '货车'] },
        { code: '1601.04', name: '机器设备', keywords: ['机器设备', '机器', '生产设备', '器具'] }
      ] },
      { code: '1602', name: '累计折旧', category: '资产', details: [
        { code: '1602.01', name: '房屋建筑物', keywords: ['房屋', '门面', '商铺', '房产', '建筑物', '办公楼'] },
        { code: '1602.02', name: '办公设备', keywords: ['办公设备', '电脑', '打印机', '复印机', '空调', '办公家具', '家具', '电子设备'] },
        { code: '1602.03', name: '运输设备', keywords: ['车辆', '汽车', '运输设备', '货车'] },
        { code: '1602.04', name: '机器设备', keywords: ['机器设备', '机器', '生产设备', '器具'] }
      ] },
      { code: '2001', name: '短期借款', category: '负债', leaf: true, note: '一级科目核算；如账套按贷款行设明细，请在科目表维护并在业务描述中写明' },
      { code: '2202', name: '应付账款', category: '负债', dynamic: 'party', dynamicLabel: '供应商名称' },
      { code: '2203', name: '预收账款', category: '负债', dynamic: 'party', dynamicLabel: '租户/客户名称' },
      { code: '2211', name: '应付职工薪酬', category: '负债', details: [
        { code: '2211.01', name: '工资', keywords: ['工资', '薪酬', '薪金', '奖金'] },
        { code: '2211.02', name: '社会保险费', keywords: ['社保', '社会保险'] },
        { code: '2211.03', name: '住房公积金', keywords: ['公积金', '住房公积金'] }
      ] },
      { code: '2221', name: '应交税费', category: '负债', details: [
        { code: '2221.01.01', name: '应交增值税-进项税额', keywords: ['进项税额'] },
        { code: '2221.01.02', name: '应交增值税-销项税额', keywords: ['销项税额'] },
        { code: '2221.02', name: '未交增值税', keywords: ['未交增值税', '缴纳增值税', '增值税'] },
        { code: '2221.03', name: '应交企业所得税', keywords: ['企业所得税', '所得税'] },
        { code: '2221.04', name: '应交个人所得税', keywords: ['个人所得税', '个税'] },
        { code: '2221.05', name: '应交城市维护建设税', keywords: ['城市维护建设税', '城建税'] },
        { code: '2221.06', name: '应交教育费附加', keywords: ['教育费附加', '附加费'] },
        { code: '2221.07', name: '应交房产税', keywords: ['房产税'] },
        { code: '2221.08', name: '应交城镇土地使用税', keywords: ['城镇土地使用税', '土地使用税'] },
        { code: '2221.09', name: '应交印花税', keywords: ['印花税'] }
      ] },
      { code: '2241', name: '其他应付款', category: '负债', details: [
        { code: '2241.01', name: '租赁押金', keywords: ['租赁押金', '押金', '保证金'] },
        { code: '2241.02', name: '往来款', keywords: ['往来款', '代收款'] }
      ] },
      { code: '4001', name: '实收资本', category: '权益', dynamic: 'party', dynamicLabel: '投资方名称' },
      { code: '4103', name: '本年利润', category: '权益', leaf: true, note: '期末结转科目，不设明细' },
      { code: '4104', name: '利润分配', category: '权益', details: [
        { code: '4104.01', name: '未分配利润', keywords: ['未分配利润'] }
      ] },
      { code: '6001', name: '主营业务收入', category: '收入', details: [
        { code: '6001.01', name: '租金收入', keywords: ['门面租金', '商铺租金', '租金收入', '租金'] },
        { code: '6001.02', name: '商品销售收入', keywords: ['销售商品', '销售货物', '商品销售', '货款', '商品', '销售'] }
      ] },
      { code: '6051', name: '其他业务收入', category: '收入', details: [
        { code: '6051.01', name: '租金收入', keywords: ['门面租金', '商铺租金', '租金收入', '租金'] },
        { code: '6051.02', name: '材料销售收入', keywords: ['材料销售', '材料'] }
      ] },
      { code: '6401', name: '主营业务成本', category: '成本', details: [
        { code: '6401.01', name: '商品销售成本', keywords: ['销售成本', '结转成本', '商品销售成本'] },
        { code: '6401.02', name: '折旧费', keywords: ['折旧'] }
      ] },
      { code: '6402', name: '其他业务成本', category: '成本', details: [
        { code: '6402.01', name: '折旧费', keywords: ['折旧'] },
        { code: '6402.02', name: '材料销售成本', keywords: ['材料销售成本', '材料成本'] }
      ] },
      { code: '6403', name: '税金及附加', category: '费用', details: [
        { code: '6403.01', name: '城市维护建设税', keywords: ['城市维护建设税', '城建税'] },
        { code: '6403.02', name: '教育费附加', keywords: ['教育费附加'] },
        { code: '6403.03', name: '房产税', keywords: ['房产税'] },
        { code: '6403.04', name: '城镇土地使用税', keywords: ['城镇土地使用税', '土地使用税'] },
        { code: '6403.05', name: '印花税', keywords: ['印花税'] }
      ] },
      { code: '6601', name: '销售费用', category: '费用', details: [
        { code: '6601.01', name: '广告宣传费', keywords: ['广告', '宣传', '推广', '物料制作', '宣传物料', '促销'] }
      ] },
      { code: '6602', name: '管理费用', category: '费用', details: [
        { code: '6602.01', name: '办公费', keywords: ['办公费', '办公用品', '办公耗材', '文具', '打印纸', '复印纸', '办公用品费'] },
        { code: '6602.02', name: '差旅费', keywords: ['差旅费', '差旅', '机票', '住宿费', '火车票', '出差'] },
        { code: '6602.03', name: '水电费', keywords: ['水电费', '水电', '水费', '电费'] },
        { code: '6602.04', name: '租赁费', keywords: ['租赁费', '房租', '办公室租金'] },
        { code: '6602.05', name: '折旧费', keywords: ['折旧费', '折旧'] },
        { code: '6602.06', name: '修理费', keywords: ['修理费', '修理', '维修', '修缮'] },
        { code: '6602.07', name: '车辆使用费', keywords: ['车辆使用费', '加油费', '加油', '油费', '停车费', '过路费'] },
        { code: '6602.08', name: '通讯费', keywords: ['通讯费', '通讯', '电信服务', '电信', '话费', '宽带', '电话费', '电信服务费'] },
        { code: '6602.09', name: '业务招待费', keywords: ['业务招待费', '招待费', '招待', '餐费', '餐饮'] },
        { code: '6602.10', name: '物业费', keywords: ['物业费', '物业管理费', '物业'] },
        { code: '6602.11', name: '职工福利费', keywords: ['职工福利费', '福利费', '福利'] }
      ] },
      { code: '6603', name: '财务费用', category: '费用', details: [
        { code: '6603.01', name: '手续费', keywords: ['手续费'] },
        { code: '6603.02', name: '利息支出', keywords: ['利息支出', '利息费用', '贷款利息', '支付利息'] },
        { code: '6603.03', name: '利息收入', keywords: ['利息收入', '存款利息', '结息', '收到利息'] }
      ] },
      { code: '6801', name: '所得税费用', category: '费用', leaf: true, note: '一级科目核算，不设明细' }
    ]
  };

  const DEFAULT_CONFIG = {
    entities: ['邵阳市综合贸易总公司'],
    cashAccount: '现金',
    bankDetail: '',
    chart: DEFAULT_CHART,
    policy: {
      rentIncome: '',
      deposit: '',
      utility: '',
      repairCapitalize: ''
    },
    ai: { enabled: true, baseUrl: '', apiKey: '', model: '' },
    ocr: { enabled: true, lang: 'chi_sim+eng' }
  };

  const POLICY_LABELS = {
    rentIncome: '门面租金收入归类',
    deposit: '租赁押金科目',
    utility: '租户水电口径',
    repairCapitalize: '大额修缮资本化标准'
  };
  const POLICY_OPTIONS = {
    rentIncome: '主营业务收入 / 其他业务收入',
    deposit: '其他应付款 / 预收账款',
    utility: '公司自用 / 代收代付',
    repairCapitalize: '费用化 / 资本化'
  };

  const EXAMPLES = [
    { name: '取备用金', text: '从工行0306账户取现金1000元作备用金' },
    { name: '现金存行', text: '将现金2000.00元存入银行工行0306账户' },
    { name: '报销差旅费', text: '报销差旅费，机票1200.00元、住宿费800.00元，以现金支付' },
    { name: '支付办公费', text: '现金支付办公用品费350.00元' },
    { name: '支付电信费', text: '本公司现金支付中国电信电信服务费131.00元，公司自用' },
    { name: '收门面租金', text: '收到租户经纬通讯交来门面租金20000.00元，存入工行0306账户' },
    { name: '预收租金', text: '预收租户经纬通讯下期门面租金12000.00元，存入工行0306账户' },
    { name: '收取押金', text: '收取租户经纬通讯租赁押金5000.00元，现金收讫' },
    { name: '退还押金', text: '退还租户经纬通讯租赁押金5000.00元，工行0306账户转账' },
    { name: '确认应收租金', text: '确认应收租户经纬通讯未收门面租金82680.00元' },
    { name: '支付修缮费', text: '支付门面修缮费3600.00元，工行0306账户转账' },
    { name: '支付水电费', text: '支付公司水电费480.00元，现金支付' },
    { name: '计提折旧', text: '计提办公设备折旧1500.00元' },
    { name: '结转销售成本', text: '结转已售库存商品-日用百货的销售成本18000.00元' },
    { name: '发放工资', text: '发放职工工资28000.00元，工行0306账户转账' },
    { name: '支付银行手续费', text: '支付银行手续费25.00元，工行0306账户扣款' },
    { name: '缴纳增值税', text: '缴纳增值税3200.00元，工行0306账户转账' },
    { name: '赊购材料', text: '赊购原材料-钢材一批，不含税金额10000.00元，税额1300.00元，价税合计11300.00元，供应商邵阳金属材料有限公司' },
    { name: '赊销商品', text: '赊销商品给客户经纬通讯，不含税金额20000.00元，税额2600.00元，价税合计22600.00元' },
    { name: '取得银行借款', text: '从工行0306取得短期借款150000.00元，存入工行0306账户' },
    { name: '车辆加油费', text: '现金支付车辆加油费300.00元' },
    { name: '宣传物料制作费', text: '工行0306账户支付宣传物料制作费1200.00元' },
    { name: '增值税专用发票采购', text: '本公司从工行0306账户支付办公设备采购款，增值税专用发票载明不含税金额5000.00元、税额650.00元、价税合计5650.00元' }
  ];

  /* ---------- 基础工具 ---------- */
  function toCents(x) {
    if (x === null || x === undefined || x === '' || typeof x === 'boolean') return NaN;
    const n = Number(x);
    if (!Number.isFinite(n)) return NaN;
    return Math.round(Number((n * 100).toPrecision(12)));
  }
  function fmt(x) {
    const c = toCents(x);
    if (!Number.isFinite(c)) return '';
    return (c / 100).toFixed(2);
  }
  function parseAmount(s) {
    if (s === null || s === undefined) return null;
    const str = String(s).trim().replace(/[¥￥,，\s]/g, '').replace(/元$/, '');
    if (!str) return null;
    const m = str.match(/^(-?)(\d+)(?:\.(\d+))?$/);
    if (!m || (m[3] && m[3].length > 2)) return null;
    const n = Number((m[1] || '') + m[2] + (m[3] ? '.' + m[3] : ''));
    return Number.isFinite(n) ? n : null;
  }
  function amountsEqual(a, b) {
    return toCents(a) === toCents(b);
  }
  function clean(text) {
    return String(text || '').replace(/\s+/g, ' ').trim();
  }
  function hasAny(text, words) {
    return words.some(w => text.includes(w));
  }
  function unique(arr) {
    return Array.from(new Set(arr.filter(Boolean)));
  }

  /* ---------- 输出契约自检 ---------- */
  function contractCheck(rows, summary) {
    if (!Array.isArray(rows) || rows.length < 2) return { ok: false, reason: '分录行数不足' };
    const sides = rows.map(r => r.side);
    const firstCredit = sides.indexOf('贷');
    const lastDebit = sides.lastIndexOf('借');
    if (firstCredit === -1 || lastDebit === -1) return { ok: false, reason: '借贷方向缺失' };
    if (lastDebit > firstCredit) return { ok: false, reason: '借方未全部排在贷方之前' };

    let debit = 0, credit = 0;
    for (const r of rows) {
      if (!['借', '贷'].includes(r.side)) return { ok: false, reason: '非法借贷标识' };
      if (!r.account || !clean(r.account)) return { ok: false, reason: '科目为空' };
      if (!r.ledger || !clean(r.ledger)) return { ok: false, reason: '缺少总账科目' };
      if ((!r.detail || !clean(r.detail)) && !r.noDetail) return { ok: false, reason: `科目「${r.account}」未匹配明细科目` };
      if (!r.basis || !clean(r.basis)) return { ok: false, reason: '缺少匹配依据' };
      if (!/^\d+\.\d{2}$/.test(String(r.amount))) return { ok: false, reason: '金额格式不是两位小数' };
      const c = toCents(r.amount);
      if (!Number.isFinite(c) || c <= 0) return { ok: false, reason: '金额非正或不可解析' };
      if (r.side === '借') debit += c; else credit += c;
    }
    if (debit !== credit) return { ok: false, reason: '借贷不相等' };
    if (!summary || !clean(summary)) return { ok: false, reason: '摘要为空' };
    if (/[¥￥]|\d+\.\d{2}|^\s*(借|贷)[:：]/.test(summary)) return { ok: false, reason: '摘要含日期、金额或科目' };
    const lines = rows.map(r => `${r.side}：${r.account}：${r.amount}`);
    lines.push(`摘要：${summary}`);
    rows.forEach(r => { lines.push(`依据：${r.side} ${r.account}｜${clean(r.basis)}`); });
    return { ok: true, text: lines.join('\n') };
  }

  function insufficient(items) {
    const list = unique(items.map(x => clean(x)).filter(Boolean));
    return { ok: false, status: 'insufficient', line: '需补充：' + list.join('、'), missing: list };
  }
  function success(rows, summary, meta) {
    const checked = contractCheck(rows, summary);
    if (!checked.ok) return insufficient(['输出契约校验未通过（' + checked.reason + '），请核对输入']);
    return { ok: true, status: 'pass', text: checked.text, rows, summary, meta: meta || {} };
  }

  /* ---------- 票据文本识别（粘贴识别，结果供人工核对） ---------- */
  function parseInvoiceText(raw) {
    const text = String(raw || '');
    const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const flat = clean(text);
    const out = {
      docType: '',
      invoiceNo: '',
      invoiceDate: '',
      seller: '',
      buyer: '',
      amountExTax: '',
      tax: '',
      total: '',
      items: [],
      remark: '',
      detected: {}
    };

    // 票种按"去掉全部空白"的紧排文本匹配，兼容 OCR 把标题逐字拉开（"增值税 电子 普通发标"）及「票/标」形近误识
    const tight = text.replace(/\s+/g, '');
    if (/电子发票[（(]普通发票[）)]/.test(tight)) out.docType = '增值税电子普通发票';
    else if (/增值税电子普通发[票标]|电子普通发[票标]/.test(tight)) out.docType = '增值税电子普通发票';
    else if (tight.includes('增值税专用发票')) out.docType = '增值税专用发票';
    else if (tight.includes('增值税普通发票')) out.docType = '增值税普通发票';
    else if (tight.includes('收据')) out.docType = '收据';
    else if (tight.includes('银行回单')) out.docType = '银行回单';
    else if (tight.includes('报销单')) out.docType = '费用报销单';

    // —— 密文区隔离 ——
    // 发票密码区是一串数字与符号混合的等密码（如 039-2+6+17<-7+/48482</3x1>x<），OCR 常把其中的 8 位片段误当票号。
    // 提取任何字段前，先把"密文词"从文本行中剔除，只保留明文字段参与识别；密文本身仍原样留在识别文本里不改写。
    const isCipherTok = t => {
      const s = String(t || '');
      if (s.length < 10) return false;
      if ((s.match(/\d/g) || []).length < 4) return false;
      const hardSym = (s.match(/[<>+*/\\=~^]/g) || []).length;
      const odd = (s.match(/[^0-9A-Za-z\u4e00-\u9fa5\s]/g) || []).length;
      return hardSym >= 2 || (hardSym >= 1 && odd >= 3) || (odd >= 4 && odd / s.length >= 0.15);
    };
    const stripCipher = line => String(line || '').split(/\s+/).filter(tok => !isCipherTok(tok)).join(' ');
    const plainLines = lines.map(stripCipher);
    const plainFlat = clean(plainLines.join('\n'));

    // 票号：优先「发票号码」标签后的 8~20 位数字；标签被 OCR 认花时，只在剔除密文后的明文行里找
    // 独立 8 位数字，并优先取"独占字段"（整行除短标签与冒号外只有这 8 位）且位于页面上半部的候选，
    // 避开 11 位手机号、12 位发票代码 / 机器编号、18 位纳税人识别号、长银行账号，更不会被密文片段带偏。
    const noLabeled = plainFlat.match(/发\s*票\s*号\s*[码玛]?\s*[:：]?\s*(\d{8,20})(?![\dA-Za-z])/);
    if (noLabeled) out.invoiceNo = noLabeled[1];
    else {
      const cands = [];
      plainLines.forEach((l, li) => {
        const compact = l.replace(/[|｜\s\u3000]+/g, '');
        const re = /(?<!\d)(\d{8})(?!\d)/g; let m;
        while ((m = re.exec(compact))) {
          const fieldLike = /^[^\d]{0,12}[:：]?\d{8}$/.test(compact.replace(m[1], m[1]));
          const isolated = compact === m[1] || fieldLike;
          cands.push({ num: m[1], li, score: (isolated ? 3 : 1) + (li < plainLines.length * 0.5 ? 1 : 0) });
        }
      });
      if (cands.length) {
        let best = cands[0];
        for (const c of cands) if (c.score > best.score || (c.score === best.score && c.li < best.li)) best = c;
        out.invoiceNo = best.num;
      }
    }
    const dateMatch = flat.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
    if (dateMatch) out.invoiceDate = `${dateMatch[1]}-${dateMatch[2].padStart(2, '0')}-${dateMatch[3].padStart(2, '0')}`;

    // 金额：从全文中按顺序提取带 ¥/￥ 的金额，寻找「某个数 = 另两个数之和」的组合
    // 不限定排列顺序，兼容「价税合计在前」「合计（金额+税额）在前、价税合计在后」等版式
    const yenNums = (flat.match(/[¥￥]\s*\d+(?:\.\d{1,2})?/g) || [])
      .map(parseAmount).filter(v => v !== null);
    let yenMatched = false;
    for (let i = 0; i < yenNums.length && !yenMatched; i++) {
      for (let j = 0; j < yenNums.length && !yenMatched; j++) {
        if (j === i) continue;
        for (let k = j + 1; k < yenNums.length; k++) {
          if (k === i) continue;
          if (amountsEqual(yenNums[j] + yenNums[k], yenNums[i])) {
            out.total = fmt(yenNums[i]);
            out.amountExTax = fmt(yenNums[j]);
            out.tax = fmt(yenNums[k]);
            out.detected.amountOrder = '价税合计 = 不含税金额 + 税额';
            yenMatched = true;
            break;
          }
        }
      }
    }
    if (!yenMatched && yenNums.length >= 3) {
      out.detected.amountConflict = yenNums.slice(0, 3).map(fmt).join(' / ');
    }
    if (!out.total) {
      const t = flat.match(/价税合计[^0-9¥￥]{0,20}[¥￥]?\s*(\d+(?:\.\d{1,2})?)/);
      if (t) out.total = fmt(t[1]);
    }
    if (!out.amountExTax) {
      const a = flat.match(/不含税(?:金额)?[^0-9]{0,10}(\d+(?:\.\d{1,2})?)/);
      if (a) out.amountExTax = fmt(a[1]);
    }
    if (!out.tax) {
      const t = flat.match(/税额[^0-9]{0,10}(\d+(?:\.\d{1,2})?)/);
      if (t) out.tax = fmt(t[1]);
    }
    // 数电票等无币符版式：从「合计」行取两个金额（金额 + 税额），且必须与价税合计相符才采用
    if ((!out.amountExTax || !out.tax) && out.total) {
      const pair = flat.match(/(?<!价税)合计[^0-9]{0,10}(\d+(?:\.\d{1,2})?)[^0-9]{0,10}(\d+(?:\.\d{1,2})?)/);
      if (pair && amountsEqual(parseAmount(pair[1]) + parseAmount(pair[2]), out.total)) {
        if (!out.amountExTax) out.amountExTax = fmt(pair[1]);
        if (!out.tax) out.tax = fmt(pair[2]);
      }
    }

    // 购销方：只在剔除密文后的明文里找公司名。OCR 常把公司名拆成"中国电信股　份有限公司"并混入列间空白、
    // 竖线噪声及右侧密文，因此先去掉所有空白与竖线，再按"连续中文 + 公司后缀"整段取词（后缀含分公司，
    // 可一次取全"中国电信股份有限公司邵阳分公司"，后缀之后的"各|，本次缴…"等噪声不会进入名称）。
    // 两行公司按票面顺序为「购买方在前、销售方在后」；仅一行公司时，若存在独立人名则判为购买方、公司为销售方。
    const stripLabels = s => String(s || '')
      .replace(/^(?:购买方|销售方|购货单位|销货单位|购方|销方)(?:名称|信息)?[:：]?\s*/, '')
      .replace(/^(?:名称|纳税人识别号|统一社会信用代码|地址电话|地址、电话|开户行及账号)[:：]?\s*/, '')
      .replace(/^(?:购买方|销售方|购货单位|销货单位|购方|销方)+/, '').trim();
    const COMPANY_RE = /[\u4e00-\u9fa5（）()·]{2,}(?:股份有限公司|有限责任公司|有限公司|分公司|总公司|集团)/g;
    const companyLines = [];
    for (const rawLine of plainLines) {
      const compact = String(rawLine || '').replace(/[|｜]/g, '').replace(/[\s\u3000]+/g, '');
      let m; COMPANY_RE.lastIndex = 0;
      while ((m = COMPANY_RE.exec(compact))) {
        let name = stripLabels(m[0]);
        if (name.length < 4) continue;
        if (/(银行|支行|信用社|开户行|账号)/.test(name)) continue;
        if (!companyLines.includes(name)) companyLines.push(name);
      }
    }
    if (companyLines.length >= 2) {
      out.buyer = companyLines[0];
      out.seller = companyLines[companyLines.length - 1];
    } else if (companyLines.length === 1) {
      out.seller = companyLines[0];
    }
    // 人名：优先取带「名称：」「购|名　称:」等标签的 2~4 字中文；否则取独占一行的 2~4 字中文
    const personExclude = ['合计', '备注', '复核', '开票', '收款', '销售', '购买', '税务', '电信', '公司', '银行', '发票', '盖章', '名称', '地址', '电话', '开户', '账号', '货物', '劳务', '服务', '网厅', '电子', '普通', '增值', '有限', '税人', '识别', '机器', '编号'];
    let personLine = '';
    for (const rawLine of plainLines) {
      const noPipe = String(rawLine || '').replace(/[|｜]/g, '');
      // 带标签的人名：在保留列间空白的原行上匹配，名字后的全角空格（右侧密文标签列）天然成为边界，不会把「密」粘进姓名
      let mm = noPipe.match(/(?:名\s*称|购\s*买?\s*方?)\s*[:：]\s*([\u4e00-\u9fa5]{2,4})(?=\s|$)/);
      let cand = mm ? mm[1] : '';
      if (!cand) {
        const compact = noPipe.replace(/[\s\u3000]+/g, '');
        if (/^[\u4e00-\u9fa5]{2,4}$/.test(compact)) cand = compact;
      }
      if (cand && !hasAny(cand, personExclude)) { personLine = cand; break; }
    }
    if (personLine && !out.buyer) out.buyer = personLine;

    // 项目明细行：如 *电信服务*增值电信服务 1 1.89 1.89 6% 0.11
    for (const l of lines) {
      const m = l.match(/^(\*[^*]+\*[^\s]+)\s+\S+\s+(\d+(?:\.\d{1,2})?)\s+(\d+(?:\.\d{1,2})?)\s+(\d+(?:\.\d{1,2})?)%\s+(\d+(?:\.\d{1,2})?)/);
      if (m) out.items.push({ name: m[1], amount: m[3], rate: m[4] + '%', tax: m[5] });
    }
    if (out.items.length) {
      const sAmt = out.items.reduce((s, i) => s + toCents(i.amount), 0) / 100;
      const sTax = out.items.reduce((s, i) => s + toCents(i.tax), 0) / 100;
      out.detected.itemsSum = `${fmt(sAmt)} + ${fmt(sTax)} = ${fmt(sAmt + sTax)}`;
    }

    // 备注：逐项按"标签 + 值"精确取值。OCR 常把相邻字段的标签粘在一起（合同号: 0112106180电话号码: 1737…），
    // 若用 \S+ 贪婪匹配会把下一个标签吞进合同号，这里只取数字/字母段并统一成「标签: 值」，多项以空格分隔。
    const remarkParts = [];
    const rm = plainFlat.match(/合同号\s*[:：;；]?\s*([A-Za-z0-9]+)/); if (rm) remarkParts.push('合同号: ' + rm[1]);
    const rp = plainFlat.match(/电话号码\s*[:：;；]?\s*(\d{7,12})/); if (rp) remarkParts.push('电话号码: ' + rp[1]);
    const rz = plainFlat.match(/(?:帐期|账期)\s*[:：;；]?\s*(\d{4,8})/); if (rz) remarkParts.push('帐期: ' + rz[1]);
    const rf = plainFlat.match(/本次缴费\s*(\d+(?:\.\d{1,2})?)/); if (rf) remarkParts.push('本次缴费 ' + rf[1]);
    out.remark = remarkParts.join(' ');
    return out;
  }

  /* ---------- 主体闸门 ---------- */
  function resolveSubject(config, input) {
    const chosen = clean(input.subjectChoice || '');
    const entities = (Array.isArray(config.entities) ? config.entities : String(config.entities || '').split(/[,，\n]/))
      .map(clean).filter(Boolean);
    const candidates = [];
    if (input.buyer) candidates.push('购买方' + clean(input.buyer));
    if (input.seller) candidates.push('销售方' + clean(input.seller));
    entities.forEach(e => { if (!candidates.includes('本公司' + e)) candidates.push('本公司' + e); });

    // isOwn 语义：true = 本企业为购买方（费用视角），false = 销售方（收入视角）
    if (chosen === 'custom') {
      const custom = clean(input.customSubject);
      if (!custom) return { ok: false, candidates, reason: '未填写自定义主体' };
      return { ok: true, subject: custom, isOwn: entities.includes(custom), candidates };
    }
    if (chosen === 'buyer') {
      const b = clean(input.buyer || '');
      if (!b) return { ok: false, candidates, reason: '未填写票据购买方' };
      return { ok: true, subject: b, isOwn: true, candidates };
    }
    if (chosen === 'seller') {
      const s = clean(input.seller || '');
      if (!s) return { ok: false, candidates, reason: '未填写票据销售方' };
      return { ok: true, subject: s, isOwn: false, candidates };
    }
    // 多主体：subjectChoice = "entity:主体全称"（下拉框按已配置主体生成，仅接受已配置的主体）
    if (chosen.startsWith('entity:')) {
      const name = clean(chosen.slice(7));
      if (!name || !entities.includes(name)) return { ok: false, candidates, reason: '所选主体不在本企业配置中' };
      const b = clean(input.buyer || '');
      const s = clean(input.seller || '');
      // 该主体在票据中是销售方且不是购买方 → 收入视角；其余按本企业购买方（费用）视角
      return { ok: true, subject: name, isOwn: !(s === name && b !== name), candidates };
    }
    if (chosen === 'own' || /本公司|本单位|公司自用/.test(input.text || '') || /本公司|本单位/.test(input.remark || '')) {
      const own = entities[0] || '';
      if (!own) return { ok: false, candidates, reason: '未配置本企业主体' };
      return { ok: true, subject: own, isOwn: true, candidates };
    }
    // 未显式指定时按票据购销方自动匹配本企业：购买方=本企业→费用入账；销售方=本企业→收入入账
    const buyer = clean(input.buyer || '');
    const seller = clean(input.seller || '');
    if (buyer && entities.includes(buyer)) return { ok: true, subject: buyer, isOwn: true, candidates };
    if (seller && entities.includes(seller)) return { ok: true, subject: seller, isOwn: false, candidates };
    if (entities.length === 1 && input.source === 'text' && !input.buyer && !input.seller) {
      // 纯文字业务描述且仅配置一个本企业主体时，按上下文唯一确定主体
      return { ok: true, subject: entities[0], isOwn: true, candidates };
    }
    return { ok: false, candidates, reason: '做账主体未定' };
  }

  /* ---------- 金额校验（闸门 2） ---------- */
  function parseBusinessAmounts(text) {
    const flat = clean(text);
    const res = { total: null, exTax: null, tax: null, rawNumbers: [], items: [], negative: false, range: false };
    // 负号仅紧贴金额时才算负数；「100-200元」这类区间不算负数，单独标记为区间
    if (/(?<![\d.])[-−]\s*[¥￥]?\s*\d+(?:\.\d{1,2})?\s*元/.test(flat) || /[¥￥]\s*[-−]\s*\d/.test(flat)) res.negative = true;
    if (/\d+(?:\.\d{1,2})?\s*[-~～至]\s*\d+(?:\.\d{1,2})?\s*元/.test(flat)) res.range = true;
    const labeled = [
      ['exTax', /(?:不含税金额|不含税|金额)\s*[:：]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)/g],
      ['tax', /税额\s*[:：]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)/g],
      ['total', /(?:价税合计|合计|共计)\s*[:：]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)/g]
    ];
    for (const [key, re] of labeled) {
      let m;
      while ((m = re.exec(flat)) !== null) {
        const v = Number(m[1]);
        if (res[key] === null) res[key] = v;
      }
    }
    // 带单位金额（¥/元）是唯一权威来源；无单位裸数字仅在没有任何带单位金额时回退使用，
    // 避免「3月」「2人」「0306账户」等非金额数字干扰
    const unitNums = [];
    const bareNums = [];
    let m;
    const reCurrency = /[¥￥]\s*(\d+(?:\.\d{1,2})?)/g;
    while ((m = reCurrency.exec(flat)) !== null) unitNums.push(Number(m[1]));
    const reYuan = /(\d+(?:\.\d{1,2})?)\s*元/g;
    while ((m = reYuan.exec(flat)) !== null) unitNums.push(Number(m[1]));
    const reBare = /(?:支付|收取|收到|报销|计提|结转|发放|缴纳|预收|确认应收|取现金|取备用金|存入)\D{0,18}?(\d+(?:\.\d{1,2})?)/g;
    while ((m = reBare.exec(flat)) !== null) bareNums.push(Number(m[1]));
    res.rawNumbers = unique((unitNums.length ? unitNums : bareNums).map(fmt)).map(Number);
    // 明确列出的分项金额，如「机票1200.00元、住宿费800.00元」「2人机票2400元」
    const reItem = /(?:^|[，,、；;：:\s]|\d+[人台个张件次])([\u4e00-\u9fa5]{2,8}费?|机票|住宿|餐费|交通费)\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元/g;
    while ((m = reItem.exec(flat)) !== null) {
      const v = Number(m[2]);
      if (v > 0 && !res.items.some(i => i.name === m[1] && amountsEqual(i.amount, v))) {
        res.items.push({ name: m[1], amount: v });
      }
    }
    if (res.exTax !== null && res.tax !== null) {
      const calc = res.exTax + res.tax;
      if (res.total !== null && !amountsEqual(calc, res.total)) res.conflict = true;
      else if (res.total === null) res.total = calc;
    }
    if (res.total === null && res.rawNumbers.length === 1) res.total = res.rawNumbers[0];
    return res;
  }

  function validateAmounts(inp) {
    const read = raw => {
      if (raw === '' || raw === null || raw === undefined || String(raw).trim() === '') return { empty: true, value: null, invalid: false };
      const v = parseAmount(raw);
      return { empty: false, value: v, invalid: v === null };
    };
    const ex = read(inp.amountExTax), tx = read(inp.tax), tot = read(inp.total);
    const miss = [];
    [['不含税金额', ex, true], ['税额', tx, false], ['价税合计', tot, true]].forEach(([label, f, mustPositive]) => {
      if (f.invalid) miss.push(`${label}格式无法识别（仅支持数字，最多两位小数）`);
      else if (!f.empty && f.value < 0) miss.push(`${label}不得为负数`);
      else if (!f.empty && mustPositive && f.value === 0) miss.push(`${label}须大于 0`);
    });
    let exTax = ex.empty || ex.invalid ? null : ex.value;
    const tax = tx.empty || tx.invalid ? null : tx.value;
    let total = tot.empty || tot.invalid ? null : tot.value;
    if (exTax !== null && tax !== null && total === null) {
      // 票面未填价税合计但已给出不含税金额与税额：按分相加得出，避免输出空金额
      total = (toCents(exTax) + toCents(tax)) / 100;
    }
    if (exTax !== null && tax !== null && total !== null && !amountsEqual(exTax + tax, total)) {
      miss.push(`金额口径冲突（不含税 ${fmt(exTax)} + 税额 ${fmt(tax)} ≠ 价税合计 ${fmt(total)}）`);
    }
    if (total === null && (exTax === null || tax === null)) {
      if (!miss.some(m => m.includes('格式无法识别'))) miss.push('金额');
    }
    return { ok: miss.length === 0, miss, exTax, tax, total };
  }

  /* ---------- 科目表校验、编码规则与明细匹配 ---------- */
  function cleanChart(raw) {
    const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const ruleSrc = src.codeRule && typeof src.codeRule === 'object' ? src.codeRule : {};
    const rule = {
      ledgerLength: DEFAULT_CODE_RULE.ledgerLength,
      detailLength: DEFAULT_CODE_RULE.detailLength,
      separator: typeof ruleSrc.separator === 'string' && ruleSrc.separator ? ruleSrc.separator : DEFAULT_CODE_RULE.separator
    };
    const accounts = [];
    (Array.isArray(src.accounts) ? src.accounts : []).forEach(a => {
      if (!a || typeof a !== 'object') return;
      const acc = {
        code: clean(a.code), name: clean(a.name), category: clean(a.category),
        leaf: !!a.leaf,
        dynamic: ['bank', 'party', 'item'].includes(a.dynamic) ? a.dynamic : '',
        dynamicLabel: clean(a.dynamicLabel), note: clean(a.note),
        details: []
      };
      (Array.isArray(a.details) ? a.details : []).forEach(d => {
        if (!d || typeof d !== 'object') return;
        acc.details.push({
          code: clean(d.code), name: clean(d.name),
          keywords: Array.isArray(d.keywords) ? d.keywords.map(clean).filter(Boolean) : [],
          aliases: Array.isArray(d.aliases) ? d.aliases.map(clean).filter(Boolean) : []
        });
      });
      accounts.push(acc);
    });
    return { standard: clean(src.standard) || DEFAULT_CHART.standard, codeRule: rule, accounts };
  }

  function chartErrors(raw) {
    const chart = cleanChart(raw);
    const errs = [];
    if (!chart.accounts.length) return ['科目表为空'];
    const rule = chart.codeRule;
    const ledgerNames = new Set(), detailNames = new Set(), codes = new Set();
    const ledgerRe = new RegExp('^\\d{' + rule.ledgerLength + '}$');
    const detailRe = new RegExp('^\\d{' + rule.detailLength + '}$');
    chart.accounts.forEach(a => {
      const tag = a.name || a.code || '未命名总账';
      if (!a.name) errs.push('存在未命名的总账科目');
      if (!ledgerRe.test(a.code)) errs.push(`总账「${tag}」编码「${a.code}」须为 ${rule.ledgerLength} 位数字`);
      if (a.code && codes.has(a.code)) errs.push(`科目编码重复：${a.code}`);
      codes.add(a.code);
      if (a.name && ledgerNames.has(a.name)) errs.push(`总账科目名称重复：${a.name}`);
      ledgerNames.add(a.name);
      if (a.leaf && a.details.length) errs.push(`总账「${tag}」已标记不设明细，但配置了明细科目`);
      if (!a.leaf && !a.dynamic && !a.details.length) errs.push(`总账「${tag}」未配置明细科目，也未标记不设明细（leaf）或往来/银行动态明细`);
      a.details.forEach(d => {
        const dt = `${tag}-${d.name || '未命名明细'}`;
        if (!d.name) errs.push(`总账「${tag}」存在未命名的明细科目`);
        const parts = String(d.code || '').split(rule.separator);
        const okCode = parts.length >= 2 && parts[0] === a.code && parts.slice(1).every(p => detailRe.test(p));
        if (!okCode) errs.push(`明细「${dt}」编码「${d.code}」不符合编码规则：总账编码 + ${rule.separator} + 每级 ${rule.detailLength} 位数字`);
        if (d.code && codes.has(d.code)) errs.push(`科目编码重复：${d.code}`);
        codes.add(d.code);
        const fn = `${a.name}-${d.name}`;
        if (detailNames.has(fn)) errs.push(`明细科目重复：${fn}`);
        detailNames.add(fn);
      });
    });
    return unique(errs);
  }

  function getChart(config) {
    const raw = config && config.chart ? config.chart : DEFAULT_CHART;
    const errs = chartErrors(raw);
    if (errs.length) return { ok: false, errors: errs };
    return { ok: true, chart: cleanChart(raw) };
  }

  function findLedger(chart, nameOrCode) {
    const q = clean(nameOrCode);
    if (!q) return null;
    if (q === '现金') return chart.accounts.find(a => a.name === '库存现金') || null;
    return chart.accounts.find(a => a.name === q || a.code === q) || null;
  }
  function findDetail(ledger, spec) {
    const q = clean(spec);
    if (!q) return null;
    return ledger.details.find(d => d.code === q || d.name === q || (ledger.name + '-' + d.name) === q || (d.aliases || []).includes(q)) || null;
  }
  function accountText(ledgerName, detailName, code) {
    return ledgerName + (detailName ? '-' + detailName : '') + (code ? '（' + code + '）' : '');
  }
  // 解析用户填写的科目（支持：总账名称 / 总账-明细 / 明细名称 / 科目编码 / 现金别名）
  function parseAccountSpec(chart, raw) {
    const q = clean(raw);
    if (!q) return { ok: true, ledger: null, detail: null };
    // 1 按编码查
    for (const a of chart.accounts) {
      if (a.code === q) return { ok: true, ledger: a, detail: null };
      for (const d of a.details) if (d.code === q) return { ok: true, ledger: a, detail: d };
    }
    // 2 按「总账-明细」拆分
    const m = q.match(/^([^\-—－]+)[\-—－](.+)$/);
    if (m) {
      const ledger = findLedger(chart, m[1]);
      if (!ledger) return { ok: false, miss: `科目表（无总账科目「${clean(m[1])}」）` };
      const detail = findDetail(ledger, clean(m[2]));
      if (detail) return { ok: true, ledger, detail };
      if (ledger.dynamic) return { ok: true, ledger, detail: { name: clean(m[2]), code: '' } };
      return { ok: false, miss: `明细科目（科目表「${ledger.name}」下不存在「${clean(m[2])}」）` };
    }
    // 3 总账名称 / 现金别名
    const ledger = findLedger(chart, q);
    if (ledger) return { ok: true, ledger, detail: null };
    // 4 明细名称全局唯一匹配
    const hits = [];
    chart.accounts.forEach(a => a.details.forEach(d => { if (d.name === q || (a.name + '-' + d.name) === q) hits.push({ ledger: a, detail: d }); }));
    if (hits.length === 1) return { ok: true, ledger: hits[0].ledger, detail: hits[0].detail };
    if (hits.length > 1) return { ok: false, miss: `明细科目（「${q}」在多个总账下存在，请写明「总账-明细」）` };
    return { ok: false, miss: `科目表（不存在科目「${q}」，请在设置中核对后重新填写）` };
  }

  // 在业务原文中查找显式写出的「总账-明细」或明细编码
  function findExplicitDetail(ledger, text) {
    let best = null;
    ledger.details.forEach(d => {
      const full = ledger.name + '-' + d.name;
      if (text.includes(full) && (!best || full.length > best.len)) best = { spec: d.name, len: full.length };
      if (d.code && new RegExp('(^|[^\\d.])' + d.code.replace(/\./g, '\\.') + '(?![\\d.])').test(text) && (!best || 100 > best.len)) best = { spec: d.name, len: 100 };
    });
    return best ? best.spec : '';
  }

  function resolveAccount(chart, ledgerRef, ctx) {
    ctx = ctx || {};
    const ledger = typeof ledgerRef === 'string' ? findLedger(chart, ledgerRef) : ledgerRef;
    if (!ledger) return { ok: false, miss: [`科目表（无总账科目「${ledgerRef}」）`] };
    const text = clean(ctx.text || '');
    const mk = (detailName, code, basis, opts) => ({
      ok: true,
      row: {
        ledger: ledger.name,
        detail: detailName || '',
        code: code || '',
        account: accountText(ledger.name, detailName, code),
        basis,
        noDetail: !!(opts && opts.noDetail)
      }
    });
    // 1) 用户/原文显式指定明细（含编码）——必须真实存在于科目表
    let explicit = clean(ctx.explicit || '');
    if (!explicit && text) {
      explicit = findExplicitDetail(ledger, text);
      if (!explicit) {
        const mm = text.match(new RegExp(ledger.name + '\\s*[-—－]\\s*([\\u4e00-\\u9fa5](?:[\\u4e00-\\u9fa5]|-(?=[\\u4e00-\\u9fa5])){1,20})'));
        if (mm) {
          const spec = mm[1];
          const d = findDetail(ledger, spec);
          if (d) explicit = d.name;
          else if (ledger.dynamic) explicit = spec;
          else return { ok: false, miss: [`明细科目（科目表「${ledger.name}」下不存在「${spec}」，不输出科目表外科目）`] };
        }
      }
    }
    if (explicit) {
      const d = findDetail(ledger, explicit);
      if (d) {
        return mk(d.name, d.code, `业务原文明确指定明细「${d.name}」，与科目表「${ledger.name}」(${ledger.code}) 下明细「${d.name}」(${d.code}) 一致`);
      }
      if (ledger.dynamic) {
        return mk(explicit, '', `明细「${explicit}」取自业务描述/票据原文；总账「${ledger.name}」(${ledger.code}) 按${ledger.dynamicLabel || '往来单位'}设明细（编码按账套实际明细维护）`);
      }
      return { ok: false, miss: [`明细科目（科目表「${ledger.name}」下不存在「${explicit}」，不输出科目表外科目）`] };
    }
    // 2) 业务规则指定的明细（政策/业务口径明确时优先）
    const pref = clean(ctx.preferDetail || '');
    if (pref) {
      const d = findDetail(ledger, pref);
      if (d) return mk(d.name, d.code, `${ctx.preferReason || '业务实质判定'} → 科目表「${ledger.name}」(${ledger.code}) 下明细「${d.name}」(${d.code})`);
      return { ok: false, miss: [`明细科目（科目表「${ledger.name}」下未配置「${pref}」，请在设置中维护科目表）`] };
    }
    // 3) 动态明细：银行账户 / 往来单位 / 商品材料
    if (ledger.dynamic === 'bank') {
      const b = clean(ctx.bankDetail || '').replace(/^银行存款[-—－]?/, '');
      if (!b) return { ok: false, miss: ['银行明细（开户行及账号，如 工行0306；可在业务描述中写明，或在设置中填默认银行明细）'] };
      return mk(b, '', `款项以银行收付 → 总账「银行存款」(${ledger.code})；明细「${b}」取${ctx.bankSource || '业务描述/票据原文'}，按开户行及账号设明细（账套明细编码按实际账户维护）`);
    }
    if (ledger.dynamic === 'party' || ledger.dynamic === 'item') {
      const val = clean(ledger.dynamic === 'party' ? ctx.partyName : ctx.itemName);
      const label = ledger.dynamicLabel || (ledger.dynamic === 'party' ? '往来单位名称' : '名称/类别');
      if (!val) return { ok: false, miss: [`${ledger.name}明细（${label}）`] };
      return mk(val, '', `总账「${ledger.name}」(${ledger.code}) 按${label}设明细；明细「${val}」取自业务描述/票据原文`);
    }
    // 4) 一级科目（账套不设明细）
    if (ledger.leaf || !ledger.details.length) {
      return mk('', ledger.code, `总账「${ledger.name}」(${ledger.code})：${ledger.note || '一级科目核算，账套不设明细'}（该总账本身不设明细，非遗漏匹配）`, { noDetail: true });
    }
    // 5) 按业务文本关键词对明细打分，取最贴合业务实质者
    const scored = [];
    ledger.details.forEach(d => {
      let score = 0; const hits = [];
      (d.keywords || []).forEach(k => { if (k && text.includes(k)) { score += 10 + k.length; hits.push(k); } });
      const leaf = d.name.split('-').pop();
      if (leaf.length >= 2 && text.includes(leaf) && !hits.includes(leaf)) { score += 12 + leaf.length; hits.push(leaf); }
      if (score > 0) scored.push({ d, score, hits });
    });
    if (!scored.length) {
      const names = ledger.details.map(d => d.name).join('、');
      return { ok: false, miss: [`明细科目（总账「${ledger.name}」下无可匹配明细；候选：${names}）`] };
    }
    scored.sort((a, b) => b.score - a.score);
    if (scored.length > 1) {
      const hits = scored.sort((a, b) => b.score - a.score).map(s => `${s.d.name}（命中「${unique(s.hits).slice(0, 2).join('」「')}」）`);
      return { ok: false, miss: [`明细科目（总账「${ledger.name}」同时匹配多个明细：${hits.join('、')}，请拆分金额或明确指定明细）`] };
    }
    const best = scored[0];
    const hitText = unique(best.hits).slice(0, 3).join('」「');
    const others = scored.slice(1).map(s => s.d.name).filter((v, i, arr) => arr.indexOf(v) === i);
    const basis = `业务描述命中明细关键词「${hitText}」→ 科目表「${ledger.name}」(${ledger.code}) 下明细「${best.d.name}」(${best.d.code})` + (others.length ? `；其余候选（${others.join('、')}）匹配度较低未采用` : '');
    return mk(best.d.name, best.d.code, basis);
  }

  /* ---------- 往来单位/商品名称提取（明细来源：原文） ---------- */
  const PARTY_COMPANY_RE = /[\u4e00-\u9fa5（）()]{2,16}(?:股份有限公司|有限责任公司|有限公司|分公司|总公司|公司|经营部|商行|商店|门市部|中心|厂|店)/g;
  function extractParty(text, role, config) {
    const flat = clean(text);
    if (!flat) return '';
    const own = (Array.isArray(config && config.entities) ? config.entities : []).map(clean).filter(Boolean);
    const isOwn = n => own.some(o => n === o || n.includes(o) || o.includes(n));
    const labels = role === 'customer'
      ? '(?:租户|承租户|承租方|承租单位|客户|购货单位|买方|购方)'
      : '(?:供应商|供货商|供货单位|销货单位|卖方|销方|出租方)';
    const re = new RegExp(labels + '\\s*[:：]?\\s*(?:为|是)?\\s*([\\u4e00-\\u9fa5A-Za-z0-9]{2,18}?)(?=交来|交付|支付|转账|承租|租用|采购|供应|供货|购买|销售|向|的|下期|当期|本期|未收|欠|租赁|押金|保证金|押金|$|[，,。；;、\\s（(])');
    const m = flat.match(re);
    if (m && m[1] && !isOwn(m[1])) return m[1];
    PARTY_COMPANY_RE.lastIndex = 0;
    let mm, found = '';
    while ((mm = PARTY_COMPANY_RE.exec(flat))) {
      const name = mm[0].replace(/^(?:支付给|支付|收到|收取|向|从|给|付给|由|付)/, '');
      if (name.length >= 4 && !isOwn(name)) { found = name; break; }
    }
    return found;
  }
  function extractItemName(text, ledgerName) {
    const flat = clean(text);
    if (!flat) return '';
    const esc = String(ledgerName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const m = flat.match(new RegExp(esc + '\\s*[-—－:：]\\s*([\\u4e00-\\u9fa5A-Za-z0-9]{1,16}?)(?=的|一批|等|，|,|。|；|;|\\s|$|（|\\()'));
    return m ? m[1] : '';
  }
  function findBankDetail(text) {
    const m = clean(text).match(/(工行|农行|建行|中行|招行|农商行|信用社|工商银行|农业银行|建设银行|中国银行|交通银行|邮政储蓄银行)\s*([0-9A-Za-z]{2,12})?/);
    if (!m) return '';
    return (m[1] + (m[2] || '')).trim();
  }
  function bankDetailFromInput(config, inp, text) {
    const explicit = clean(inp.bankDetail || '');
    if (explicit) return { value: explicit, source: '本次填写的银行明细' };
    const fromText = findBankDetail(text);
    if (fromText) return { value: fromText, source: '业务描述/票据原文' };
    const cfg = clean(config.bankDetail || '');
    if (cfg) return { value: cfg, source: '设置中的默认银行明细' };
    return { value: '', source: '' };
  }

  // 结算方式 → 结算科目（现金/银行/挂账），返回带明细的已解析科目或缺失项
  function resolveSettlement(chart, config, inp, direction, roleCtx) {
    const cashName = clean(config.cashAccount) || '现金';
    const text = clean(inp.text || '');
    const remark = clean(inp.remark || '');
    const pay = clean(inp.payment || '');
    let method = pay;
    if (!method) {
      if (hasAny(text + remark, ['现金支付', '现金收讫', '以现金', '付现金', '现金缴纳', '现金收取'])) method = '现金';
      else if (hasAny(text + remark, ['银行', '转账', '存入', '转帐', '存行', '汇款', '电汇', '账户支付', '账户扣款', '账户'])) method = '银行';
      else if (hasAny(text + remark, ['挂账', '未付', '欠款', '应付', '赊'])) method = '挂账';
      else if (hasAny(text + remark, ['预借', '备用金'])) method = '其他应收款';
    }
    if (pay === '现金' || method === '现金') {
      const r = resolveAccount(chart, cashName, { text });
      if (!r.ok) return { ok: false, miss: r.miss };
      return { ok: true, method: '现金', resolved: r };
    }
    if (pay === '银行' || method === '银行') {
      const b = bankDetailFromInput(config, inp, text + (remark ? ' ' + remark : ''));
      if (!b.value) return { ok: false, miss: ['银行明细（开户行及账号，如 工行0306；可在业务描述中写明，或在设置中填默认银行明细）'] };
      const r = resolveAccount(chart, '银行存款', { bankDetail: b.value, bankSource: b.source });
      return r.ok ? { ok: true, method: '银行', resolved: r } : { ok: false, miss: r.miss };
    }
    if (pay === '挂账' || method === '挂账') {
      const ledgerName = direction === '收' ? '应收账款' : '应付账款';
      const party = roleCtx ? (direction === '收' ? roleCtx.customer : roleCtx.supplier) : '';
      const r = resolveAccount(chart, ledgerName, { partyName: party });
      return r.ok ? { ok: true, method: '挂账', resolved: r } : { ok: false, miss: r.miss };
    }
    if (method === '其他应收款') {
      const r = resolveAccount(chart, '其他应收款', { text: text + ' ' + ((roleCtx && roleCtx.text) || ''), preferDetail: (roleCtx && roleCtx.preferDetail) || '备用金', preferReason: '业务描述为预借/备用金' });
      return r.ok ? { ok: true, method: '其他应收款', resolved: r } : { ok: false, miss: r.miss };
    }
    return { ok: false, miss: ['款项收付方式（现金 / 银行 / 挂账）'] };
  }

  function policyValue(config, key) {
    return clean((config.policy || {})[key] || '');
  }
  function policyMissing(config, key, label) {
    const v = policyValue(config, key);
    return v ? null : `${label}（${POLICY_LABELS[key]}：${POLICY_OPTIONS[key]}）`;
  }

  // 按用途推断票据（购买方视角）对应的总账科目：先采购类资产，再费用类
  function inferInvoiceLedger(text) {
    const flat = clean(text);
    const buy = hasAny(flat, ['采购', '购买', '购入', '购置', '添置', '买入']);
    if (buy) {
      if (hasAny(flat, ['固定资产', '办公设备', '电脑', '打印机', '复印机', '车辆', '汽车', '家具', '空调', '机器', '器具', '房屋', '建筑物', '设备'])) return { ledger: '固定资产', reason: '采购内容为设备/固定资产' };
      if (hasAny(flat, ['原材料', '材料'])) return { ledger: '原材料', reason: '采购内容为原材料' };
      if (hasAny(flat, ['库存商品', '商品', '货物'])) return { ledger: '库存商品', reason: '采购内容为库存商品' };
    }
    if (hasAny(flat, ['销售成本', '结转成本'])) return { ledger: '主营业务成本', reason: '用途为结转销售成本' };
    if (hasAny(flat, ['广告', '宣传', '推广', '物料制作', '促销'])) return { ledger: '销售费用', reason: '用途为广告宣传/推广' };
    if (hasAny(flat, ['手续费', '利息'])) return { ledger: '财务费用', reason: '用途为金融机构手续费/利息' };
    if (hasAny(flat, ['电信', '通讯', '话费', '宽带', '电话费', '办公', '水电', '水费', '电费', '差旅', '机票', '住宿', '房租', '租赁', '修理', '维修', '修缮', '加油', '油费', '停车', '过路', '招待', '餐费', '物业', '福利', '保险', '订票'])) return { ledger: '管理费用', reason: '用途为日常经营管理支出' };
    if (hasAny(flat, ['固定资产', '设备', '电脑', '车辆', '家具', '空调', '机器'])) return { ledger: '固定资产', reason: '用途指向固定资产' };
    if (hasAny(flat, ['原材料', '材料'])) return { ledger: '原材料', reason: '用途指向原材料' };
    if (hasAny(flat, ['库存商品', '商品', '货物'])) return { ledger: '库存商品', reason: '用途指向库存商品' };
    return null;
  }

  /* ---------- 票据转分录 ---------- */
  function generateFromInvoice(config, inp) {
    const subjectRes = resolveSubject(config, Object.assign({ source: 'invoice' }, inp));
    const amt = validateAmounts(inp);
    const miss = [];
    if (!subjectRes.ok) miss.push('做账主体（' + (subjectRes.candidates.length ? subjectRes.candidates.join('、') : '本公司') + '）');
    miss.push(...amt.miss);

    const docType = clean(inp.docType || '');
    if (!docType) miss.push('票据类型');
    const remarkText = clean(inp.remark || '');
    const purpose = clean(inp.purpose || '');
    const itemsText = (Array.isArray(inp.items) ? inp.items : []).map(i => clean(i && i.name)).filter(Boolean).join(' ');
    const rawText = clean(inp.text || '');
    const inferText = [purpose, remarkText, itemsText, rawText].filter(Boolean).join(' ');
    const inferredPurpose = purpose
      || (hasAny(inferText, ['电信', '话费', '宽带']) ? '电信服务费'
        : hasAny(inferText, ['水电']) ? '水电费'
        : hasAny(inferText, ['租金']) ? '门面租金'
        : hasAny(inferText, ['办公']) ? '办公费' : '');
    if (!inferredPurpose) miss.push('业务用途');
    if (miss.length) return insufficient(miss);

    const chartRes = getChart(config);
    if (!chartRes.ok) return insufficient(chartRes.errors.map(e => '科目表：' + e));
    const chart = chartRes.chart;
    const ctxText = [inferredPurpose, purpose, remarkText, itemsText, rawText].filter(Boolean).join(' ');

    const isSpecial = docType === '增值税专用发票';
    const normalizeParty = name => hasAny(name, ['中国电信']) ? '中国电信'
      : hasAny(name, ['中国移动']) ? '中国移动'
      : hasAny(name, ['中国联通']) ? '中国联通'
      : name.replace(/股份有限公司|有限责任公司|分公司/g, '').slice(0, 12);
    const party = subjectRes.isOwn ? normalizeParty(clean(inp.seller)) : normalizeParty(clean(inp.buyer));
    let purposeText = inferredPurpose || (isSpecial ? '货款' : '款项');
    if (party.endsWith('电信') && purposeText.startsWith('电信')) purposeText = purposeText.replace(/^电信/, '');
    const verb = subjectRes.isOwn ? '支付' : '收取';
    const summary = clean(inp.summary) || (party && !purposeText.includes(party)
      ? `${verb}${party}${purposeText}` : `${verb}${purposeText}`);

    const rows = [];
    const addRow = (side, resolved, amount) => rows.push({
      side, account: resolved.row.account, ledger: resolved.row.ledger, detail: resolved.row.detail,
      code: resolved.row.code, noDetail: resolved.row.noDetail, amount: fmt(amount), basis: resolved.row.basis
    });
    const taxCents = amt.tax === null ? 0 : toCents(amt.tax);
    const settleInp = Object.assign({}, inp, { text: ctxText, remark: remarkText });
    const settle = resolveSettlement(chart, config, settleInp, subjectRes.isOwn ? '付' : '收', {
      text: ctxText, customer: clean(inp.buyer), supplier: clean(inp.seller)
    });

    if (subjectRes.isOwn) {
      let ledgerName = '', explicitDetail = '';
      const userAcc = clean(inp.expenseAccount || '');
      if (userAcc) {
        const parsed = parseAccountSpec(chart, userAcc);
        if (!parsed.ok) miss.push(parsed.miss);
        else { ledgerName = parsed.ledger.name; explicitDetail = parsed.detail ? parsed.detail.name : ''; }
      } else {
        const inf = inferInvoiceLedger(ctxText);
        if (!inf) miss.push('费用/资产科目（业务用途无法对应科目表中的总账科目，请填写「借方费用/资产科目」）');
        else ledgerName = inf.ledger;
      }
      const drRes = ledgerName ? resolveAccount(chart, ledgerName, {
        text: ctxText,
        explicit: explicitDetail,
        itemName: extractItemName(ctxText, ledgerName),
        partyName: extractParty(ctxText, 'supplier', config)
      }) : null;
      if (drRes && !drRes.ok) miss.push(...drRes.miss);
      if (!settle.ok) miss.push(...settle.miss);
      if (miss.length || !drRes || !drRes.ok) return insufficient(miss);
      // 本公司为购买方：普通发票以价税合计入费用（不拆进项），专用发票按票面拆分；零税额不生成税额行
      if (isSpecial) {
        if (amt.exTax === null || amt.tax === null) return insufficient(['专用发票不含税金额、税额']);
        addRow('借', drRes, amt.exTax);
        if (taxCents > 0) {
          const taxRes = resolveAccount(chart, '应交税费', { preferDetail: '应交增值税-进项税额', preferReason: '增值税专用发票注明税额，借记进项税额' });
          if (!taxRes.ok) return insufficient(taxRes.miss);
          addRow('借', taxRes, amt.tax);
        }
        addRow('贷', settle.resolved, amt.total);
      } else {
        addRow('借', drRes, amt.total);
        addRow('贷', settle.resolved, amt.total);
      }
    } else {
      // 本公司为销售方：按票面金额确认收入；租金先按政策口径确定收入总账
      const isRent = hasAny(ctxText, ['租金']);
      let ledgerName = '主营业务收入';
      if (isRent) {
        const pol = policyValue(config, 'rentIncome');
        if (!pol) return insufficient([policyMissing(config, 'rentIncome', '收入科目')]);
        ledgerName = pol;
      }
      if (!settle.ok) return insufficient(settle.miss);
      const revRes = resolveAccount(chart, ledgerName, {
        text: ctxText,
        preferDetail: isRent ? '租金收入' : '',
        preferReason: isRent ? '门面租金收入按政策口径计入' + ledgerName : ''
      });
      if (!revRes.ok) return insufficient(revRes.miss);
      if (isSpecial && amt.exTax !== null && amt.tax !== null) {
        addRow('借', settle.resolved, amt.total);
        addRow('贷', revRes, amt.exTax);
        if (taxCents > 0) {
          const taxRes = resolveAccount(chart, '应交税费', { preferDetail: '应交增值税-销项税额', preferReason: '增值税专用发票注明税额，贷记销项税额' });
          if (!taxRes.ok) return insufficient(taxRes.miss);
          addRow('贷', taxRes, amt.tax);
        }
      } else {
        addRow('借', settle.resolved, amt.total);
        addRow('贷', revRes, amt.total);
      }
    }
    return success(rows, summary, { docType, invoiceNo: clean(inp.invoiceNo), subject: subjectRes.subject });
  }

  /* ---------- 文字业务转分录 ---------- */
  function generateFromText(config, inp) {
    const text = clean(inp.text || '');
    if (!text) return insufficient(['业务描述']);
    const textEntities = (Array.isArray(config.entities) ? config.entities : String(config.entities || '').split(/[,，\n]/))
      .map(clean).filter(Boolean);
    const docMention = hasAny(text, ['发票', '票据', '回单', '收据', '报销单']);
    // 文字描述按票据口径写明「付款人 / 收款人」且双方均非本企业时，不得默认按本企业入账
    if (docMention) {
      const mp = text.match(/(?:付款人|付款方|付方)\s*[:：]?\s*(?:为|是)?\s*([\u4e00-\u9fa5A-Za-z0-9]{2,20}?)(?=[，,。；;、\s]|收款|用途|$)/);
      const mr = text.match(/(?:收款人|收款方|收方)\s*[:：]?\s*(?:为|是)?\s*([\u4e00-\u9fa5A-Za-z0-9]{2,20}?)(?=[，,。；;、\s]|付款|用途|$)/);
      if (mp && mr) {
        const payer = clean(mp[1]), payee = clean(mr[1]);
        if (!textEntities.includes(payer) && !textEntities.includes(payee)) {
          const miss = [`做账主体（付款方${payer}或收款方${payee}）`];
          if (hasAny(text, ['借款', '贷款', '借入', '借出'])) miss.push('借款性质与期限');
          return insufficient(miss);
        }
      }
    }
    const subjectRes = resolveSubject(config, Object.assign({ source: 'text' }, inp));
    if (!subjectRes.ok) return insufficient(['做账主体']);
    const chartRes = getChart(config);
    if (!chartRes.ok) return insufficient(chartRes.errors.map(e => '科目表：' + e));
    const chart = chartRes.chart;

    const amt = parseBusinessAmounts(text);
    const a = amt.total;
    // 仅口头提到发票/票据/回单但未给出任何金额：按票据要素提示缺失项，不落入通用「业务实质」提示
    if (docMention && a === null && amt.exTax === null && amt.tax === null) {
      const bizWords = ['办公用品', '办公费', '办公耗材', '维修', '修理', '修缮', '差旅', '住宿费', '机票', '餐费', '餐饮', '招待', '宣传', '广告', '物料', '水电费', '物业', '通讯', '话费', '加油', '咨询', '服务费', '劳务', '运输', '快递', '材料', '设备', '家具', '电脑', '商品', '货物'];
      const bizHits = bizWords.filter(w => text.includes(w));
      if (bizHits.length >= 2) return insufficient(['各业务逐笔金额', '收付款方式', '做账主体']);
      return insufficient(['票据金额', '业务用途', '收付款方式']);
    }
    const itemized = a === null && amt.items.length >= 2 &&
      amt.rawNumbers.length === amt.items.length &&
      amt.items.every(i => i.name && i.amount > 0);
    // 收付方向：出现支付/缴纳/退还等词判为付款，出现收到/收取/交来等词判为收款；仅影响「挂账」时取应收还是应付
    const payWords = ['支付', '缴纳', '缴税', '报销', '退还', '退回', '返还', '发放', '购入', '采购', '购买', '购置', '归还', '偿还', '取现金', '提取现金', '支取', '预付', '上缴'];
    const receiptWords = ['收到', '收取', '收讫', '交来', '预收', '收回', '结息', '代收', '收款', '销售', '赊销'];
    const direction = hasAny(text, payWords) ? '付' : (hasAny(text, receiptWords) ? '收' : '付');
    const roleCtx = {
      text,
      customer: extractParty(text, 'customer', config),
      supplier: extractParty(text, 'supplier', config)
    };
    const settle = resolveSettlement(chart, config, inp, direction, roleCtx);
    const p = policyValue.bind(null, config);

    const rows = [];
    const miss = [];
    let summary = '';
    function addRow(side, resolved, amount) {
      rows.push({
        side, account: resolved.row.account, ledger: resolved.row.ledger, detail: resolved.row.detail,
        code: resolved.row.code, noDetail: resolved.row.noDetail, amount: fmt(amount), basis: resolved.row.basis
      });
    }
    function useAccount(side, ledgerRef, ctx, amount) {
      const r = resolveAccount(chart, ledgerRef, ctx);
      if (!r.ok) { miss.push(...r.miss); return false; }
      addRow(side, r, amount);
      return true;
    }
    function useSettle(side, amount) {
      if (!settle.ok) { miss.push(...settle.miss); return false; }
      addRow(side, settle.resolved, amount);
      return true;
    }
    function needAmount(allowItemized) {
      if (amt.negative) { miss.push('金额不得为负数，请核实业务方向'); return false; }
      if (amt.range) { miss.push('金额区间无法确认（请写明确切金额）'); return false; }
      if (amt.conflict) { miss.push('金额口径冲突（不含税金额 + 税额 ≠ 价税合计）'); return false; }
      const useItems = !!(allowItemized && itemized);
      if (a === null && !useItems && amt.rawNumbers.length > 1 && amt.exTax === null && amt.tax === null) {
        miss.push('多笔金额无法逐笔确认（' + amt.rawNumbers.map(fmt).join('、') + '）');
        return false;
      }
      if (a === null && !useItems) { miss.push('金额'); return false; }
      return true;
    }
    function bankCreditResolved() {
      const b = bankDetailFromInput(config, inp, text);
      if (!b.value) { miss.push('银行明细（开户行及账号，如 工行0306；可在业务描述中写明，或在设置中填默认银行明细）'); return null; }
      return resolveAccount(chart, '银行存款', { bankDetail: b.value, bankSource: b.source });
    }

    const specialInvoice = hasAny(text, ['增值税专用发票', '专用发票', '专票']);
    // 费用类借方：专用发票且票面同时给出不含税金额与税额时拆分进项税额，否则按价税合计入费用
    function useExpenseWithTax(ledgerName, ctx, total) {
      const ex = amt.exTax, tx = amt.tax;
      if (specialInvoice && ex !== null && tx !== null && tx > 0 && total !== null && amountsEqual(ex + tx, total)) {
        if (useAccount('借', ledgerName, ctx, ex)
          && useAccount('借', '应交税费', { preferDetail: '应交增值税-进项税额', preferReason: '增值税专用发票注明税额，借记进项税额' }, tx)) {
          useSettle('贷', total);
        }
      } else if (useAccount('借', ledgerName, ctx, total)) {
        useSettle('贷', total);
      }
    }

    // 1 门面租金相关（政策闸门；预收租金贷记预收账款，不需要租金收入归类政策）
    const rentReceiptWords = ['收到', '收取', '收讫', '交来', '预收', '应收', '欠租', '确认', '收入'];
    const rentPay = hasAny(text, ['支付', '缴纳', '付出', '付给', '交给房东', '付房租']) && !hasAny(text, rentReceiptWords);
    const rentRelated = !rentPay && (hasAny(text, ['门面租金', '商铺租金', '收租金', '租金收入'])
      || (/租金/.test(text) && hasAny(text, rentReceiptWords)));
    if (rentRelated) {
      const isPrepay = hasAny(text, ['预收', '下期']);
      const isReceivable = !isPrepay && hasAny(text, ['应收未收', '确认应收', '欠租']);
      const isConfirmIncome = !isPrepay && !isReceivable && hasAny(text, ['确认租金收入', '确认门面租金收入', '确认收入']);
      const polLedger = isPrepay ? '' : p('rentIncome');
      if (!isPrepay && !polLedger) miss.push(policyMissing(config, 'rentIncome', '收入科目'));
      if (isPrepay) {
        if (needAmount()) {
          if (useSettle('借', a)) useAccount('贷', '预收账款', { partyName: roleCtx.customer, text }, a);
        }
        summary = '预收门面租金';
      } else if (isReceivable || isConfirmIncome) {
        if (needAmount() && polLedger) {
          if (useAccount('借', '应收账款', { partyName: roleCtx.customer, text }, a)) {
            useAccount('贷', polLedger, { text, preferDetail: '租金收入', preferReason: '门面租金收入按政策口径计入' + polLedger }, a);
          }
        }
        summary = isConfirmIncome ? '确认门面租金收入' : '确认应收门面租金';
      } else if (hasAny(text, ['收到', '收取', '收讫', '交来'])) {
        if (needAmount() && polLedger) {
          if (useSettle('借', a)) {
            useAccount('贷', polLedger, { text, preferDetail: '租金收入', preferReason: '门面租金收入按政策口径计入' + polLedger }, a);
          }
        }
        summary = '收取门面租金';
      } else {
        miss.push('业务实质（收取 / 预收 / 应收租金的区分）');
      }
    }
    // 2 押金（政策闸门：其他应付款→租赁押金；预收账款→按租户设明细）
    else if (hasAny(text, ['押金', '保证金'])) {
      const depLedger = p('deposit');
      if (!depLedger) {
        miss.push(policyMissing(config, 'deposit', '押金科目'));
      } else {
        const depCtx = depLedger === '其他应付款'
          ? { text, preferDetail: '租赁押金', preferReason: '政策口径：租赁押金计入其他应付款' }
          : { text, partyName: roleCtx.customer };
        if (hasAny(text, ['退还', '退回', '返还'])) {
          if (needAmount() && useAccount('借', depLedger, depCtx, a)) useSettle('贷', a);
          summary = '退还租赁押金';
        } else if (hasAny(text, ['收取', '收到', '收讫'])) {
          if (needAmount() && useSettle('借', a)) useAccount('贷', depLedger, depCtx, a);
          summary = '收取租赁押金';
        } else {
          miss.push('业务实质（收取 / 退还押金的区分）');
        }
      }
    }
    // 3 修缮 / 装修（资本化政策闸门）
    else if (hasAny(text, ['修缮', '装修', '维修工程', '大修'])) {
      const pol = p('repairCapitalize');
      if (!pol) miss.push(policyMissing(config, 'repairCapitalize', '资本化口径'));
      if (needAmount() && pol) {
        const drLedger = pol === '资本化' ? '固定资产' : '管理费用';
        const drCtx = pol === '资本化'
          ? { text, preferReason: '大额修缮资本化政策口径' }
          : { text, preferDetail: '修理费', preferReason: '修缮费用化政策口径' };
        useExpenseWithTax(drLedger, drCtx, a);
      }
      summary = '支付门面修缮费';
    }
    // 4 水电 / 物业（代收代付政策闸门；区分向租户收取与公司支付两个方向）
    else if (hasAny(text, ['水电', '水费', '电费', '物业'])) {
      const isTenant = hasAny(text, ['租户', '代收', '代付', '代垫']);
      const isReceipt = hasAny(text, ['收到', '收取', '收讫']) && !hasAny(text, ['支付', '缴纳', '付出']);
      const pol = p('utility');
      if (isTenant && !pol) miss.push(policyMissing(config, 'utility', '费用归属'));
      const mode = hasAny(text, ['代收代付', '代垫', '代收']) ? '代收代付' : (isTenant ? pol : '公司自用');
      if (needAmount()) {
        if (isReceipt) {
          if (mode === '代收代付') {
            if (useSettle('借', a)) useAccount('贷', '其他应收款', { text, preferDetail: '代垫水电费', preferReason: '代收代付政策口径：收取租户水电费冲减代垫水电费' }, a);
          } else if (mode === '公司自用') {
            if (useSettle('借', a)) useAccount('贷', '管理费用', { text, preferDetail: '水电费', preferReason: '收到水电费退还款冲减管理费用' }, a);
          }
        } else {
          const drLedger = mode === '代收代付' ? '其他应收款' : '管理费用';
          const drCtx = mode === '代收代付'
            ? { text, preferDetail: '代垫水电费', preferReason: '代收代付政策口径：代垫租户水电费' }
            : { text, preferDetail: '水电费', preferReason: '公司自用水电费' };
          useExpenseWithTax(drLedger, drCtx, a);
        }
      }
      summary = isReceipt ? '收取租户水电费' : '支付水电费';
    }
    // 5 计提折旧
    else if (hasAny(text, ['折旧'])) {
      const isBuilding = hasAny(text, ['门面', '房产', '房屋', '建筑物']);
      if (isBuilding) miss.push('折旧计入科目（主营业务成本或管理费用）');
      if (needAmount() && !isBuilding) {
        if (useAccount('借', '管理费用', { text, preferDetail: '折旧费', preferReason: '计提非房屋类固定资产折旧' }, a))
          useAccount('贷', '累计折旧', { text }, a);
      }
      summary = '计提固定资产折旧';
    }
    // 6 结转销售成本
    else if (hasAny(text, ['结转销售成本', '结转成本']) || (text.includes('结转') && text.includes('销售成本'))) {
      if (needAmount()) {
        const goodsName = extractItemName(text, '库存商品');
        if (useAccount('借', '主营业务成本', { text, preferDetail: '商品销售成本', preferReason: '结转销售成本业务规则' }, a))
          useAccount('贷', '库存商品', { itemName: goodsName }, a);
      }
      summary = '结转销售成本';
    }
    // 7 发放工资 / 社保 / 公积金
    else if (hasAny(text, ['工资', '薪酬', '社保', '社会保险', '公积金'])) {
      if (needAmount()) {
        if (useAccount('借', '应付职工薪酬', { text }, a)) useSettle('贷', a);
      }
      summary = hasAny(text, ['社保', '社会保险']) ? '缴纳社会保险费'
        : hasAny(text, ['公积金']) ? '缴纳住房公积金' : '发放职工工资';
    }
    // 8 银行手续费 / 利息（区分利息收入与利息支出方向）
    else if (hasAny(text, ['手续费'])) {
      if (needAmount()) {
        useExpenseWithTax('财务费用', { text, preferDetail: '手续费', preferReason: '银行手续费业务规则' }, a);
      }
      summary = '支付银行手续费';
    } else if (hasAny(text, ['利息'])) {
      const interestIncome = hasAny(text, ['收入', '收到', '存入', '结息']) && !hasAny(text, ['支付', '支出', '手续费']);
      if (needAmount()) {
        if (interestIncome) {
          if (useSettle('借', a)) useAccount('贷', '财务费用', { text, preferDetail: '利息收入', preferReason: '收到存款利息业务规则' }, a);
        } else {
          if (useAccount('借', '财务费用', { text, preferDetail: '利息支出', preferReason: '支付借款利息业务规则' }, a)) useSettle('贷', a);
        }
      }
      summary = interestIncome ? '收到银行存款利息' : '支付利息费用';
    }
    // 9 缴纳税费（税种明细由科目表匹配，不在原文写明税种时提示补充）
    else if (hasAny(text, ['缴纳税费', '缴税', '缴纳税款', '缴纳各项税费', '缴纳增值税', '缴纳企业所得税', '缴纳个人所得税', '缴纳城建税', '缴纳印花税', '缴纳房产税'])) {
      if (needAmount()) {
        if (useAccount('借', '应交税费', { text }, a)) useSettle('贷', a);
      }
      summary = '缴纳' + (hasAny(text, ['增值税']) ? '增值税'
        : hasAny(text, ['企业所得税']) ? '企业所得税'
        : hasAny(text, ['个人所得税', '个税']) ? '个人所得税'
        : hasAny(text, ['城建税', '城市维护建设税']) ? '城市维护建设税'
        : hasAny(text, ['印花税']) ? '印花税'
        : hasAny(text, ['房产税']) ? '房产税' : '各项税费');
    }
    // 10 赊购 / 购材料商品 / 购置固定资产（含专票拆分）
    else if (hasAny(text, ['赊购', '购入材料', '采购材料', '采购商品', '购入办公设备', '采购办公设备'])
      || (hasAny(text, ['购买', '购置', '购入', '采购', '添置']) && hasAny(text, ['设备', '电脑', '车辆', '家具', '空调', '机器', '器具', '固定资产']))) {
      const isAsset = hasAny(text, ['办公设备', '设备', '电脑', '车辆', '家具', '空调', '机器', '器具', '固定资产']);
      const goodsLedger = isAsset ? '固定资产' : (hasAny(text, ['材料']) ? '原材料' : '库存商品');
      const goodsCtx = isAsset ? { text, preferReason: '采购固定资产/设备' } : { text, itemName: extractItemName(text, goodsLedger) };
      const ex = amt.exTax, tx = amt.tax;
      if (ex !== null && tx !== null && a !== null && !amountsEqual(ex + tx, a)) {
        miss.push('金额口径冲突（不含税金额 + 税额 ≠ 价税合计）');
      } else if (needAmount()) {
        const drAmount = ex !== null && tx !== null && a !== null ? ex : a;
        const okDr = useAccount('借', goodsLedger, goodsCtx, drAmount);
        let okTax = true;
        if (ex !== null && tx !== null && a !== null && tx > 0) {
          okTax = useAccount('借', '应交税费', { preferDetail: '应交增值税-进项税额', preferReason: '采购取得增值税专用发票，税额计入进项税额' }, tx);
        }
        if (okDr && okTax) useSettle('贷', a);
      }
      summary = isAsset ? '采购固定资产' : '采购材料或商品';
    }
    // 11 赊销 / 销售商品（明确非挂账结算方式时借记实际收款科目）
    else if (hasAny(text, ['赊销', '销售商品', '销售货物'])) {
      const ex = amt.exTax, tx = amt.tax;
      if (ex !== null && tx !== null && a !== null && !amountsEqual(ex + tx, a)) {
        miss.push('金额口径冲突（不含税金额 + 税额 ≠ 价税合计）');
      } else if (needAmount()) {
        let okD = false;
        if (settle.ok && settle.method === '挂账') {
          okD = useAccount('借', '应收账款', { partyName: roleCtx.customer, text }, a);
        } else {
          okD = useSettle('借', a);
        }
        if (okD) {
          const revAmt = ex !== null && tx !== null ? ex : a;
          useAccount('贷', '主营业务收入', { text, preferDetail: '商品销售收入', preferReason: '销售商品业务规则' }, revAmt);
          if (ex !== null && tx !== null && tx > 0) {
            useAccount('贷', '应交税费', { preferDetail: '应交增值税-销项税额', preferReason: '销售业务按票面税额确认销项税额' }, tx);
          }
        }
      }
      summary = settle.ok && settle.method !== '挂账' ? '销售商品收款' : '销售商品未收款';
    }
    // 12 借款
    else if (hasAny(text, ['借款'])) {
      if (needAmount()) {
        if (hasAny(text, ['归还', '偿还'])) {
          if (useAccount('借', '短期借款', { text }, a)) useSettle('贷', a);
        } else {
          if (useSettle('借', a)) useAccount('贷', '短期借款', { text }, a);
        }
      }
      summary = hasAny(text, ['归还', '偿还']) ? '归还银行借款' : '取得银行借款';
    }
    // 13 取现金 / 现金存行（银行明细直接取原文，不经结算方式推断）
    else if (hasAny(text, ['取现金', '提取现金', '取备用金', '支取现金'])) {
      if (needAmount()) {
        if (useAccount('借', clean(config.cashAccount) || '现金', { text }, a)) {
          const bank = bankCreditResolved();
          if (bank) { if (bank.ok) addRow('贷', bank, a); else miss.push(...bank.miss); }
        }
      }
      summary = '提取现金作备用金';
    } else if ((hasAny(text, ['现金存入', '存入银行', '现金存行', '存行']) || (text.includes('现金') && text.includes('存入'))) && !hasAny(text, ['收到', '收取', '交来', '销售', '租金', '借款', '押金', '代收'])) {
      if (needAmount()) {
        const bank = bankCreditResolved();
        if (bank && bank.ok) {
          addRow('借', bank, a);
          useAccount('贷', clean(config.cashAccount) || '现金', { text }, a);
        } else if (bank) miss.push(...bank.miss);
      }
      summary = '现金存入银行';
    }
    // 14 差旅费
    else if (hasAny(text, ['差旅', '机票', '住宿费'])) {
      if (needAmount(true)) {
        const drCtx = { text };
        if (itemized) {
          const r = resolveAccount(chart, '管理费用', drCtx);
          if (!r.ok) miss.push(...r.miss);
          else {
            amt.items.forEach(i => addRow('借', r, i.amount));
            if (settle.ok) addRow('贷', settle.resolved, amt.items.reduce((s, i) => s + toCents(i.amount), 0) / 100);
            else miss.push(...settle.miss);
          }
        } else if (hasAny(text, ['预借'])) {
          if (useAccount('借', '管理费用', drCtx, a)) {
            useAccount('贷', '其他应收款', { text, preferDetail: '备用金', preferReason: '预借差旅款冲减备用金' }, a);
          }
        } else {
          useExpenseWithTax('管理费用', drCtx, a);
        }
      }
      summary = '报销差旅费';
    }
    // 15 宣传 / 广告 / 物料
    else if (hasAny(text, ['宣传', '广告', '物料制作'])) {
      if (needAmount()) {
        useExpenseWithTax('销售费用', { text, preferDetail: '广告宣传费', preferReason: '广告宣传/物料制作业务规则' }, a);
      }
      summary = '支付宣传物料制作费';
    }
    // 16 车辆加油 / 车辆使用
    else if (hasAny(text, ['加油', '车辆使用', '油费'])) {
      if (needAmount()) {
        useExpenseWithTax('管理费用', { text, preferDetail: '车辆使用费', preferReason: '车辆加油/使用业务规则' }, a);
      }
      summary = '支付车辆加油费';
    }
    // 17 电信 / 通讯 / 办公费 / 修理费 / 一般费用
    else if (hasAny(text, ['电信', '通讯', '话费', '宽带', '办公', '修理费', '费用', '报销', '支付'])) {
      if (needAmount(true)) {
        if (itemized) {
          const r = resolveAccount(chart, '管理费用', { text });
          if (!r.ok) miss.push(...r.miss);
          else {
            amt.items.forEach(i => addRow('借', r, i.amount));
            if (settle.ok) addRow('贷', settle.resolved, amt.items.reduce((s, i) => s + toCents(i.amount), 0) / 100);
            else miss.push(...settle.miss);
          }
        } else {
          const genericCtx = hasAny(text, ['租金', '房租'])
            ? { text, preferDetail: '租赁费', preferReason: '支付租金业务规则（借方计入管理费用-租赁费）' }
            : { text };
          useExpenseWithTax('管理费用', genericCtx, a);
        }
      }
      summary = hasAny(text, ['电信', '通讯', '话费', '宽带']) ? '支付电信服务费'
        : hasAny(text, ['房租', '租金']) ? '支付房租'
        : hasAny(text, ['办公']) ? '支付办公费'
        : hasAny(text, ['修理']) ? '支付修理费' : '支付日常费用';
    }
    // 18 未识别业务实质
    else {
      return insufficient(['业务实质（收付方向、用途或具体业务类型）']);
    }

    if (miss.length) return insufficient(miss);
    if (!rows.length) return insufficient(['业务实质或结算方式无法确认']);
    return success(rows, summary, { source: 'text', subject: subjectRes.subject });
  }

  function generate(config, input) {
    return input.source === 'invoice' ? generateFromInvoice(config, input) : generateFromText(config, input);
  }

  /* ---------- 可选外部 AI 解析（仅解析输入字段，不生成分录） ---------- */
  async function aiParse(config, rawText, consent) {
    const ai = config.ai || {};
    if (!ai.enabled) throw new Error('未启用外部 AI 解析');
    if (!consent) throw new Error('需先勾选同意将本次输入发送至外部接口');
    const baseUrl = clean(ai.baseUrl || '');
    const model = clean(ai.model || '');
    if (!baseUrl || !model) throw new Error('请在设置中填写 API Base URL 与模型名');
    const url = /\/chat\/completions\/?$/.test(baseUrl) ? baseUrl.replace(/\/+$/, '') : baseUrl.replace(/\/+$/, '') + '/chat/completions';
    const headers = { 'Content-Type': 'application/json' };
    if (clean(ai.apiKey || '')) headers.Authorization = 'Bearer ' + clean(ai.apiKey);
    const prompt = '你是票据/业务描述字段提取器。仅输出 JSON，不要输出解释。字段：docType（如 增值税电子普通发票/增值税专用发票/收据/银行回单）、invoiceNo、invoiceDate（YYYY-MM-DD）、buyer、seller、amountExTax、tax、total、purpose、remark、payment（现金/银行/挂账/空）。金额保留两位小数字符串，未知为空字符串。原文如下：\n' + rawText;
    const timeoutMs = Number(ai.timeoutMs) > 0 ? Number(ai.timeoutMs) : 30000;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    let data;
    try {
      let resp;
      try {
        resp = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify({ model, temperature: 0, messages: [{ role: 'user', content: prompt }] }),
          signal: controller ? controller.signal : undefined
        });
      } catch (err) {
        if (err && err.name === 'AbortError') throw new Error(`外部接口超时（${Math.max(1, Math.round(timeoutMs / 1000))} 秒未响应）`);
        throw new Error('外部接口网络请求失败：' + ((err && err.message) || '网络错误'));
      }
      if (!resp.ok) throw new Error('外部接口返回 HTTP ' + resp.status);
      try { data = await resp.json(); }
      catch (err) {
        if (err && err.name === 'AbortError') throw new Error(`外部接口超时（${Math.max(1, Math.round(timeoutMs / 1000))} 秒未响应）`);
        throw new Error('外部接口返回内容不是合法 JSON');
      }
    } finally { if (timer) clearTimeout(timer); }
    const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    let jsonText = String(content || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    if (!jsonText.startsWith('{')) {
      const start = jsonText.indexOf('{'), end = jsonText.lastIndexOf('}');
      if (start >= 0 && end > start) jsonText = jsonText.slice(start, end + 1);
    }
    let out;
    try { out = JSON.parse(jsonText); } catch (e) { throw new Error('外部 AI 未返回合法 JSON 对象'); }
    if (!out || typeof out !== 'object' || Array.isArray(out)) throw new Error('外部 AI 返回格式不是 JSON 对象');
    return Object.assign({ detected: {}, items: [] }, out);
  }

  /* ---------- 凭证导出：分录文本 → 结构化行 → CSV / XLSX ---------- */
  // 解析输出契约格式的分录文本（借：科目（编码）：金额 / 贷：… / 摘要：… / 依据：…），多张凭证以空行分隔
  function splitAccountDisplay(raw) {
    let s = clean(raw), code = '';
    const m = s.match(/^(.*?)[（(](\d{4}(?:\.\d{2})*)[）)]$/);
    if (m) { s = m[1].trim(); code = m[2]; }
    const idx = s.indexOf('-');
    if (idx > 0) return { name: s, ledger: s.slice(0, idx), detail: s.slice(idx + 1), code };
    return { name: s, ledger: s, detail: '', code };
  }
  function parseVoucherText(text) {
    const vouchers = [];
    let cur = null;
    const lines = String(text || '').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) { if (cur && cur.rows.length) { vouchers.push(cur); cur = null; } continue; }
      let m = line.match(/^(借|贷)[：:](.+)[：:](\d+\.\d{2})$/);
      if (m) {
        if (!cur) cur = { rows: [], summary: '', basis: [] };
        const info = splitAccountDisplay(m[2]);
        cur.rows.push({ side: m[1], account: info.name, ledger: info.ledger, detail: info.detail, code: info.code, amount: m[3] });
        continue;
      }
      m = line.match(/^摘要[：:](.*)$/);
      if (m && cur) { cur.summary = m[1].trim(); continue; }
      m = line.match(/^依据[：:](.*)$/);
      if (m && cur) { cur.basis.push(m[1].trim()); continue; }
      // 非契约行（如「需补充：…」）结束当前凭证并忽略
      if (cur && cur.rows.length) { vouchers.push(cur); cur = null; }
    }
    if (cur && cur.rows.length) vouchers.push(cur);
    vouchers.forEach(v => {
      v.rows.forEach((r, i) => {
        const b = (v.basis && v.basis[i]) || '';
        r.basis = b.replace(/^(?:借|贷)\s+[^｜|]+[｜|]\s*/, '');
      });
      delete v.basis;
    });
    return vouchers.filter(v => v.rows.length);
  }
  function csvCell(v) {
    const s = String(v === null || v === undefined ? '' : v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  // 生成凭证明细 CSV（每行一个借贷方向；含表头；不含 BOM，由下载端按需添加）
  function vouchersToCsv(text) {
    const vouchers = parseVoucherText(text);
    if (!vouchers.length) return '';
    const rows = [['凭证序号', '摘要', '总账科目', '明细科目', '科目编码', '借方金额', '贷方金额', '匹配依据']];
    vouchers.forEach((v, i) => {
      v.rows.forEach(r => rows.push([
        String(i + 1), v.summary, r.ledger || '', r.detail || '', r.code || '',
        r.side === '借' ? r.amount : '', r.side === '贷' ? r.amount : '', r.basis || ''
      ]));
    });
    return rows.map(r => r.map(csvCell).join(',')).join('\r\n');
  }

  /* ---------- 原生 XLSX 导出（零依赖：手写 OOXML + 无压缩 ZIP） ---------- */
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function utf8Bytes(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
    return Uint8Array.from(Buffer.from(str, 'utf8'));
  }
  // 生成仅存储（method=0）的 ZIP；文件名为纯 ASCII，带 UTF-8 标志位
  function zipStore(files) {
    const parts = [], central = [];
    let offset = 0;
    const dosTime = 0, dosDate = 0x0021; // 1980-01-01 00:00:00
    files.forEach(f => {
      const name = utf8Bytes(f.name), data = f.data, crc = crc32(data);
      const lh = new Uint8Array(30 + name.length), dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true); dv.setUint16(10, dosTime, true); dv.setUint16(12, dosDate, true);
      dv.setUint32(14, crc, true); dv.setUint32(18, data.length, true); dv.setUint32(22, data.length, true);
      dv.setUint16(26, name.length, true); dv.setUint16(28, 0, true);
      lh.set(name, 30);
      parts.push(lh, data);
      const ch = new Uint8Array(46 + name.length), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true); cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);
      offset += lh.length + data.length;
    });
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const eocd = new Uint8Array(22), ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    const out = new Uint8Array(offset + cdSize + 22);
    let p = 0;
    parts.forEach(x => { out.set(x, p); p += x.length; });
    central.forEach(x => { out.set(x, p); p += x.length; });
    out.set(eocd, p);
    return out;
  }
  function xmlEsc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function colRef(i) {
    let s = ''; i += 1;
    while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  // 生成原生 .xlsx（单工作表「凭证明细」：凭证序号 / 摘要 / 总账科目 / 明细科目 / 科目编码 / 借方金额 / 贷方金额 / 匹配依据）
  // 序号与金额为数值型（金额两位小数格式），其余为内联字符串；多张凭证按序号分组
  function vouchersToXlsx(text) {
    const vouchers = parseVoucherText(text);
    if (!vouchers.length) return null;
    const HEAD = ['凭证序号', '摘要', '总账科目', '明细科目', '科目编码', '借方金额', '贷方金额', '匹配依据'];
    const rowsXml = [];
    rowsXml.push('<row r="1">' + HEAD.map((v, c) => `<c r="${colRef(c)}1" t="inlineStr" s="2"><is><t>${xmlEsc(v)}</t></is></c>`).join('') + '</row>');
    let rn = 1;
    const strCell = (ref, val) => `<c r="${ref}" t="inlineStr" s="3"><is><t xml:space="preserve">${xmlEsc(val || '')}</t></is></c>`;
    vouchers.forEach((v, i) => {
      v.rows.forEach(r => {
        rn += 1;
        const cells = [
          `<c r="A${rn}" s="4"><v>${i + 1}</v></c>`,
          strCell(`B${rn}`, v.summary || ''),
          strCell(`C${rn}`, r.ledger),
          strCell(`D${rn}`, r.detail),
          strCell(`E${rn}`, r.code),
          r.side === '借' ? `<c r="F${rn}" s="1"><v>${r.amount}</v></c>` : `<c r="F${rn}" s="3"/>`,
          r.side === '贷' ? `<c r="G${rn}" s="1"><v>${r.amount}</v></c>` : `<c r="G${rn}" s="3"/>`,
          strCell(`H${rn}`, r.basis || '')
        ];
        rowsXml.push(`<row r="${rn}">` + cells.join('') + '</row>');
      });
    });
    const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const XMLHEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    const sheet = XMLHEAD + `<worksheet xmlns="${NS}"><dimension ref="A1:H${rn}"/>`
      + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
      + '<sheetFormatPr defaultRowHeight="16"/>'
      + '<cols><col min="1" max="1" width="10" customWidth="1"/><col min="2" max="2" width="34" customWidth="1"/><col min="3" max="3" width="18" customWidth="1"/><col min="4" max="4" width="20" customWidth="1"/><col min="5" max="5" width="14" customWidth="1"/><col min="6" max="7" width="14" customWidth="1"/><col min="8" max="8" width="60" customWidth="1"/></cols>'
      + '<sheetData>' + rowsXml.join('') + '</sheetData></worksheet>';
    const styles = XMLHEAD + `<styleSheet xmlns="${NS}">`
      + '<fonts count="2"><font><sz val="11"/><name val="宋体"/></font><font><b/><sz val="11"/><name val="宋体"/></font></fonts>'
      + '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill></fills>'
      + '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/></border></borders>'
      + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      + '<cellXfs count="5">'
      + '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'
      + '<xf numFmtId="2" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>'
      + '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
      + '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>'
      + '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>'
      + '</cellXfs>'
      + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
      + '</styleSheet>';
    const workbook = XMLHEAD + `<workbook xmlns="${NS}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="凭证明细" sheetId="1" r:id="rId1"/></sheets></workbook>`;
    const wbRels = XMLHEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
    const rootRels = XMLHEAD + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    const contentTypes = XMLHEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
    return zipStore([
      { name: '[Content_Types].xml', data: utf8Bytes(contentTypes) },
      { name: '_rels/.rels', data: utf8Bytes(rootRels) },
      { name: 'xl/workbook.xml', data: utf8Bytes(workbook) },
      { name: 'xl/_rels/workbook.xml.rels', data: utf8Bytes(wbRels) },
      { name: 'xl/styles.xml', data: utf8Bytes(styles) },
      { name: 'xl/worksheets/sheet1.xml', data: utf8Bytes(sheet) }
    ]);
  }

  const api = {
    DEFAULT_CONFIG, DEFAULT_CHART, EXAMPLES, POLICY_LABELS,
    fmt, toCents, parseAmount, amountsEqual, contractCheck, parseInvoiceText, parseBusinessAmounts,
    cleanChart, chartErrors, parseAccountSpec, extractParty, extractItemName,
    parseVoucherText, vouchersToCsv, vouchersToXlsx, crc32,
    generate, generateFromInvoice, generateFromText, aiParse
  };

  global.JournalEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
