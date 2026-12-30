// Fictional video artwork for offline UI screenshots only. No network assets.
const titles = [
  ['Four Days Alone in the Patagonian Andes','Miles South'],
  ['The Science Behind the Sound of Vinyl','Signal Lab'],
  ['How to Create Flow Fields in 15 Minutes','Pixel Practice'],
  ['What Would It Look Like to Fly Through Saturn’s Rings?', 'Orbital'],
  ['The Lighthouse at the End of the World','Coastal Stories'],
  ['Making Better Espresso at Home','Dialled In'],
  ['The Geometry of Motion','Frame by Frame'],
  ['How a CPU Actually Works','Byte by Byte'],
  ['A Slow Journey Through Morocco','Field Notes'],
  ['Why Infinity Is Stranger Than You Think','Proof Studio'],
  ['Beyond the Reach of Sunlight','Below the Surface'],
  ['Designing With Light and Shadow','Form Studio']
];
let seed = 12345;
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const many = (n, draw) => Array.from({length:n},(_,i)=>draw(i)).join('');
const shape = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
const circle = (x,y,r,fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const word = (x,y,size,s,color='#fff',gap=0) => `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="900" letter-spacing="${gap}">${s}</text>`;
const mountains = (y,h,color) => shape('M-5 370 L-5 '+y+many(132,i=>{
  const top=y-h*(Math.sin(i*.17)+Math.cos(i*.067)+.45*Math.sin(i*.39)+random()*.36);
  return ' L'+i*5+' '+top;
})+'L660 370Z',color);
const trees = (y,n,c) => many(n,()=> {
  const x=random()*660;
  const height=(x>330?x-330:330-x)*.35+30;
  const bottom=y+25*Math.sin(x*.024);
  return `<g transform="translate(${x},${bottom}) scale(${height*(.3+random())/100})">${shape('M0 -100L-10 -64H-6L-14 -40H-9L-21 0H21L9 -40H14L6 -64H10Z',c)}</g>`;
});
const stars = many(450,()=>circle(random()*640,random()*360,random()**4*1.6+.25,'#ffffff90'));
const scene = [
  ['#ee6351','#ffd587','#fff5b0',circle(444,151,88,'#fff2c2')+
    mountains(201,29,'#dc5642')+mountains(239,31,'#8d3544')+mountains(280,39,'#4e2d47')+
    trees(350,96,'#30283f')+trees(390,65,'#121f2c')+word(85,119,65,'PATAGONIA','#fff9e9',6)],
  ['#4ed0d5','#188885','#ffe5b7',
    '<g transform="translate(271,186) rotate(-20)">'+circle(10,16,225,'#072c3990')+circle(0,0,225,'#0c1421')+
    many(2,i=>`<g transform="rotate(${180*i})">`+shape('M0 0 L-90 -204 Q0 -242 90 -204Z','#6a8090')+shape('M0 0L-26 -222H26Z','#c5d1d5')+'</g>')+
    many(69,i=>`<circle r="${84+i*2}" stroke="#090e18" stroke-width="1.5" opacity=".7" fill="none"/>`)+
    circle(0,0,80,'#ffe29e')+circle(0,0,73,'#fe5b3d')+word(-41,-18,24,'HI-FI','#151629',3)+circle(0,0,7,'#151629')+'</g>'+
    '<path d="M565 25L515 165L431 249" stroke="#172137" fill="none" stroke-width="21"/><path d="M563 25L513 165L429 249" stroke="#dfede4" fill="none" stroke-width="12"/>'+
    shape('M410 242l28 30-44 42-27-29Z','#f7eee2')+circle(565,25,43,'#132332')+circle(565,25,30,'#fff4da')],
  ['#160827','#081023','#d49aff',many(106,i=>
    `<path d="M-60 ${40+i*3} C 90 ${420-i*2.6}, 239 ${-200+i*6}, 335 ${148+i*.75} S 555 ${540-i*6}, 690 ${70+i*2}" fill="none" stroke="hsl(${178+i*1.6},98%,68%)" stroke-width="1.6"/>`)+
    word(66,269,74,'FLOW','#fff',-4)+word(69,311,33,'FIELDS','#fff',6)],
  ['#080923','#302055','#f1bad0',stars+
    '<g transform="translate(335 175) rotate(-23)">'+
    many(37,i=>`<ellipse rx="${144+i*5}" ry="${34+i*1.41}" fill="none" stroke="hsl(${25+i},62%,${47+random()*42}%)" stroke-width="2"/>`)+
    circle(0,0,128,'url(#globe)')+
    many(37,i=>`<path d="M-${144+i*5},0 a${144+i*5},${34+i*1.41} 0 0 0 ${288+i*10},0" fill="none" stroke="hsl(${19+i},52%,${48+random()*32}%)" stroke-width="2"/>`)+'</g>'],
  ['#1889b2','#e7feef','#f7d39e',circle(340,145,95,'#fce99a')+
    shape('M0 244H640V360H0Z','#1c93af')+
    many(150,()=>shape(`M${random()*640} ${248+random()*112}h${15+random()*45}v2h-30z`,'#dcf6ed66'))+
    shape('M0 223l114-33 85 14 70-32 46 40 34 27 117 76-140 9-50 41H0Z','#163958')+
    shape('M0 207l114-30 85 14 70-18 50 34-100 4-66 62Z','#247972')+
    shape('M202 197L222 82H254L268 197Z','#fffcde')+shape('M209 153L214 126H260L264 153Z','#f54c36')+
    shape('M217 92V68H259V92ZM210 68L238 42L267 68Z','#132a43')+
    shape('M227 74H251V86H227Z','#ffcc4f')+shape('M514 194V257H461ZM523 226V257H550Z','#fffde0')+shape('M458 261H552L536 275H475Z','#e85540')],
  ['#ffca30','#f56c22','#eb7954',
    '<g transform="translate(328 181) rotate(-26)">'+circle(12,22,162,'#b53717')+circle(0,0,162,'#ffedd4')+circle(0,0,131,'#efd4ba')+
    '<rect x="80" y="-22" width="104" height="44" rx="16" fill="#ffffff"/>'+circle(0,2,115,'#dfb18b')+circle(0,0,109,'#fffff0')+circle(0,0,99,'#6c311f')+circle(0,0,95,'#b7662d')+
    many(8,i=>`<g transform="translate(0,${-50+12*i}) scale(${.55+.48*Math.sin(i*.47)} .32)">${shape('M0 38Q-96 -18 -60 -42Q-15 -48 0 -20Q15 -48 60 -42Q96 -18 0 38Z','#fff2d6')}</g>`)+shape('M-4-63L4-63L0 77Z','#fff2d6')+'</g>'],
  ['#fb8570','#fcd8b4','#fff3bf',many(34,i=>`<g transform="translate(${50+i*16} ${189+71*Math.sin(i*.198)}) rotate(${i*7})"><rect width="142" height="142" x="-71" y="-71" rx="22" fill="hsl(${242+i*2},70%,${23+i}%)" stroke="#ffb4d6" stroke-width="2"/></g>`)+word(78,95,63,'Motion.','#381353',-3)],
  ['#002726','#0b5956','#e9ffcb','<g transform="translate(320,180) rotate(-16)">'+
    many(4,i=>`<g transform="rotate(${90*i})">`+many(26,j=>`<path d="M${-100+j*8} -105v-25l${j*8-100} -88v-182" fill="none" stroke="hsl(45,72%,${35+random()*44}%)" stroke-width="3"/>`)+'</g>')+
    '<rect x="-116" y="-116" width="232" height="232" rx="10" fill="#161724" stroke="#bfa168" stroke-width="5"/><rect x="-92" y="-92" width="184" height="184" rx="6" fill="#262c38"/>'+
    word(-74,21,69,'CPU','#eaf6ff',-1)+word(-52,55,14,'64 BIT','#84cacc',7)+'</g>'],
  ['#1b819c','#fce79a','#fff7ca',circle(320,174,86,'#fff4c7')+mountains(240,17,'#ee9b44')+mountains(278,28,'#da4b26')+
     many(5,i=>shape(`M0 0H640V360H${482+i*43}V170 Q${482+i*43} ${50-i*48} 320 ${20-i*48} Q${158-i*43} ${50-i*48} ${158-i*43} 170V360H0Z`,['#ffb86d','#e66733','#b82810','#781b23','#3a1625'][i]))+word(115,294,64,'MOROCCO','#fff3d5',5)],
  ['#381376','#29164b','#875dff',many(100,i=>`<ellipse cx="322" cy="181" rx="228" ry="${40+i*.66}" transform="rotate(${(i-50)*.58} 320 180)" fill="none" stroke="hsl(${264+i*.69},98%,${40+i*.45}%)" stroke-width="1"/>`)+word(180,269,280,'∞')],
  ['#0867a0','#030f32','#fabbef',stars+
    many(3,i=>`<g transform="translate(${[310,109,507][i]},${[150,235,101][i]}) scale(${[1,.54,.4][i]}) rotate(${[16,-15,-32][i]})">`+
      many(31,j=>`<path d="M${j*5-75} 0q${-31+random()*62} 48 0 84t${random()*52-26} ${107+random()*136}" fill="none" stroke="#a8eeff9e" stroke-width="${j%6===0?6:1}"/>`)+
      shape('M-112 0A112 107 0 0 1 112 0Q0 63 -112 0','url(#globe)')+
      '<ellipse rx="110" ry="24" fill="#5537cc" stroke="#f5b8fe" stroke-width="5"/></g>')],
  ['#e94536','#ffb26d','#fb8b56',shape('M0 0L510 0L91 360H0Z','#882541')+
    shape('M640 0L303 216V360H640Z','#f6bf91')+many(13,i=>shape(`M${i*43} ${367-i*20}h43V360H0Z`,'#481733'))+
    word(69,118,56,'LIGHT &amp;','#fff5dc',-2)+word(69,179,56,'SHADOW','#fff5dc',-2)]
];
module.exports = titles.map(([title,channel],i)=>{
  const [a,b,c,body] = scene[i];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" font-family="Arial, sans-serif">
    <defs>
      <linearGradient id="sky" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
      <radialGradient id="globe" cx=".7" cy=".2" r=".84"><stop stop-color="#fffcdc"/><stop offset=".38" stop-color="${c}"/><stop offset=".82" stop-color="#4c326e"/><stop offset="1" stop-color="#241836"/></radialGradient>
      <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".65" numOctaves="3" stitchTiles="stitch"/></filter>
    </defs>
    <rect width="640" height="360" fill="url(#sky)"/>${body}
    <rect width="640" height="360" opacity=".2" filter="url(#grain)" style="mix-blend-mode:overlay"/>
  </svg>`;
  return {title,channel,svg};
});
