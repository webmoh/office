/* Expense files: local parsing (CSV dependency-free, XLSX via SheetJS), compact extract, prompt, number checks. */
(function () {
  'use strict';

  var MAX_BYTES = 5 * 1024 * 1024;
  var MAX_ROWS = 5000;

  var ALIASES = {
    date: ['date', 'day', 'transaction date', 'التاريخ', 'تاريخ', 'تاريخ العمليه', 'تاريخ العملية', 'يوم'],
    amount: ['amount', 'value', 'total', 'cost', 'price', 'debit', 'المبلغ', 'مبلغ', 'القيمه', 'القيمة', 'قيمه', 'قيمة',
      'الاجمالي', 'اجمالي', 'الإجمالي', 'التكلفه', 'التكلفة', 'تكلفه', 'تكلفة', 'سعر', 'مدين', 'المدفوع', 'مدفوع'],
    category: ['category', 'type', 'account', 'group', 'التصنيف', 'تصنيف', 'البند', 'بند', 'النوع', 'نوع', 'الحساب', 'حساب', 'الباب'],
    vendor: ['vendor', 'supplier', 'merchant', 'payee', 'beneficiary', 'party', 'المورد', 'مورد', 'الجهه', 'الجهة', 'جهه', 'جهة',
      'التاجر', 'تاجر', 'اسم المورد', 'المستفيد', 'الطرف التاني'],
    desc: ['description', 'details', 'notes', 'note', 'memo', 'item', 'البيان', 'بيان', 'الوصف', 'وصف', 'ملاحظات', 'ملاحظه',
      'ملاحظة', 'تفاصيل', 'الصنف', 'صنف', 'الشرح'],
    currency: ['currency', 'ccy', 'العملة', 'عمله', 'عملة']
  };

  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function latinDigits(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
  }

  /* ---------- value parsing ---------- */
  function toNumber(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var s = latinDigits(v).trim();
    if (!s) return null;
    if (/^[-+]?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    var neg = /^\(.*\)$/.test(s) || /^-/.test(s);
    s = s.replace(/[()]/g, '').replace(/[^\d.,\-]/g, '');
    if (!s) return null;
    var hasC = s.indexOf(',') !== -1, hasD = s.indexOf('.') !== -1;
    if (hasC && hasD) {
      s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(/,/g, '.') : s.replace(/,/g, '');
    } else if (hasC) {
      var parts = s.split(',');
      s = (parts.length === 2 && parts[1].length !== 3) ? parts[0] + '.' + parts[1] : s.replace(/,/g, '');
    }
    var n = parseFloat(s);
    if (!isFinite(n)) return null;
    return neg ? -Math.abs(n) : n;
  }

  function toDate(v) {
    if (v instanceof Date && !isNaN(v)) return v;
    if (typeof v === 'number') {
      if (v > 20000 && v < 60000) {
        var d0 = new Date(Math.round((v - 25569) * 86400000));
        return isNaN(d0) ? null : d0;
      }
      return null;
    }
    var s = latinDigits(v).trim();
    if (!s) return null;
    var m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/);
    if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})/);
    if (m) {
      var a = +m[1], b = +m[2], y = +m[3];
      if (y < 100) y += 2000;
      if (a > 12 && b <= 12) return new Date(Date.UTC(y, b - 1, a));
      if (b > 12 && a <= 12) return new Date(Date.UTC(y, a - 1, b));
      return new Date(Date.UTC(y, b - 1, a));
    }
    var d = new Date(s);
    return isNaN(d) ? null : d;
  }
  function iso(d) { return d ? d.toISOString().slice(0, 10) : null; }

  /* ---------- csv ---------- */
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    var firstLine = text.split(/\r?\n/)[0] || '';
    var delim = ',';
    var counts = { ',': (firstLine.match(/,/g) || []).length, ';': (firstLine.match(/;/g) || []).length, '\t': (firstLine.match(/\t/g) || []).length };
    if (counts[';'] > counts[','] && counts[';'] >= counts['\t']) delim = ';';
    else if (counts['\t'] > counts[',']) delim = '\t';

    var rows = [], row = [], field = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') { q = true; }
      else if (c === delim) { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); field = ''; rows.push(row); row = []; }
      else if (c === '\r') { /* skip */ }
      else field += c;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
  }

  /* ---------- header mapping ---------- */
  function scoreHeader(cell) {
    var n = norm(cell);
    if (!n) return null;
    for (var k in ALIASES) {
      if (ALIASES[k].indexOf(n) !== -1) return k;
    }
    for (var k2 in ALIASES) {
      for (var i = 0; i < ALIASES[k2].length; i++) {
        var a = ALIASES[k2][i];
        if (a.length >= 4 && (n.indexOf(a) !== -1 || a.indexOf(n) !== -1)) return k2;
      }
    }
    return null;
  }

  function mapMatrix(matrix) {
    if (!matrix.length) throw { code: 'empty', text: 'الملف فاضي.' };
    var headerIdx = -1, best = null;
    for (var r = 0; r < Math.min(matrix.length, 10); r++) {
      var map = {}, hits = 0, nonEmpty = 0;
      matrix[r].forEach(function (cell, i) {
        if (String(cell).trim() !== '') nonEmpty++;
        var k = scoreHeader(cell);
        if (k && map[k] == null) { map[k] = i; hits++; }
      });
      if (nonEmpty >= 2 && hits >= 2 && (!best || hits > best.hits)) { best = { hits: hits, map: map, row: r }; }
    }
    if (!best) {
      // no recognisable header: guess by content of the first rows
      var cols = Math.max.apply(null, matrix.slice(0, 20).map(function (r) { return r.length; }));
      var numCount = [], dateCount = [];
      for (var c = 0; c < cols; c++) {
        numCount[c] = 0; dateCount[c] = 0;
        for (var rr = 0; rr < Math.min(matrix.length, 20); rr++) {
          var v = matrix[rr][c];
          if (toNumber(v) != null) numCount[c]++;
          if (toDate(v)) dateCount[c]++;
        }
      }
      var amountCol = numCount.indexOf(Math.max.apply(null, numCount));
      var dateCol = dateCount.indexOf(Math.max.apply(null, dateCount));
      if (numCount[amountCol] < 2) {
        throw { code: 'nocols', text: 'مش لاقي عمود مبلغ في الملف. لازم يكون فيه عمود للمبلغ (المبلغ / amount / القيمة).' };
      }
      best = { hits: 0, row: -1, map: { amount: amountCol, date: dateCol >= 0 && dateCount[dateCol] >= 2 ? dateCol : null } };
    }

    var map2 = best.map;
    var rows = [], skipped = 0;
    for (var i = best.row + 1; i < matrix.length; i++) {
      var raw = matrix[i];
      if (!raw || !raw.length) continue;
      if (rows.length >= MAX_ROWS) break;
      var amount = map2.amount != null ? toNumber(raw[map2.amount]) : null;
      var date = map2.date != null ? toDate(raw[map2.date]) : null;
      if (amount == null && date == null) { skipped++; continue; }
      rows.push({
        n: i + 1,
        date: date ? iso(date) : null,
        amount: amount,
        category: map2.category != null ? String(raw[map2.category] || '').trim() : '',
        vendor: map2.vendor != null ? String(raw[map2.vendor] || '').trim() : '',
        desc: map2.desc != null ? String(raw[map2.desc] || '').trim() : '',
        currency: map2.currency != null ? String(raw[map2.currency] || '').trim() : ''
      });
    }
    return { rows: rows, skipped: skipped, headerRow: best.row + 1, columns: map2 };
  }

  /* ---------- stats ---------- */
  function median(a) {
    if (!a.length) return 0;
    var s = a.slice().sort(function (x, y) { return x - y; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  function quantile(a, p) {
    if (!a.length) return 0;
    var s = a.slice().sort(function (x, y) { return x - y; });
    var i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
    return s[lo] + (s[hi] - s[lo]) * (i - lo);
  }
  function r2(n) { return Math.round(n * 100) / 100; }

  function buildExtract(parsed, fileMeta) {
    var rows = parsed.rows.filter(function (r) { return r.amount != null; });
    var amounts = rows.map(function (r) { return r.amount; });
    var sum = amounts.reduce(function (a, b) { return a + b; }, 0);
    var med = median(amounts);
    var q1 = quantile(amounts, 0.25), q3 = quantile(amounts, 0.75), iqr = q3 - q1;
    var hiCut = iqr > 0 ? q3 + 1.5 * iqr : med * 4;

    var byCat = {}, byMonth = {}, dupes = {}, missingDate = 0, negative = 0, future = 0;
    var today = new Date().toISOString().slice(0, 10);
    rows.forEach(function (r) {
      var cat = r.category || 'غير مصنّف';
      byCat[cat] = byCat[cat] || { name: cat, count: 0, sum: 0 };
      byCat[cat].count++; byCat[cat].sum += r.amount;
      var mo = r.date ? r.date.slice(0, 7) : 'بدون تاريخ';
      byMonth[mo] = byMonth[mo] || { month: mo, count: 0, sum: 0 };
      byMonth[mo].count++; byMonth[mo].sum += r.amount;
      if (!r.date) missingDate++;
      if (r.amount < 0) negative++;
      if (r.date && r.date > today) future++;
      var key = [r.date || '?', r.amount, norm(r.vendor)].join('|');
      (dupes[key] = dupes[key] || []).push(r);
    });

    var categories = Object.keys(byCat).map(function (k) {
      var c = byCat[k];
      return { name: c.name, count: c.count, sum: r2(c.sum), avg: r2(c.sum / c.count) };
    }).sort(function (a, b) { return b.sum - a.sum; }).slice(0, 12);

    var months = Object.keys(byMonth).sort().map(function (k) {
      return { month: k, count: byMonth[k].count, sum: r2(byMonth[k].sum) };
    }).slice(-24);

    var duplicates = Object.keys(dupes).filter(function (k) { return dupes[k].length > 1; })
      .map(function (k) {
        var g = dupes[k];
        return { date: g[0].date, amount: r2(g[0].amount), rows: g.map(function (x) { return x.n; }).slice(0, 6), times: g.length };
      })
      .sort(function (a, b) { return b.amount * b.times - a.amount * a.times; }).slice(0, 10);

    var outliers = rows.filter(function (r) { return r.amount > hiCut && r.amount > 0; })
      .sort(function (a, b) { return b.amount - a.amount; }).slice(0, 10)
      .map(function (r) {
        return { row: r.n, date: r.date, amount: r2(r.amount), category: r.category || 'غير مصنّف', timesMedian: med ? r2(r.amount / med) : null };
      });

    var largest = rows.slice().sort(function (a, b) { return b.amount - a.amount; }).slice(0, 8)
      .map(function (r) { return { row: r.n, date: r.date, amount: r2(r.amount), category: r.category || 'غير مصنّف' }; });

    var dates = rows.map(function (r) { return r.date; }).filter(Boolean).sort();
    var currencies = {};
    rows.forEach(function (r) { if (r.currency) currencies[r.currency] = (currencies[r.currency] || 0) + 1; });
    var cur = Object.keys(currencies).sort(function (a, b) { return currencies[b] - currencies[a]; })[0] || '';

    var extract = {
      file: {
        rows_in_file: fileMeta.rowsInFile, rows_used: rows.length,
        rows_skipped: parsed.skipped, currency: cur,
        from: dates[0] || null, to: dates[dates.length - 1] || null
      },
      totals: {
        sum: r2(sum), count: rows.length, avg: r2(sum / (rows.length || 1)),
        median: r2(med), p95: r2(quantile(amounts, 0.95)), max: r2(Math.max.apply(null, amounts.concat([0]))),
        min: r2(Math.min.apply(null, amounts.concat([0])))
      },
      categories: categories,
      months: months,
      duplicates: duplicates,
      outliers: outliers,
      largest: largest,
      issues: { missing_date: missingDate, negative: negative, future_dated: future, unreadable_rows: Math.max(parsed.skipped || 0, (fileMeta.rowsInFile || 0) - rows.length) }
    };
    return extract;
  }

  /* ---------- number whitelist ---------- */
  function collectNumbers(obj, out) {
    out = out || [];
    if (obj == null) return out;
    if (typeof obj === 'number') { if (isFinite(obj)) out.push(obj); return out; }
    if (typeof obj === 'string') {
      var m = obj.match(/\d+(?:[.,]\d+)?/g) || [];
      m.forEach(function (s) { var n = parseFloat(String(s).replace(',', '.')); if (isFinite(n)) out.push(n); });
      return out;
    }
    if (Array.isArray(obj)) { obj.forEach(function (v) { collectNumbers(v, out); }); return out; }
    if (typeof obj === 'object') { Object.keys(obj).forEach(function (k) { collectNumbers(obj[k], out); }); return out; }
    return out;
  }
  function whitelist(extract) {
    var raw = collectNumbers(extract, []);
    var set = {};
    raw.forEach(function (n) {
      [n, Math.round(n), Math.round(n * 10) / 10, Math.round(n * 100) / 100].forEach(function (v) {
        set[String(v)] = 1;
        set[String(v).replace(/\.0+$/, '')] = 1;
      });
    });
    return set;
  }
  function numbersIn(text) {
    var m = String(text || '').match(/-?\d+(?:[.,]\d+)?/g) || [];
    return m.map(function (s) { return parseFloat(String(s).replace(',', '.')); }).filter(function (n) { return isFinite(n); });
  }
  function numberKnown(n, set) {
    if (n >= 0 && n <= 31 && Number.isInteger(n)) return true;   // day / month numbers in dates
    var cands = [n, Math.round(n), Math.round(n * 10) / 10, Math.round(n * 100) / 100];
    for (var i = 0; i < cands.length; i++) {
      if (set[String(cands[i])] || set[String(cands[i]).replace(/\.0+$/, '')]) return true;
    }
    return false;
  }

  /* ---------- prompt + result ---------- */
  function messages(extract) {
    var system = [
      'أنت مراجع مصاريف دقيق. بتشتغل على ملخص محسوب من ملف مصاريف، مش على الملف نفسه.',
      'بترد بالمصري، باختصار، من غير مبالغة ومن غير تخمين.',
      'قواعد صارمة:',
      '1) استخدم الأرقام اللي في الملخص بس. ممنوع تحسب نسب أو إجماليات أو فروق جديدة.',
      '2) أي رقم تكتبه لازم يكون موجود في الملخص زي ما هو. حط الأرقام اللي استخدمتها في "numbers".',
      '3) لو حاجة ناقصة أو مش واضحة، قول إنها محتاجة تأكيد. متخترعش سبب أو مورد.',
      '4) الملخص مفيهوش أسماء ملفات ولا أسماء موردين ولا أي نص حر — لو محتاج اسم، قول إنه مش متاح.',
      '5) الرد JSON صحيح بس، من غير أي كلام بره الـJSON.'
    ].join('\n');

    var schema = {
      summary: 'جملتين عن شكل المصاريف',
      findings: [
        { type: 'duplicate|outlier|anomaly|trend|note', title: 'عنوان قصير', detail: 'شرح بالأرقام', numbers: [0], severity: 'high|medium|low' }
      ],
      recommendations: ['توصية عملية قصيرة']
    };

    var user = 'الملخص:\n' + JSON.stringify(extract) + '\n\n' +
      'اكتب مراجعة في شكل JSON بالشكل ده بالظبط:\n' + JSON.stringify(schema) + '\n' +
      'حد أقصى 8 بنود في findings و5 توصيات. رتب البنود بالأهم.';

    return [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ];
  }

  function parseResult(text) {
    var t = String(text || '').trim();
    try { return JSON.parse(t); } catch (e) {}
    var s = t.indexOf('{'), e2 = t.lastIndexOf('}');
    if (s !== -1 && e2 > s) {
      var frag = t.slice(s, e2 + 1);
      try { return JSON.parse(frag); } catch (e) {}
      try { return JSON.parse(frag.replace(/,\s*([}\]])/g, '$1')); } catch (e) {}
    }
    throw { code: 'badjson', text: 'رد الموديل مش JSON مفهوم. جرب تاني.' };
  }

  function checkResult(result, extract) {
    var set = whitelist(extract);
    var findings = Array.isArray(result.findings) ? result.findings.slice(0, 8) : [];
    var flagged = 0;
    findings = findings.map(function (f) {
      var cited = Array.isArray(f.numbers) ? f.numbers.filter(function (n) { return typeof n === 'number'; }) : [];
      var inText = numbersIn((f.title || '') + ' ' + (f.detail || ''));
      var bad = [];
      cited.concat(inText).forEach(function (n) {
        if (!numberKnown(n, set) && bad.indexOf(n) === -1) bad.push(n);
      });
      if (bad.length) flagged++;
      return {
        type: f.type || 'note', title: String(f.title || '').slice(0, 160),
        detail: String(f.detail || '').slice(0, 700),
        severity: ['high', 'medium', 'low'].indexOf(f.severity) !== -1 ? f.severity : 'medium',
        numbers: cited, unverified: bad, flagged: bad.length > 0
      };
    });
    var recs = Array.isArray(result.recommendations)
      ? result.recommendations.slice(0, 5).map(function (r) { return String(r).slice(0, 300); }) : [];
    var summaryBad = numbersIn(result.summary || '').filter(function (n) { return !numberKnown(n, set); });
    return {
      summary: String(result.summary || '').slice(0, 600),
      summaryUnverified: summaryBad,
      findings: findings,
      recommendations: recs,
      flagged: flagged
    };
  }

  /* ---------- file entry point ---------- */
  function readFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file) return reject({ code: 'nofile', text: 'مفيش ملف.' });
      if (file.size > MAX_BYTES) return reject({ code: 'toolarge', text: 'الملف أكبر من 5 ميجا. قصّره وجرب تاني.' });
      var name = (file.name || '').toLowerCase();
      var isXlsx = /\.(xlsx|xls|xlsm)$/.test(name);
      var isCsv = /\.(csv|txt|tsv)$/.test(name);
      if (!isXlsx && !isCsv) return reject({ code: 'type', text: 'الملف لازم يكون CSV أو XLSX.' });

      var reader = new FileReader();
      reader.onerror = function () { reject({ code: 'read', text: 'مش قادر أقرا الملف من الجهاز.' }); };
      reader.onload = function () {
        try {
          var matrix;
          if (isXlsx) {
            if (!window.XLSX) throw { code: 'nolib', text: 'قارئ Excel مش محمّل.' };
            var wb = window.XLSX.read(new Uint8Array(reader.result), { type: 'array', cellDates: true });
            var sheet = wb.Sheets[wb.SheetNames[0]];
            matrix = window.XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '', blankrows: false });
          } else {
            var text = typeof reader.result === 'string' ? reader.result : new TextDecoder('utf-8').decode(reader.result);
            matrix = parseCSV(text);
          }
          if (!matrix || !matrix.length) throw { code: 'empty', text: 'الملف فاضي أو مش مقروء.' };
          if (matrix.length > MAX_ROWS + 12) {
            throw { code: 'toomanyrows', text: 'الملف فيه أكتر من ' + MAX_ROWS + ' صف. قسّمه وجرب تاني.' };
          }
          var parsed = mapMatrix(matrix);
          if (!parsed.rows.length) throw { code: 'norows', text: 'مفيش صفوف فيها مبلغ. اتأكد إن عمود المبلغ فيه أرقام.' };
          var extract = buildExtract(parsed, { name: file.name, rowsInFile: matrix.length - Math.max(0, parsed.headerRow) });
          resolve({ extract: extract, parsed: parsed, size: file.size, name: file.name });
        } catch (e) {
          reject(e && e.code ? e : { code: 'parse', text: 'مش قادر أقرا الملف: ' + (e && e.message ? e.message : 'خطأ غير معروف') });
        }
      };
      if (isXlsx) reader.readAsArrayBuffer(file);
      else reader.readAsText(file, 'utf-8');
    });
  }

  window.Expenses = {
    MAX_BYTES: MAX_BYTES,
    MAX_ROWS: MAX_ROWS,
    readFile: readFile,
    parseCSV: parseCSV,
    toNumber: toNumber,
    toDate: toDate,
    messages: messages,
    parseResult: parseResult,
    checkResult: checkResult,
    buildExtract: buildExtract
  };
})();
