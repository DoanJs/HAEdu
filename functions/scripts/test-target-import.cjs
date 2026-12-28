/* Run: node functions/scripts/test-target-import.cjs from project root. */
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const Module = require('node:module');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');
const bank = path.join(root, 'client/src/features/targetBank');

// Transpile isolated TS modules using the project's existing TypeScript dependency.
// Prefer the actual installed ExcelJS package; fall back to the supplied Vite optimized cache.
let excel;
try { excel = require(require.resolve('exceljs', { paths: [path.join(root, 'client')] })); }
catch { excel = require(path.join(root, 'client/node_modules/.vite/deps/exceljs.js')); }
const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file);
  const source = fs.readFileSync(file, 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
  }, reportDiagnostics: true, fileName: file });
  assert.equal(compiled.diagnostics?.length ?? 0, 0, file);
  const mod = new Module(file, module);
  mod.filename = file;
  mod.paths = Module._nodeModulePaths(path.dirname(file));
  const originalRequire = mod.require.bind(mod);
  mod.require = name => {
    if (name === 'exceljs') return excel;
    if (name.startsWith('.') && fs.existsSync(path.resolve(path.dirname(file), name + '.ts')))
      return load(path.resolve(path.dirname(file), name + '.ts'));
    return originalRequire(name);
  };
  mod._compile(compiled.outputText, file);
  cache.set(file, mod.exports);
  return mod.exports;
}
const { previewTargets, buildImportBatches, duplicateKey } = load(path.join(bank, 'targetTransferModel.ts'));
const { readTargetsExcel, downloadTargetsExcel } = load(path.join(bank, 'targetTransferExcel.ts'));
const { validateTargetImport, planTargetImport, targetImportKey, TARGET_IMPORT_MAX_BYTES } = load(path.join(root, 'functions/src/targetImportValidation.ts'));
const { teachingMethodPatch } = load(path.join(root, 'functions/src/targetTeachingMethod.ts'));
const Workbook = excel.Workbook ?? excel.default.Workbook;

const fields = [
  { id: 'language-understanding', name: 'Ngôn ngữ hiểu', status: 'active', order: 1 },
  { id: 'cognition', name: 'Nhận thức', status: 'active', order: 2 },
  { id: 'old', name: 'Lưu', status: 'archived', order: 3 },
];
const original = { id: 'existing', fieldId: fields[0].id, level: 1, content: 'Con hiểu yêu cầu', strategy: 'Không thay đổi', teachingMethod:'Cách dạy cũ phải giữ nguyên', status: 'archived' };
const row = (extra = {}) => ({ row: 2, fieldId: fields[0].id, fieldName: '', level: '1', content: 'Mục tiêu mới', strategy: '', status: '', ...extra });
async function asFile(rows, v3 = false) {
  const w = new Workbook(), s = w.addWorksheet('Mục tiêu');
  s.addRow(['fieldId', 'fieldName', 'level', 'content', 'strategy', ...(v3 ? ['teachingMethod'] : []), 'status']);
  for (const r of rows) s.addRow(r);
  return new File([await w.xlsx.writeBuffer()], 'test.xlsx');
}

(async () => {
  const preview = previewTargets([
    row({content:'  CON HIỂU\nYÊU CẦU  '}),
    row({row:3, content:'Mục tiêu mới'}),
    row({row:4, content:'  mục tiêu   mới  ', strategy:'khác'}),
    row({row:5, fieldId:'', fieldName:'Nhận thức'}),
    row({row:6, fieldId:'bad'}),
    row({row:7, fieldId:'old'}),
    row({row:8, level:'1.5'}),
    row({row:9, level:'0'}),
    row({row:10, content:' '}),
    row({row:11, status:'archived'}),
    row({row:12, strategy:'a'.repeat(8001)}),
    row({row:13, content:'a'.repeat(4001)}),
    row({row:14, level:'99'}),
    row({row:15, status:'invalid'}),
    row({row:16,teachingMethod:'a'.repeat(8001)}),
  ], fields, [original]);
  assert.deepEqual(preview.map(x=>x.state), ['duplicate','ready','duplicate','ready','error','error','error','error','error','archived','error','error','ready','error','error']);
  assert.equal(preview[3].target.fieldId, 'cognition');
  assert.notEqual(duplicateKey('x',1,'ma'), duplicateKey('x',1,'má'));
  assert.equal(targetImportKey(1,'  ĐẸP\nQUÁ '), targetImportKey(1,'đẹp quá'));

  assert.throws(()=>validateTargetImport({fieldId:'../bad', rows:[{level:1,content:'ok',strategy:''}]}));
  assert.throws(()=>validateTargetImport({fieldId:'good', rows:Array(101).fill({level:1,content:'ok',strategy:''})}));
  for (const value of [{level:0,content:'ok',strategy:''},{level:'1',content:'ok',strategy:''},{level:1,content:'',strategy:''},{level:1,content:'ok',strategy:123}]) {
    assert.throws(()=>validateTargetImport({fieldId:'good',rows:[value]}));
  }
  const valid=validateTargetImport({fieldId:'good',rows:[{level:1,content:'  ok  ',strategy:'  use ',status:'archived',createdBy:'fake'}]});
  assert.deepEqual(valid.rows,[{level:1,content:'ok',strategy:'use'}]); // V2 clients stay compatible
  assert.deepEqual(teachingMethodPatch(undefined), {}); // old client edits never overwrite
  assert.deepEqual(teachingMethodPatch('  '), {teachingMethod:''}); // explicit clear
  assert.deepEqual(teachingMethodPatch('  Cách dạy mới\nBước 2 '), {teachingMethod:'Cách dạy mới\nBước 2'});
  for (const bad of [null,123,{},'x'.repeat(8001)]) assert.throws(()=>teachingMethodPatch(bad));
  assert.throws(()=>validateTargetImport({fieldId:'good',rows:[{level:1,content:'ok',strategy:'',teachingMethod:123}]}));
  const withMethod = validateTargetImport({fieldId:'good',rows:[{level:1,content:'ok',strategy:'',teachingMethod:' Cách dạy '}]});
  assert.equal(withMethod.rows[0].teachingMethod, 'Cách dạy');
  const existingDoc = { teachingMethod:'Giữ cách dạy hiện có', content:'Mục tiêu cũ' };
  assert.equal({...existingDoc,...teachingMethodPatch(undefined)}.teachingMethod,existingDoc.teachingMethod);
  const legacy = await readTargetsExcel(await asFile([[fields[0].id,'',1,'Mục tiêu Excel V2','Chiến lược','active']]));
  assert.equal(legacy[0].teachingMethod,'');
  assert.equal(previewTargets(legacy,fields,[original])[0].target.teachingMethod,'');

  const inputRows = Array.from({length:2000},(_,i)=>[
    fields[i%2].id, '', i%10+1, `Mục tiêu ${i} — tiếng Việt\nDòng thứ hai`, `Chiến lược ${i}`, `Cách dạy ${i} — tiếng Việt\nBước thứ hai`, 'active'
  ]);
  const file = await asFile(inputRows, true);
  const raw = await readTargetsExcel(file);
  assert.equal(raw.length,2000);
  assert.equal(raw[0].content,'Mục tiêu 0 — tiếng Việt\nDòng thứ hai');
  assert.equal(raw[0].teachingMethod,'Cách dạy 0 — tiếng Việt\nBước thứ hai');
  const ready = previewTargets(raw, fields, [original]);
  assert.equal(ready.filter(r=>r.state==='ready').length,2000);
  const batches = buildImportBatches(ready.map(r=>r.target));
  assert.equal(batches.length,20);
  assert.ok(batches.every(b=>b.rows.length===100));
  const database = [original];
  let created=0;
  for(const batch of batches) {
    const checked=validateTargetImport(batch);
    const plan=planTargetImport(checked.rows,database.filter(r=>r.fieldId===batch.fieldId));
    created+=plan.additions.length;
    for(const r of plan.additions) database.push({...r,fieldId:batch.fieldId,status:'active',id:'id'+database.length});
  }
  assert.equal(created,2000);
  assert.equal(database[0].strategy,'Không thay đổi');
  assert.equal(database[0].teachingMethod,'Cách dạy cũ phải giữ nguyên');
  assert.equal(database[1].teachingMethod,raw[0].teachingMethod);
  assert.equal(database[0].status,'archived');
  for(const batch of batches) {
    const p=planTargetImport(batch.rows,database.filter(r=>r.fieldId===batch.fieldId));
    assert.equal(p.additions.length,0); assert.equal(p.skipped,batch.rows.length);
  }
  assert.ok(previewTargets(raw,fields,database).every(r=>r.state==='duplicate'));
  const changedOnlyMethod=previewTargets([{...raw[0],teachingMethod:'Thay đổi nội dung cách dạy'}],fields,database);
  assert.equal(changedOnlyMethod[0].state,'duplicate'); // No overwrite from import.
  const longRows=Array.from({length:100},(_,i)=>({fieldId:fields[0].id,level:1,
    content:`Mục tiêu ${i}`+'ệ'.repeat(3980),strategy:'ệ'.repeat(8000),teachingMethod:'ệ'.repeat(8000)}));
  const longBatches=buildImportBatches(longRows);
  assert.ok(longBatches.length>1);
  assert.equal(longBatches.reduce((n,b)=>n+b.rows.length,0),100);
  for(const b of longBatches) {
    assert.ok(Buffer.byteLength(JSON.stringify(b.rows),'utf8')<=TARGET_IMPORT_MAX_BYTES);
    assert.equal(validateTargetImport(b).rows.length,b.rows.length);
  }
  assert.throws(()=>validateTargetImport({fieldId:fields[0].id,rows:longRows.map(({fieldId,...r})=>r)}),/quá nhiều nội dung/);
  const formula = await readTargetsExcel(await asFile([[fields[0].id,'',1,{formula:'1+1',result:2},'','']]));
  assert.match(formula[0].parseError,/công thức/);
  const methodFormula=await readTargetsExcel(await asFile([[fields[0].id,'',1,'Mục tiêu V3','',{formula:'1+1',result:2},'active']],true));
  assert.match(methodFormula[0].parseError,/công thức/);
  await assert.rejects(async()=>readTargetsExcel(await asFile([])), /chưa có mục tiêu/);

  // Capture the app's actual generated workbook without a browser or a download.
  let blob, download;
  const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
  URL.createObjectURL = b => { blob=b; return 'blob:mock'; };
  URL.revokeObjectURL = () => {};
  global.document = { createElement:()=>({click(){download=this.download;},remove(){}}),body:{appendChild(){}} };
  try {
    await downloadTargetsExcel(fields, database, false);
    assert.match(download,/^HAEdu-Ngan-hang-muc-tieu-.*\.xlsx$/);
    const exported = new Workbook(); await exported.xlsx.load(await blob.arrayBuffer());
    assert.equal(exported.getWorksheet('Mục tiêu').actualRowCount,2002);
    assert.equal(exported.getWorksheet('Mục tiêu').getCell('F1').value,'teachingMethod');
    assert.equal(exported.getWorksheet('Mục tiêu').getCell('G1').value,'status');
    assert.equal(exported.getWorksheet('Lĩnh vực').actualRowCount,4);
    const reread = await readTargetsExcel(new File([blob],download));
    assert.equal(reread.length,2001);
    assert.equal(reread.find(r=>r.content===raw[0].content).teachingMethod,raw[0].teachingMethod);
    assert.equal(reread.find(r=>r.content===original.content).teachingMethod,original.teachingMethod);
    assert.ok(previewTargets(reread,fields,database).every(r=>r.state==='archived'||r.state==='duplicate'));
    await downloadTargetsExcel(fields, [], true);
    const template = new Workbook(); await template.xlsx.load(await blob.arrayBuffer());
    assert.equal(template.getWorksheet('Mục tiêu').actualRowCount,1);
    assert.equal(template.getWorksheet('Mục tiêu').getCell('F1').value,'teachingMethod');
    assert.equal(template.getWorksheet('Lĩnh vực').actualRowCount,4);
    assert.equal(download,'HAEdu-Mau-nhap-muc-tieu.xlsx');
  } finally {
    URL.createObjectURL=create; URL.revokeObjectURL=revoke; delete global.document;
  }
  console.log('PASS: 2,000 goal V3 Excel round-trip with teachingMethod, V2 compatibility, limits, byte splitting, legacy/archived preservation, duplicate skip, formula rejection and template.');
})().catch(error=>{ console.error(error); process.exitCode=1; });
