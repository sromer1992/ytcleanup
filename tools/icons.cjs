// Render the bundled Lucide artwork into Chrome's PNG icon sizes.
const sharp = require('sharp');
const path = require('node:path');
const {icons,action} = require('../extension/manifest.json');
for (const [size, file] of Object.entries(action.default_icon)) {
  require('node:assert/strict').equal(file, icons[size], 'Unexpected toolbar icon at ' + size);
}
const root = path.resolve(__dirname,'../extension');

async function build() {
  for (const [size, file] of Object.entries(icons)) {
    const padding = size === '128' ? 16 : 0;
    const edge = Number(size) - 2 * padding;
    const image = sharp(path.join(root, 'icons/mark.svg'), {density:720}).resize(edge,edge);
    if (padding) image.extend({top:padding,bottom:padding,left:padding,right:padding,background:'#00000000'});
    await image.png().toFile(path.join(root,file));
  }
}
build().catch(error => { console.error(error); process.exitCode = 1; });
