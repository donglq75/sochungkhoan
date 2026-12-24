const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

class Range {
  constructor(sheet,row,col,rows=1,cols=1){Object.assign(this,{sheet,row,col,rows,cols});}
  getValues(){return Array.from({length:this.rows},(_,ri)=>Array.from({length:this.cols},(_,ci)=>this.sheet.values.get((this.row+ri)+','+(this.col+ci))??''));}
  getDisplayValues(){return this.getValues().map(r=>r.map(v=>String(v)));}
  getFormulas(){return Array.from({length:this.rows},(_,ri)=>Array.from({length:this.cols},(_,ci)=>this.sheet.formulas.get((this.row+ri)+','+(this.col+ci))||''));}
  setValues(data){data.forEach((r,ri)=>r.forEach((v,ci)=>this.setValue(v,ri,ci)));return this;}
  setValue(value,ri=0,ci=0){const key=(this.row+ri)+','+(this.col+ci);if(this.sheet.failCell===key){this.sheet.failCell=null;throw new Error('simulated write interruption');}this.sheet.values.set(key,value);this.sheet.formulas.delete((this.row+ri)+','+(this.col+ci));return this;}
  getFormula(){return this.sheet.formulas.get(this.row+','+this.col)||'';}
  setFormula(formula){this.sheet.formulas.set(this.row+','+this.col,formula);this.sheet.values.set(this.row+','+this.col,'');return this;}
  clearContent(){for(let r=0;r<this.rows;r++)for(let c=0;c<this.cols;c++){this.sheet.values.delete((this.row+r)+','+(this.col+c));this.sheet.formulas.delete((this.row+r)+','+(this.col+c));}return this;}
}
class Sheet {
  constructor(name,max=120){this.name=name;this.max=max;this.values=new Map();this.formulas=new Map();this.hidden=false;}
  getLastRow(){let last=0;for(const key of this.values.keys()){const row=Number(key.split(',')[0]);if(this.values.get(key)!==''&&this.values.get(key)!==null)last=Math.max(last,row);}return last;}
  getMaxRows(){return this.max;}
  insertRowsAfter(after,count){this.max+=count;}
  getRange(row,col,rows=1,cols=1){return new Range(this,row,col,rows,cols);}
  hideSheet(){this.hidden=true;}
  showSheet(){this.hidden=false;}
  isSheetHidden(){return this.hidden;}
  getName(){return this.name;}
  setName(n){if(this.book){this.book.sheets.delete(this.name);this.book.sheets.set(n,this);}this.name=n;return this;}
  copyTo(book){const copy=new Sheet('Copy',this.max);copy.values=new Map(this.values);copy.formulas=new Map(this.formulas);copy.book=book;book.sheets.set(copy.name,copy);return copy;}
}
class Book {
  constructor(){this.sheets=new Map([['PC1',new Sheet('PC1')],['SSI. V2',new Sheet('SSI. V2')],['SSI',new Sheet('SSI')],['VND',new Sheet('VND')],['Dash board',new Sheet('Dash board')]]);this.sheets.get('SSI').hidden=true;this.sheets.get('VND').hidden=true;this.sheets.get('PC1').getRange(2,2).setFormula('=SUM(B4:B4)');this.sheets.get('PC1').getRange(2,4).setFormula('=SUM(D4:D4)');this.sheets.get('Dash board').getRange(3,2).setFormula('=SUM(B9:B9)');}
  getSheetByName(name){return this.sheets.get(name)||null;}
  getSheets(){return [...this.sheets.values()];}
  insertSheet(name){const sh=new Sheet(name);this.sheets.set(name,sh);return sh;}
}
const book=new Book(), context={console,Map,Set,Date,Math,Number,String,Array,JSON,Error,
  LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
  SpreadsheetApp:{openById:()=>book},
  ContentService:{MimeType:{JSON:'application/json'},createTextOutput:s=>({text:s,setMimeType(){return this;}})}
};
vm.runInNewContext(fs.readFileSync('scripts/Code.gs','utf8').replace('CHANGE_ME_TO_A_LONG_RANDOM_TOKEN','TEST_TOKEN'),context);

const prefilled = new Sheet('prefilled');
for (let row=4; row<=71; row++) {
  prefilled.getRange(row,4).setFormula('=B'+row+'*C'+row);
  prefilled.values.set(row+',4',0);
  prefilled.getRange(row,7).setFormula('=E'+row+'*F'+row);
  prefilled.values.set(row+',7',0);
}
prefilled.getRange(50,1).setValue('2026-10-01');
prefilled.getRange(50,2).setValue(7);
assert.equal(context.lastDataRow_(prefilled,4,[1,2,3,5,6,7,9]),50,
  'formula-only rows must not be treated as transactions');
assert.equal(context.nextDataRow_(prefilled,4,[1,2,3,5,6,7,9],new Map(),'prefilled'),51,
  'new transaction should follow last row with entered data, not formula fill-down');
prefilled.getRange(53,7).setValue(125);
assert.equal(context.nextDataRow_(prefilled,4,[1,2,3,5,6,7,9],new Map(),'prefilled'),54,
  'constant cash dividend in column G must count as entered data');
function post(payload){return JSON.parse(context.doPost({postData:{contents:JSON.stringify({token:'TEST_TOKEN',...payload})}}).text);}

// Retroactive VPS fee/tax update must change historical buy/sell formulas,
// while preserving dividend cash entries and transaction quantities/prices.
const feeSheet = new Sheet('FEE');
book.sheets.set('FEE',feeSheet);
feeSheet.getRange(4,1).setValue(new Date(2026,0,5));
feeSheet.getRange(4,2).setValue(100);
feeSheet.getRange(4,3).setValue(20);
feeSheet.getRange(5,1).setValue(new Date(2026,0,6));
feeSheet.getRange(5,5).setValue(40);
feeSheet.getRange(5,6).setValue(22);
feeSheet.getRange(6,1).setValue(new Date(2026,0,7));
feeSheet.getRange(6,7).setValue(5);
feeSheet.getRange(6,9).setValue('ct bằng tiền');
let r=post({retroactiveFees:true,feeRate:0.2,sellTax:0.1});
assert.equal(r.ok,true);
assert.equal(r.retroactiveFees,true);
assert.equal(r.buyRows,1);
assert.equal(r.sellRows,1);
assert.equal(feeSheet.getRange(4,4).getFormula(),'','gross buy amount formula must not be replaced by a net amount');
assert.equal(feeSheet.getRange(5,7).getValues()[0][0],'','gross sale amount must remain untouched');
assert.equal(feeSheet.getRange(5,8).getFormula(),'=((SUM($B$4:B5)-SUM($E$4:E5))*F5+SUM($G$4:G5)-SUM($D$4:D5)-SUMPRODUCT($B$4:B5,$C$4:C5)*0.2%-SUMPRODUCT($E$4:E5,$F$4:F5)*0.30000000000000004%)*1000');
assert.equal(feeSheet.getRange(6,7).getValues()[0][0],5,'cash dividend must not be overwritten');
assert.equal(feeSheet.getRange(4,2).getValues()[0][0],100,'buy quantity must remain unchanged');
assert.equal(feeSheet.getRange(5,6).getValues()[0][0],22,'sell price must remain unchanged');
r=post({retroactiveFees:true,feeRate:0.15,sellTax:0.1});
assert.equal(r.ok,false,'unexpected fee schedule must be rejected');

r=post({baseline:true,events:[
  {id:'old-buy',kind:'buy',ticker:'PC1',date:'2025-01-01',qty:4,price:12},
  {id:'legacy-stock-dividend',kind:'buy',ticker:'SSI',date:'2025-01-02',qty:2,price:0}
]});
assert.equal(r.ok,true);assert.equal(r.added,0);assert.equal(r.skipped,2);assert.equal(r.errors.length,0);
assert.equal(book.getSheetByName('PC1').getRange(4,1).getValues()[0][0],'','baseline wrote old stock data');
assert.equal(book.getSheetByName('SSI. V2').getRange(4,1).getValues()[0][0],'','baseline wrote legacy stock dividend');
r=post({baseline:true,events:[{id:'old-buy',kind:'buy',ticker:'PC1',date:'2025-01-01',qty:4,price:12}]});
assert.equal(r.skipped,1,'baseline retry must remain idempotent');

r=post({events:[{id:'new-pc1',kind:'buy',ticker:'PC1',date:'2026-10-31',qty:2,price:30}]});
assert.equal(r.added,1);assert.equal(book.getSheetByName('PC1').getRange(4,2).getValues()[0][0],2);
assert.equal(book.getSheetByName('PC1').getRange(4,4).getFormula(),'=B4*C4');
assert.equal(book.getSheetByName('PC1').getRange(2,4).getFormula(),'=SUM(D4:D4)','existing P/L totals formula changed');
r=post({events:[{id:'new-pc1',kind:'buy',ticker:'PC1',date:'2026-10-31',qty:2,price:30}]});
assert.equal(r.added,0);assert.equal(r.skipped,1);assert.equal(book.getSheetByName('PC1').getRange(4,2).getValues()[0][0],2);
book.getSheetByName('PC1').failCell='5,1';
r=post({events:[{id:'interrupted',kind:'buy',ticker:'PC1',date:'2026-10-31',qty:5,price:31},{id:'after-pending',kind:'buy',ticker:'PC1',date:'2026-10-31',qty:6,price:32}]});
assert.equal(r.added,1);assert.equal(r.errors.length,1);
assert.equal(book.getSheetByName('PC1').getRange(5,2).getValues()[0][0],'');
assert.equal(book.getSheetByName('PC1').getRange(6,2).getValues()[0][0],6,'pending reservation reused by later event');
r=post({events:[{id:'interrupted',kind:'buy',ticker:'PC1',date:'2026-10-31',qty:5,price:31}]});
assert.equal(r.added,1);assert.equal(book.getSheetByName('PC1').getRange(5,2).getValues()[0][0],5);
assert.equal(book.getSheetByName('PC1').getRange(6,2).getValues()[0][0],6);

r=post({events:[{id:'new-ssi',kind:'buy',ticker:'SSI',date:'2026-10-31',qty:3,price:21}]});
assert.equal(r.added,1);assert.equal(book.getSheetByName('SSI. V2').getRange(4,2).getValues()[0][0],3);
assert.equal(book.getSheetByName('SSI').getRange(4,2).getValues()[0][0],'');

r=post({events:[{id:'old-cash',kind:'deposit',date:'2026-04-09',amount:1000}]});
assert.equal(r.added,0);assert.equal(r.errors.length,1);
r=post({events:[{id:'new-cash',kind:'withdraw',date:'2026-04-10',amount:500}]});
assert.equal(r.added,1);assert.equal(book.getSheetByName('Dash board').getRange(9,3).getValues()[0][0],500);
r=post({events:[{id:'bad-ticker',kind:'buy',ticker:'A',date:'2026-10-31',qty:1,price:1}]});
assert.equal(r.errors.length,1);assert.equal(book.getSheetByName('PC1').getRange(7,2).getValues()[0][0],'');


r=post({events:[{id:'vnd-buy-1',kind:'buy',ticker:'VND',date:'2026-10-31',qty:100,price:20}]});
assert.equal(r.added,1,'new ticker should create its first tab');
assert.ok(book.getSheetByName('VND'),'VND tab was not created');
assert.equal(book.getSheetByName('VND').getRange(4,2).getValues()[0][0],100);
r=post({events:[{id:'vnd-sell-all',kind:'sell',ticker:'VND',date:'2026-11-01',qty:100,price:21}]});
assert.equal(r.added,1,'sell-out should be recorded');
assert.equal(book.getSheetByName('VND').isSheetHidden(),true,'sold-out cycle should be hidden');
r=post({events:[{id:'vnd-buy-again',kind:'buy',ticker:'VND',date:'2026-11-02',qty:50,price:22}]});
assert.equal(r.added,1,'repurchase should create next cycle');
assert.ok(book.getSheetByName('VND.V2'),'VND.V2 tab was not created');
assert.equal(book.getSheetByName('VND.V2').getRange(4,2).getValues()[0][0],50);
assert.equal(book.getSheetByName('VND').isSheetHidden(),true,'old cycle must remain hidden');
r=post({events:[{id:'vnd-sell-too-many',kind:'sell',ticker:'VND',date:'2026-11-02',qty:51,price:22}]});
assert.equal(r.errors.length,1,'overselling current cycle should be rejected');
assert.equal(book.getSheetByName('VND.V2').isSheetHidden(),false);


// A completely new ticker must clone the PC1 layout/formulas and start a clean cycle.
r=post({events:[{id:'dgc-buy-1',kind:'buy',ticker:'DGC',date:'2026-11-02',qty:40,price:75}]});
assert.equal(r.added,1,'unknown ticker should create a tab from the template');
assert.ok(book.getSheetByName('DGC'),'new DGC tab was not created');
assert.equal(book.getSheetByName('DGC').getRange(4,2).getValues()[0][0],40);
assert.equal(book.getSheetByName('DGC').getRange(4,4).getFormula(),'=B4*C4','new tab must retain row formulas');
assert.equal(book.getSheetByName('DGC').getRange(2,4).getFormula(),'=SUM(D4:D4)','new tab must retain summary formulas');
r=post({events:[{id:'dgc-sell-all',kind:'sell',ticker:'DGC',date:'2026-11-02',qty:40,price:76}]});
assert.equal(r.added,1);
assert.equal(book.getSheetByName('DGC').isSheetHidden(),true);
r=post({events:[{id:'dgc-buy-again',kind:'buy',ticker:'DGC',date:'2026-11-02',qty:10,price:77}]});
assert.equal(r.added,1);
assert.ok(book.getSheetByName('DGC.V2'),'repurchase must create DGC.V2');
assert.equal(book.getSheetByName('DGC.V2').getRange(4,2).getValues()[0][0],10);
assert.equal(book.getSheetByName('DGC').isSheetHidden(),true);

// Regression: a closed historical tab must not be reused merely because it
// has become visible again (for example, after a manual visibility change).
r=post({events:[{id:'fpt-buy-1',kind:'buy',ticker:'FPT',date:'2026-11-02',qty:100,price:80}]});
assert.equal(r.added,1);
assert.ok(book.getSheetByName('FPT'));
r=post({events:[{id:'fpt-sell-all',kind:'sell',ticker:'FPT',date:'2026-11-02',qty:100,price:81}]});
assert.equal(r.added,1);
assert.equal(book.getSheetByName('FPT').isSheetHidden(),true);
book.getSheetByName('FPT').showSheet(); // simulate an old zero-balance tab being visible
r=post({events:[{id:'fpt-buy-again',kind:'buy',ticker:'FPT',date:'2026-11-03',qty:50,price:82}]});
assert.equal(r.added,1);
assert.ok(book.getSheetByName('FPT.V2'),'visible zero-balance history must not be reused');
assert.equal(book.getSheetByName('FPT.V2').getRange(4,2).getValues()[0][0],50);
assert.equal(book.getSheetByName('FPT').getRange(4,2).getValues()[0][0],100,'old cycle history must remain unchanged');

console.log('Apps Script sync tests passed (baseline, retries, multi-ticker cycles, hide-on-zero, repurchase versioning, oversell guard, cash cutoff, formula preservation).');
