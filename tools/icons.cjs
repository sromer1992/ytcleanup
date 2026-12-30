// Render the bundled Lucide artwork into Chrome's PNG icon sizes.
const sharp = require('sharp');
const path = require('node:path');
const {icons} = require('../extension/manifest.json');
const root = path.resolve(__dirname,'../extension');

async function build() {
  for (const [size, file] of Object.entries(icons)) {
    await sharp(path.join(root, 'icons/mark.svg'), {density:720})
      .resize(Number(size),Number(size)).png().toFile(path.join(root,file));
  }
}
build().catch(error => { console.error(error); process.exitCode = 1; });
