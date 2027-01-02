// Original vector illustrations. Only predefined artwork can be served here.
type Design = [keyof typeof drawings, string, string, string];

const catalog: Record<string, Design> = {
  IP13P: ['phone', '708ba6', 'd6dce2', '365e8b'],
  IPX: ['phone', '454b5e', 'c8d1dc', 'cb735c'],
  IP6: ['phone', 'a29c93', 'dfbd97', '8ba497'],
  SGS10: ['phone', '353d47', '638d78', '628d9d'],
  SGS8: ['phone', '2e3346', '808190', '9c87b5'],
  OPA57: ['phone', '363841', '78aa91', '60a582'],
  RMC35: ['phone', '343a42', 'a6c6a2', 'af8a46'],
  MBP14: ['laptop', '7f8795', '7f8795', '605fb5'],
  AZPD: ['laptop', '284566', '284566', '418bab'],
  HMXP: ['laptop', '87939b', '87939b', 'b86c53'],
  LY920: ['laptop', 'b0b5bd', 'b0b5bd', '6a9a83'],
  DX9300: ['laptop', 'bcc3cd', 'bcc3cd', '546786'],
  APMAX: ['headset', 'b3bdc6', 'b3bdc6', '8199c1'],
  BTFLEX: ['buds', '36394a', '36394a', 'be805f'],
  AMBP: ['battery', 'f4f5f9', 'f4f5f9', '62859c'],
  IP12CASE: ['cover', '713965', '713965', 'b8809f'],
  TIDE: ['watch', '255979', 'e47e40', '5a9fbc'],
  LUNA: ['watch', '79578d', 'eb9fa9', 'b887b8'],
  ECHO: ['speaker', '267e77', 'edb842', '57bca4'],
  DUNE: ['speaker', 'd16a3f', '203c59', 'd89361'],
  PINE: ['bag', '466653', 'decda8', '80a479'],
  ROAM: ['bag', '9c4939', '777d85', 'be8564'],
  NOVA: ['lamp', 'e5a733', '346e97', 'd89c50'],
  MINT: ['lamp', '55ac9d', 'd88796', '85bebb'],
};

function repeat(count: number, draw: (i: number) => string) {
  return Array.from({ length: count }, (_, i) => draw(i)).join('');
}

const lens = '<circle r="24" fill="#222936"/><circle r="16" fill="#080f20"/><circle cx="-5" cy="-6" r="6" fill="#6785a4"/>';
const screen = `<rect x="-111" y="-219" width="222" height="438" rx="27" fill="url(#sky)"/>
  <path fill="#fff" opacity=".32" d="M-111 0Q35 -170 111 -120V-45Q-10 -70 -111 90Z"/>
  <rect x="-36" y="-211" width="72" height="15" rx="8" fill="#161c29"/>`;
const speaker = `<circle r="82" fill="#1b2430"/><circle r="70" fill="url(#rim)"/>
  <circle r="55" fill="#242d37"/><circle r="30" fill="url(#rim)"/>`;
const drawings = {
  phone: (back: boolean, id: string) => `
    <rect x="-124" y="-232" width="248" height="464" rx="40" fill="url(#body)" stroke="#333e4a" stroke-width="4"/>
    ${back ? `<rect x="-107" y="-215" width="115" height="115" rx="26" fill="#fff" opacity=".18"/>
    <g transform="translate(-79 -186)">${lens}</g>
    ${id === 'IP6' ? '' : `<g transform="translate(-79 -131)">${lens}</g>`}
    ${id === 'IP13P' ? `<g transform="translate(-24 -157)">${lens}</g>` : ''}
    <circle cx="-23" cy="-197" r="8" fill="#fff6d9"/>` : screen}`,
  laptop: (back: boolean) => `
    <rect x="-239" y="-174" width="478" height="310" rx="18" fill="url(#body)" stroke="#404956" stroke-width="5"/>
    ${back ? '' : '<rect x="-227" y="-162" width="454" height="281" rx="8" fill="url(#sky)"/><path d="M-227 100Q-20 -160 227 -95V119H-227Z" fill="#fff" opacity=".28"/>'}
    <path d="M-239 136H239L278 188H-278Z" fill="url(#body)"/>
    <path d="M-278 188H278Q270 204 245 204H-245Q-270 204 -278 188" fill="#555e69"/>
    ${back ? '' : repeat(3, y => repeat(14, x => `<rect x="${x*30-208}" y="${141+y*10}" width="26" height="8" rx="2" fill="#252933"/>`))}`,
  watch: (back: boolean) => `
    <rect x="-91" y="-250" width="182" height="500" rx="53" fill="url(#body)"/>
    ${repeat(4, i => `<circle cy="${155+i*23}" r="6" fill="#142031" opacity=".6"/>`)}
    <rect x="128" y="-32" width="30" height="57" rx="9" fill="#555967"/>
    <circle r="146" fill="url(#rim)"/><circle r="133" fill="#162135"/>
    ${back ? '<circle r="85" fill="url(#rim)"/><circle r="60" fill="#0f1a25"/><circle r="27" fill="#66dfbc"/>' :
      repeat(60, i => `<path d="M0 -122v${i%5 ? 6 : 16}" stroke="white" stroke-width="${i%5 ? 2 : 6}" transform="rotate(${i*6})"/>`) +
      '<path d="M-62 -40L0 0 77 -66" stroke="white" stroke-width="12" stroke-linecap="round" fill="none"/><path d="M0 0L43 88" stroke="#ff8963" stroke-width="4"/><circle r="10" fill="#ff8963"/>'}`,
  speaker: (back: boolean, id: string) => `
    <path d="M-140 -80V-145Q-140 -195 -90 -195H90Q140 -195 140 -145V-80" fill="none" stroke="#28313e" stroke-width="28"/>
    <rect x="-224" y="-114" width="448" height="276" rx="64" fill="url(#body)"/>
    ${back ? '<rect x="-100" width="200" height="58" rx="20" fill="#263341"/><circle cx="-60" cy="28" r="11" fill="black"/><rect x="10" y="20" width="52" height="16" rx="6" fill="black"/>' :
      (id === 'DUNE' ? [-103,103] : [0]).map(x => `<g transform="translate(${x} 22)">${speaker}</g>`).join('') +
      '<rect x="-210" y="-100" width="420" height="248" rx="54" fill="url(#mesh)"/>'}
    <path d="M-32 -118h22M10 -118h22M21 -129v22" stroke="#28313e" stroke-width="8"/> `,
  bag: (back: boolean) => `
    <path d="M-52 -175Q-52 -280 52 -230L52 -175" stroke="#303844" fill="none" stroke-width="19"/>
    <rect x="-169" y="-201" width="338" height="435" rx="91" fill="url(#body)"/>
    <path d="M-152 -55Q-150 -180 -55 -181H55Q150 -180 152 -55" fill="none" stroke="#202c35" stroke-width="7"/>
    ${back ? '<path d="M-100 212Q-210 -270 -49 -171M100 212Q210 -270 49 -171" fill="none" stroke="#29323c" stroke-width="43"/>' :
      '<rect x="-143" y="36" width="286" height="171" rx="36" fill="url(#body)" stroke="#101a2644" stroke-width="6"/><path d="M-140 85H140" stroke="#262f39" stroke-width="9"/><rect x="93" y="81" width="12" height="42" rx="4" fill="#d6c4a5"/><path d="M0 -115l40 40 -40 40 -40 -40Z" fill="#dfbe88"/><path d="M-7 -88v26M7 -88v26" stroke="#473a30" stroke-width="5"/>'}`,
  lamp: (back: boolean) => `<g transform="scale(${back ? -1 : 1} 1)">
    <ellipse cy="200" rx="157" ry="34" fill="#28313c"/><ellipse cy="189" rx="157" ry="34" fill="url(#body)"/>
    <path d="M0 190L-156 -12 55 -192" fill="none" stroke="#34404d" stroke-width="29"/>
    <circle cx="-156" cy="-12" r="34" fill="url(#body)"/><circle cx="-156" cy="-12" r="11" fill="#25303d"/>
    <g transform="translate(100 -139) rotate(-38)"><circle cy="70" r="38" fill="#fff2ac"/>
    <path d="M-108 76L-59 -44Q0 -126 59 -44L108 76Z" fill="url(#body)"/>
    <rect x="-115" y="64" width="230" height="18" rx="8" fill="#44505d"/></g></g>`,
  headset: () => `<path d="M-173 63V-35a173 173 0 1 1 346 0V63" fill="none" stroke="url(#rim)" stroke-width="44"/>
    ${[-1,1].map(sign => `<g transform="scale(${sign} 1) rotate(-10)"><rect x="68" width="109" height="216" rx="48" fill="#384453"/><rect x="110" y="-8" width="104" height="230" rx="48" fill="url(#body)"/></g>`).join('')}`,
  buds: () => `<path d="M-95 -144C-320 314 320 314 95 -144" stroke="#303442" stroke-width="12" fill="none"/>
    ${[-1,1].map(sign => `<g transform="scale(${sign} 1)"><rect x="141" y="-18" width="35" height="119" rx="16" fill="url(#body)"/><rect x="31" y="-165" width="90" height="46" rx="17" fill="#252932"/><circle cx="104" cy="-144" r="45" fill="url(#rim)"/></g>`).join('')}`,
  cover: () => '<rect x="-125" y="-237" width="250" height="474" rx="39" fill="url(#body)"/><rect x="-112" y="-223" width="112" height="112" rx="25" fill="#ede5eb"/><circle r="85" fill="none" stroke="#ffffff70" stroke-width="10"/>',
  battery: () => '<rect x="-141" y="-193" width="282" height="386" rx="49" fill="url(#body)" stroke="#c4cbd3" stroke-width="5"/><circle r="96" stroke="#aeb6bf" stroke-width="12" fill="none"/><path d="M0 125v31" stroke="#aeb6bf" stroke-width="12"/>',
};

export async function GET(_request: Request, context: { params: Promise<{ asset: string }> }) {
  const { asset } = await context.params;
  const match = /^([A-Z0-9]+)-([012])\.svg$/.exec(asset);
  if (!match || !catalog[match[1]]) return new Response(null, { status: 404 });
  const [, id, view] = match;
  const [kind, first, second, accent] = catalog[id];
  const finish = view === '1' ? second : first;
  const transform = ['rotate(-9)', 'rotate(12) scale(.94)', 'translate(32 65) scale(1.72) rotate(-22)'][Number(view)];
  const shape = drawings[kind](view === '1', id);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 720" width="720" height="720">
    <defs>
      <linearGradient id="body" x2="1" y2="1"><stop stop-color="#${finish}"/><stop offset=".52" stop-color="#${finish}"/><stop offset="1" stop-color="#172137"/></linearGradient>
      <linearGradient id="rim" x2="1" y2="1"><stop stop-color="#fafcff"/><stop offset=".4" stop-color="#8795a6"/><stop offset=".8" stop-color="#303e50"/><stop offset="1" stop-color="#bac5cf"/></linearGradient>
      <linearGradient id="sky" x2=".3" y2="1"><stop stop-color="#182039"/><stop offset=".52" stop-color="#${accent}"/><stop offset="1" stop-color="#f9ddb9"/></linearGradient>
      <pattern id="mesh" width="9" height="9" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="2" fill="#0006"/></pattern>
      <filter id="shade" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="9" dy="18" stdDeviation="14" flood-color="#18263c" flood-opacity=".23"/></filter>
    </defs>
    <rect width="720" height="720" fill="#f4f5f6"/><circle cx="${view === '1' ? 500 : 190}" cy="365" r="295" fill="#${accent}" opacity=".16"/>
    <g transform="translate(360 360) ${transform}" filter="url(#shade)">${shape}</g></svg>`;
  return new Response(svg, { headers: {
    'Content-Type': 'image/svg+xml',
    'Content-Security-Policy': "default-src 'none'",
    'Cache-Control': 'public, max-age=3600',
  } });
}
