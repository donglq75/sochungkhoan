const SPREADSHEET_ID = '1HjOSX7PgHFJ3FgrWuoqGSue-TMEkJa3EuOsJUFlwvQI';
const SYNC_TOKEN = 'CHANGE_ME_TO_A_LONG_RANDOM_TOKEN';
const CASH_START_DATE = '2026-04-10';
const STOCK_TEMPLATE = 'PC1';

function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) return json_({ok:false, message:'Đang có một lượt đồng bộ khác. Thử lại sau.'});
  try {
    const payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!SYNC_TOKEN || SYNC_TOKEN.indexOf('CHANGE_ME') === 0 || payload.token !== SYNC_TOKEN)
      return json_({ok:false, message:'Mã bảo mật không đúng hoặc chưa được cấu hình.'});
    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    if (payload.retroactiveFees === true) {
      const feeRate = Number(payload.feeRate);
      const sellTax = Number(payload.sellTax);
      if (feeRate !== 0.2 || sellTax !== 0.1)
        throw new Error('Mức phí/thuế không hợp lệ; chỉ chấp nhận cấu hình VPS Online 0,20% + 0,10%.');
      const result = applyRetroactiveVpsFees_(ss, feeRate, sellTax);
      return json_({ok:true, retroactiveFees:true, sheetsUpdated:result.sheetsUpdated,
        buyRows:result.buyRows, sellRows:result.sellRows});
    }
    const log = getLog_(ss);
    const known = readKnownEvents_(log), reservedRows = new Map();
    known.forEach(v => { if (v.status === 'pending' && v.sheet) reservedRows.set(v.sheet, Math.max(reservedRows.get(v.sheet) || 0, v.row || 0)); });
    const events = Array.isArray(payload.events) ? payload.events : [];
    const quotes = Array.isArray(payload.quotes) ? payload.quotes : [];
    const baseline = payload.baseline === true;
    let added = 0, skipped = 0;
    const errors = [];

    events.forEach(ev => {
      try {
        if (!ev || !ev.id || !ev.kind) throw new Error('Sự kiện thiếu mã hoặc loại giao dịch');
        const id = String(ev.id);
        const prior = known.get(id);

        // Baseline is strictly read-only for portfolio sheets. It only records
        // event IDs that already exist in the app; it must never write a row.
        if (baseline) {
          if (prior) {
            if (prior.status === 'pending') {
              errors.push('Sự kiện ' + id + ' đang pending; cần kiểm tra thủ công trước khi tạo mốc ban đầu.');
            } else {
              skipped++;
            }
            return;
          }
          const logRow = appendLog_(log, id, ev, 'baseline', '', '');
          known.set(id, {status:'baseline', row:logRow, logRow:logRow});
          skipped++;
          return;
        }

        if (prior && prior.status !== 'pending') { skipped++; return; }
        const plan = buildPlan_(ss, ev, prior, reservedRows);
        reservedRows.set(plan.sheet, Math.max(reservedRows.get(plan.sheet) || 0, plan.row));

        let logRow;
        if (prior) logRow = prior.logRow;
        else {
          logRow = appendLog_(log, id, ev, 'pending', plan.sheet, plan.row);
          known.set(id, {status:'pending', sheet:plan.sheet, row:plan.row, logRow:logRow});
        }
        writePlan_(ss, plan);
        if (plan.kind === 'stock' && plan.kindEvent === 'sell') {
          const closed = ss.getSheetByName(plan.sheet);
          if (closed && remainingShares_(closed) === 0) closed.hideSheet();
        }
        log.getRange(logRow,6,1,3).setValues([['done',plan.sheet,plan.row]]);
        known.set(id, {status:'done', sheet:plan.sheet, row:plan.row, logRow:logRow});
        added++;
      } catch (err) {
        errors.push((ev && ev.ticker ? ev.ticker + ': ' : '') + (err.message || String(err)));
      }
    });
    let priceUpdated = 0;
    const priceErrors = [];
    quotes.forEach(q => {
      try {
        const ticker = sheetTicker_(q && q.ticker);
        const price = Number(q && q.price || 0);
        if (!(price > 0) || !isFinite(price)) throw new Error('Giá không hợp lệ');
        const matches = ss.getSheets().map(sh => ({sh, version:sheetVersion_(sh.getName(), ticker)}))
          .filter(x => x.version > 0)
          .sort((a,b) => b.version-a.version);
        const active = matches.find(x => !x.sh.isSheetHidden() && remainingShares_(x.sh) > 0);
        if (!active) throw new Error('Không tìm thấy chu kỳ đang nắm giữ ' + ticker);
        active.sh.getRange('F3').setValue(price);
        priceUpdated++;
      } catch (err) {
        priceErrors.push((q && q.ticker ? q.ticker + ': ' : '') + (err.message || String(err)));
      }
    });
    return json_({ok:true, baseline:baseline, added:added, skipped:skipped, errors:errors,
      priceUpdate:payload.priceUpdate === true, priceUpdated:priceUpdated, priceErrors:priceErrors});
  } catch (err) {
    return json_({ok:false, message:err.message || String(err)});
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return json_({ok:true, message:'SoChungKhoan sync endpoint is ready.'});
}

// Recalculate historical P/L formulas in-place. Keep D/G gross values intact:
// G2/E2 is also used by the workbook as average execution price. Fees and tax
// are deducted only in H (P/L), leaving quantities, prices, dividends and
// gross turnover formulas unchanged.
function applyRetroactiveVpsFees_(ss, feeRate, sellTax) {
  let sheetsUpdated = 0, buyRows = 0, sellRows = 0;
  ss.getSheets().forEach(sh => {
    const normalized = sh.getName().toUpperCase().replace(/\s+/g,'');
    if (!/^[A-Z0-9]{3,5}(?:\.V\d+)?$/.test(normalized)) return;
    const last = lastDataRow_(sh,4,[1,2,3,5,6,7,9]);
    if (last < 4) return;
    let changed = false;
    for (let row=4; row<=last; row++) {
      const v = sh.getRange(row,1,1,9).getValues()[0];
      const qtyBuy = Number(v[1] || 0), priceBuy = Number(v[2] || 0);
      const qtySell = Number(v[4] || 0), priceSell = Number(v[5] || 0);
      if (qtyBuy > 0 && priceBuy >= 0) buyRows++;
      if (qtySell > 0 && priceSell > 0) {
        sh.getRange(row,8).setFormula(
          '=((SUM($B$4:B'+row+')-SUM($E$4:E'+row+'))*F'+row+
          '+SUM($G$4:G'+row+')-SUM($D$4:D'+row+')'+
          '-SUMPRODUCT($B$4:B'+row+',$C$4:C'+row+')*'+feeRate+'%'+
          '-SUMPRODUCT($E$4:E'+row+',$F$4:F'+row+')*'+Number((feeRate+sellTax).toFixed(6))+'%)*1000'
        );
        sellRows++; changed = true;
      }
    }
    if (changed) sheetsUpdated++;
  });
  return {sheetsUpdated,buyRows,sellRows};
}

function getLog_(ss) {
  let sh = ss.getSheetByName('_AppSync');
  if (!sh) {
    sh = ss.insertSheet('_AppSync');
    sh.getRange(1,1,1,8).setValues([['event_id','synced_at','kind','ticker','date','status','target_sheet','target_row']]);
    sh.hideSheet();
  } else {
    sh.getRange(1,1,1,8).setValues([['event_id','synced_at','kind','ticker','date','status','target_sheet','target_row']]);
  }
  return sh;
}

function readKnownEvents_(log) {
  const last = log.getLastRow(), known = new Map();
  if (last <= 1) return known;
  log.getRange(2,1,last-1,8).getValues().forEach((r,i) => {
    if (r[0]) known.set(String(r[0]), {
      status: String(r[5] || 'done'),
      sheet: String(r[6] || ''),
      row: Number(r[7] || 0),
      logRow: i + 2
    });
  });
  return known;
}

function appendLog_(log, id, ev, status, sheet, row) {
  const target = log.getLastRow() + 1;
  if (target > log.getMaxRows()) log.insertRowsAfter(log.getMaxRows(), target - log.getMaxRows());
  log.getRange(target,1,1,8).setValues([[
    id, new Date(), ev.kind, ev.ticker || '', ev.date || '', status, sheet || '', row || ''
  ]]);
  return target;
}

function buildPlan_(ss, ev, prior, reservedRows) {
  const kinds = ['buy','sell','div','bonus','deposit','withdraw'];
  if (!kinds.includes(ev.kind)) throw new Error('Loại sự kiện không hỗ trợ: ' + ev.kind);
  const date = parseDate_(ev.date);
  if (ev.kind === 'deposit' || ev.kind === 'withdraw') {
    if (String(ev.date) < CASH_START_DATE) throw new Error('Chỉ nhận nạp/rút từ ngày 10/04/2026');
    const sh = ss.getSheetByName('Dash board');
    if (!sh) throw new Error('Không tìm thấy sheet Dash board');
    const sheet = 'Dash board';
    if (prior && prior.sheet && prior.sheet !== sheet) throw new Error('Không khớp đích retry');
    const row = prior && prior.status === 'pending' ? prior.row : nextDataRow_(sh,9,[1,2,3,4],reservedRows,sheet);
    const amount = Number(ev.amount || 0);
    if (!(amount > 0)) throw new Error('Số tiền nạp/rút phải lớn hơn 0');
    return {kind:'cash',sheet,row,date,kindEvent:ev.kind,amount};
  }

  const ticker = sheetTicker_(ev.ticker);
  const sh = prior && prior.status === 'pending'
    ? ss.getSheetByName(prior.sheet)
    : resolveActiveStockSheet_(ss, ticker);
  if (!sh) throw new Error('Không tìm thấy sheet đích cho mã ' + ticker);
  if (prior && prior.sheet && prior.sheet !== sh.getName()) throw new Error('Không khớp đích retry');
  const row = prior && prior.status === 'pending' ? prior.row : nextDataRow_(sh,4,[1,2,3,5,6,7,9],reservedRows,sh.getName());
  const qty = Number(ev.qty || 0), price = Number(ev.price || 0), updates = [];
  updates.push({col:1,value:date});
  if (ev.kind === 'buy') {
    if (!(qty > 0) || !(price > 0)) throw new Error('Lệnh mua thiếu số lượng hoặc giá');
    updates.push({col:2,value:qty},{col:3,value:price},{col:4,formula:'=B'+row+'*C'+row});
  } else if (ev.kind === 'sell') {
    if (!(qty > 0) || !(price > 0)) throw new Error('Lệnh bán thiếu số lượng hoặc giá');
    updates.push({col:5,value:qty},{col:6,value:price},{col:7,formula:'=E'+row+'*F'+row},
      {col:8,formula:'=((SUM($B$4:B'+row+')-SUM($E$4:E'+row+'))*F'+row+'+SUM($G$4:G'+row+')-SUM($D$4:D'+row+'))*1000'});
  } else if (ev.kind === 'div') {
    if (!(price > 0)) throw new Error('Cổ tức tiền phải lớn hơn 0');
    updates.push({col:7,value:price},{col:9,value:'ct bằng tiền'});
  } else {
    if (!(qty > 0)) throw new Error('Số cổ phiếu thưởng phải lớn hơn 0');
    updates.push({col:2,value:qty},{col:3,value:0},{col:4,formula:'=B'+row+'*C'+row},{col:9,value:'CP thưởng'});
  }
  const heldBefore = remainingShares_(sh, prior && prior.status === 'pending' ? prior.row : 0);
  if (ev.kind === 'sell' && heldBefore < qty) throw new Error('Số lượng bán lớn hơn số cổ phiếu đang nắm giữ trong chu kỳ này.');
  return {kind:'stock',sheet:sh.getName(),row,date,kindEvent:ev.kind,updates};
}

function sheetTicker_(value) {
  const ticker = String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g,'');
  if (!/^[A-Z0-9]{3,5}$/.test(ticker)) throw new Error('Mã chứng khoán phải gồm 3–5 chữ/số.');
  return ticker;
}

function sheetVersion_(name, ticker) {
  const n = String(name || '').trim().toUpperCase().replace(/\s+/g,'');
  const m = n.match(/\.V(\d+)$/);
  const base = n.replace(/\.V\d+$/,'').replace(/[^A-Z0-9]/g,'');
  return base === ticker ? (m ? Number(m[1]) : 1) : 0;
}

function resolveActiveStockSheet_(ss, ticker) {
  const matches = ss.getSheets().map(sh => ({sh,version:sheetVersion_(sh.getName(),ticker)})).filter(x => x.version > 0);
  matches.sort((a,b) => b.version-a.version);
  // A visible tab is not necessarily an open cycle: visibility can be changed
  // manually or restored by Sheets. Reuse only a visible tab that still holds
  // shares. A zero-balance tab is historical even if it is currently visible.
  const active = matches.find(x => !x.sh.isSheetHidden() && remainingShares_(x.sh) > 0);
  if (active) return active.sh;
  if (matches.length && lastDataRow_(matches[0].sh,4,[1,2,3,5,6,7,9]) < 4) {
    matches[0].sh.showSheet();
    return matches[0].sh;
  }
  const nextVersion = matches.length ? matches[0].version + 1 : 1;
  const name = nextVersion === 1 ? ticker : ticker + '.V' + nextVersion;
  const template = ss.getSheetByName(STOCK_TEMPLATE);
  if (!template) throw new Error('Không tìm thấy tab mẫu ' + STOCK_TEMPLATE);
  const copy = template.copyTo(ss);
  copy.setName(name);
  copy.showSheet();
  clearTemplateTransactions_(copy);
  return copy;
}

function clearTemplateTransactions_(sh) {
  const max = sh.getMaxRows();
  if (max >= 4) sh.getRange(4,1,max-3,9).clearContent();
}

function remainingShares_(sh, excludeRow) {
  const last = lastDataRow_(sh,4,[1,2,3,5,6,7,9]);
  if (last < 4) return 0;
  const rows = sh.getRange(4,1,last-3,7).getValues();
  return rows.reduce((sum,r,i) => sum + (4+i === Number(excludeRow) ? 0 : Number(r[1]||0) - Number(r[4]||0)),0);
}

function writePlan_(ss, plan) {
  const sh = ss.getSheetByName(plan.sheet);
  if (!sh) throw new Error('Không tìm thấy sheet đích "' + plan.sheet + '"');
  if (plan.row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), plan.row - sh.getMaxRows());
  if (plan.kind === 'stock') {
    plan.updates.forEach(u => {
      const cell = sh.getRange(plan.row,u.col);
      if (u.formula) cell.setFormula(u.formula); else cell.setValue(u.value);
    });
  } else {
    sh.getRange(plan.row,1,1,4).setValues([[
      plan.date, plan.kindEvent === 'deposit' ? plan.amount : '',
      plan.kindEvent === 'withdraw' ? plan.amount : '', 'App'
    ]]);
  }
}

// Summary formulas belong to the workbook and are intentionally never edited by sync.

function nextDataRow_(sh, first, columns, reservedRows, sheetName) {
  return Math.max(lastDataRow_(sh,first,columns) + 1, (reservedRows.get(sheetName) || 0) + 1);
}

function lastDataRow_(sh, first, columns) {
  const max = sh.getMaxRows();
  const width = Math.max.apply(null, columns);
  const range = sh.getRange(first,1,max-first+1,width);
  const vals = range.getValues();
  const formulas = range.getFormulas();
  let last = first - 1;
  vals.forEach((r,i) => {
    if (columns.some(c => !formulas[i][c-1] && r[c-1] !== '' && r[c-1] !== null))
      last = first + i;
  });
  return last;
}

function parseDate_(value) {
  const s = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error('Ngày giao dịch không hợp lệ');
  const [y,m,d] = s.split('-').map(Number), check = new Date(Date.UTC(y,m-1,d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m-1 || check.getUTCDate() !== d)
    throw new Error('Ngày giao dịch không hợp lệ');
  return new Date(y,m-1,d);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
