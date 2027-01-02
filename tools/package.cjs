// The downloadable ZIP has no build dependencies or documentation links.
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const JSZip = require('jszip');
const root = path.resolve(__dirname, '..');
const runtime = [
  'background.js','batch.js','bridge.js','filters.js','history.js','import.js',
  'library.js','manager.css','manager.html','manager.js','manifest.json',
  'preferences.js','reader.js','remove.js','restore.js','session.js','sort.js',
  'subjects.js','subject-ui.js','tracker.js','view.js','icons/mark.svg','icons/lucide-LICENSE.txt',
  'icons/16.png','icons/20.png','icons/24.png','icons/32.png','icons/48.png','icons/128.png'
];

async function build() {
  const files = new Map();
  const zip = new JSZip();
  const manifest = require('../extension/manifest.json');
  assert.equal(manifest.version, require('../package.json').version);
  for (const [size,file] of Object.entries(manifest.action.default_icon)) assert.equal(file,manifest.icons[size]);
  for (const file of [...Object.values(manifest.icons),manifest.background.service_worker,
    ...manifest.content_scripts.flatMap(s=>s.js)]) assert(runtime.includes(file), 'Missing runtime file: '+file);
  for (const name of [...runtime,'LICENSE'].sort()) {
    const fullPath = path.join(root,name === 'LICENSE' ? '' : 'extension',name);
    assert((await fs.lstat(fullPath)).isFile(), 'Unexpected runtime path '+name);
    const raw = await fs.readFile(fullPath);
    const bytes = name.endsWith('.png') ? raw : Buffer.from(raw.toString('utf8').replaceAll('\r\n','\n'));
    files.set(name,bytes);
    zip.file(name,bytes,{date:new Date('2000-01-01T00:00:00Z'),createFolders:false});
  }
  for (const [,file] of files.get('manager.html').toString().matchAll(/(?:href|src)="([^"#:\s]+)"/g)) {
    assert(files.has(file), 'Missing local manager resource: ' + file);
  }
  const bytes = await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:9}});
  const check = await JSZip.loadAsync(bytes,{checkCRC32:true});
  assert.deepEqual(Object.keys(check.files).sort(), [...files.keys()]);
  for (const [name, data] of files) assert.deepEqual(await check.file(name).async('nodebuffer'),data);
  const out = path.join(root,'dist','YT-Cleanup.zip');
  await fs.mkdir(path.dirname(out),{recursive:true});
  await fs.writeFile(out,bytes);
  console.log('Verified',files.size,'files for version',manifest.version,'in',out);
}
build().catch(error => {console.error(error); process.exitCode=1;});
