// Capture only the isolated example playlist. No account or real video images.
const path = require('node:path');
const fs = require('node:fs');
const posters = require('./posters.cjs');
module.exports = async function capture(ui, project, setTheme) {
  const dir = path.join(project,'dist','store');
  fs.mkdirSync(dir,{recursive:true});
  const $ = selector => ui.locator(selector);
  await ui.setViewportSize({width:1280,height:800});
  async function screenshot(page, name) {
    await page.mouse.move(0,0);
    await page.evaluate(async()=>{
      await document.fonts.ready;
      await Promise.all([...document.images].filter(img=>img.clientWidth).map(img=>img.decode()));
    });
    await page.screenshot({path:path.join(dir,name+'.png'), animations:'disabled'});
  }
  await setTheme('dark');
  for (const i of [0,2,5]) await $('.pick').nth(i).click({position:{x:18,y:18}});
  await screenshot(ui,'watch-later');
  await $('#review').click();
  await $('#question').click();
  await screenshot(ui,'review');
  await $('#remove').click();
  await $('#actionBar').waitFor({state:'hidden',timeout:25000});
  await $('#noticeHistory').click();
  await $('.historyRow').nth(2).waitFor();
  await setTheme('light');
  await $('.historyPick input').nth(0).check();
  await $('.historyPick input').nth(2).check();
  await $('#historyTitle').click();
  await screenshot(ui,'history');
  const tile = await ui.context().newPage();
  await tile.setViewportSize({width:440,height:280});
  const resource = svg => 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  const icon = resource(fs.readFileSync(path.join(project,'extension/icons/mark.svg')));
  await tile.setContent(`<!doctype html><meta charset=utf-8><style>
    body{margin:0;background:#101010;color:white;font-family:Arial,sans-serif}
    h1{font-size:43px;letter-spacing:-2px;display:flex;align-items:center;gap:13px;margin:32px 0 0;justify-content:center}
    p{margin:7px 0 0;text-align:center;font-size:20px;letter-spacing:-.55px;color:#eee}
    section{display:flex;gap:10px;margin:27px -39px;justify-content:center}
    figure{position:relative;margin:0}
    figure img{display:block;border-radius:10px;width:160px;height:90px}
    figure:nth-child(2){outline:2px solid #ff0033;outline-offset:3px}
    figure:nth-child(2):before{content:"✓";font-weight:bold;background:#ff0033;position:absolute;top:7px;left:7px;width:20px;line-height:20px;border-radius:5px;text-align:center}
  </style><h1><img src="${icon}" width="48" height="48">YT Cleanup</h1>
  <p>Clean up your Watch Later list</p>
  <section>${[0,2,3].map(i=>'<figure><img src="'+resource(posters[i].svg)+'"></figure>').join('')}</section>`);
  await screenshot(tile,'promo');
  await tile.close();
  console.log('Saved sample screenshots and promo tile to',dir);
};
