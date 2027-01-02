const path = require('node:path');
const fs = require('node:fs/promises');
const {execFileSync} = require('node:child_process');
const JSZip = require('jszip');
const root = path.resolve(__dirname,'..');

async function verify() {
  const zip = await JSZip.loadAsync(await fs.readFile(path.join(root,'dist','YT-Cleanup.zip')), {checkCRC32:true});
  const tmp = await fs.mkdtemp(path.join(root,'dist','test-'));
  try {
    for (const [name,file] of Object.entries(zip.files)) {
      if (!/^(?:icons\/)?[A-Za-z0-9.-]+$/.test(name) || name.includes('..') || file.dir) throw Error('Unexpected package entry');
      const dest = path.join(tmp,name);
      await fs.mkdir(path.dirname(dest),{recursive:true});
      await fs.writeFile(dest,await file.async('nodebuffer'));
    }
    execFileSync(process.execPath,[path.join(root,'tests','extension.cjs')],{
      env:{...process.env,UNPACKED_DIR:tmp},stdio:'inherit',cwd:root
    });
  } finally {
    // Only the unique directory created for this test.
    if (path.dirname(tmp) === path.join(root,'dist') && path.basename(tmp).startsWith('test-')) {
      await fs.rm(tmp,{recursive:true,force:true});
    }
  }
}
verify().catch(error => {console.error(error.message); process.exitCode=1;});
