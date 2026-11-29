// GERADO a partir de ~/Atenvo/relatorios-v3/historia.py e logo.svg (não editar à mão: o teste de paridade compara byte a byte).
// CSS e JS são as constantes CSS e JS do historia.py; LOGO é o logo.svg a partir de "<svg".

export const LOGO = `<svg viewBox="0 0 256 256" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#07080C"/>
      <stop offset=".5" stop-color="#0A101D"/>
      <stop offset=".8" stop-color="#17337A"/>
      <stop offset="1" stop-color="#3E7BF0"/>
    </linearGradient>
    <radialGradient id="glow" cx=".5" cy="1.08" r=".62">
      <stop offset="0" stop-color="#7FB4FF" stop-opacity=".95"/>
      <stop offset=".45" stop-color="#3E7BF0" stop-opacity=".42"/>
      <stop offset="1" stop-color="#3E7BF0" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity=".18"/>
      <stop offset=".55" stop-color="#7FA8FF" stop-opacity=".14"/>
      <stop offset=".88" stop-color="#8FBCFF" stop-opacity=".75"/>
      <stop offset="1" stop-color="#AFD2FF" stop-opacity=".95"/>
    </linearGradient>
    <linearGradient id="seta" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFFFFF"/>
      <stop offset=".55" stop-color="#E9EFFA"/>
      <stop offset="1" stop-color="#AEC4EA"/>
    </linearGradient>
    <linearGradient id="dia" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#F2F7FF"/>
      <stop offset="1" stop-color="#8FB0E6"/>
    </linearGradient>
    <filter id="sombra" x="-40%" y="-40%" width="180%" height="180%">
      <feDropShadow dx="0" dy="7" stdDeviation="9" flood-color="#04060D" flood-opacity=".6"/>
    </filter>
    <filter id="sombra2" x="-60%" y="-60%" width="220%" height="220%">
      <feDropShadow dx="0" dy="5" stdDeviation="6" flood-color="#04060D" flood-opacity=".55"/>
    </filter>
  </defs>
  <rect x="4" y="4" width="248" height="248" rx="58" fill="url(#bg)"/>
  <rect x="4" y="4" width="248" height="248" rx="58" fill="url(#glow)"/>
  <circle cx="128" cy="128" r="86" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="1.5"/>
  <circle cx="128" cy="128" r="108" fill="none" stroke="rgba(255,255,255,.04)" stroke-width="1.5"/>
  <path d="M128 50 L196 196 L128 150 L60 196 Z" fill="url(#seta)" filter="url(#sombra)"/>
  <path d="M128 166 L154 188 L128 226 L102 188 Z" fill="url(#dia)" filter="url(#sombra2)"/>
  <rect x="5.5" y="5.5" width="245" height="245" rx="56.5" fill="none" stroke="url(#rim)" stroke-width="2.5"/>
</svg>
`;

export const CSS = `
*{box-sizing:border-box;margin:0;padding:0;-webkit-tap-highlight-color:transparent}
:root{--bg:#06080D;--pn:#0D121C;--pn2:#111826;--ln:rgba(255,255,255,.075);--ln2:rgba(255,255,255,.13);--tx:#EEF2F8;--t2:#B3BDCF;--t3:#7C8AA3;--az:#4C8DFF;--az2:#8FB8FF;--az3:#2A62C9;--vd:#35C27A;--vm:#F2695C;--r:16px}
html{scroll-behavior:smooth;background:var(--bg);-webkit-text-size-adjust:100%}
body{font-family:Inter,-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:var(--tx);font-size:14.5px;line-height:1.5;font-feature-settings:'tnum' 1,'cv11' 1;background:var(--bg);overflow-x:hidden;-webkit-font-smoothing:antialiased}
body:before{content:'';position:fixed;inset:0;pointer-events:none;background:radial-gradient(900px 520px at 85% -8%,rgba(76,141,255,.2),transparent 62%),radial-gradient(700px 480px at -10% 30%,rgba(42,98,201,.13),transparent 60%);z-index:0}
body:after{content:'';position:fixed;inset:0;pointer-events:none;opacity:.5;background-image:linear-gradient(rgba(255,255,255,.022) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.022) 1px,transparent 1px);background-size:44px 44px;-webkit-mask-image:linear-gradient(180deg,#000,transparent 70%);mask-image:linear-gradient(180deg,#000,transparent 70%);z-index:0}
b{font-weight:650}u{text-decoration:none}
/* barra fixa */
#topo{position:sticky;top:0;z-index:20;background:rgba(6,8,13,.82);-webkit-backdrop-filter:saturate(1.4) blur(16px);backdrop-filter:saturate(1.4) blur(16px);border-bottom:1px solid var(--ln)}
.tp{max-width:1180px;margin:0 auto;padding:10px 16px;display:flex;align-items:center;gap:11px}
.tp .lg{width:30px;height:30px;flex:none}.tp .lg svg{width:100%;height:100%;border-radius:24%;display:block}
.tp-n{min-width:0;flex:1;line-height:1.2}.tp-n b{display:block;font-size:13.5px;letter-spacing:-.01em}.tp-n small{display:block;font-size:11px;color:var(--t3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bt{flex:none;font:inherit;font-size:12px;font-weight:600;color:var(--tx);background:rgba(255,255,255,.06);border:1px solid var(--ln2);border-radius:99px;padding:7px 13px;text-decoration:none;cursor:pointer;white-space:nowrap}.bt.pr{background:var(--az);border-color:var(--az);color:#04112A}
#ind{max-width:1180px;margin:0 auto;padding:0 16px 9px;display:flex;gap:6px;overflow-x:auto;scrollbar-width:none}#ind::-webkit-scrollbar{display:none}
#ind a{flex:none;font-size:11.5px;font-weight:600;color:var(--t3);text-decoration:none;padding:5px 11px;border-radius:99px;border:1px solid transparent;transition:all .25s}#ind a.at{color:#fff;background:rgba(76,141,255,.16);border-color:rgba(76,141,255,.4)}
#prog{position:absolute;left:0;bottom:-1px;height:2px;width:0;background:linear-gradient(90deg,var(--az3),var(--az2))}
main{position:relative;z-index:1;max-width:1180px;margin:0 auto;padding:0 16px 40px}
/* capa */
.capa{padding:34px 0 8px;display:grid;gap:18px}
.tag{display:inline-flex;align-items:center;gap:8px;font-size:11px;font-weight:650;letter-spacing:.11em;text-transform:uppercase;color:var(--az2);border:1px solid rgba(143,184,255,.28);background:rgba(76,141,255,.08);padding:6px 12px;border-radius:99px}.tag i{width:7px;height:7px;border-radius:50%;background:var(--vd);box-shadow:0 0 0 0 rgba(53,194,122,.6);animation:pulso 2s infinite}
@keyframes pulso{70%{box-shadow:0 0 0 7px rgba(53,194,122,0)}100%{box-shadow:0 0 0 0 rgba(53,194,122,0)}}
h1{font-size:clamp(34px,9.4vw,68px);line-height:1;letter-spacing:-.05em;font-weight:720;margin:16px 0 14px;background:linear-gradient(180deg,#fff 30%,#A9C4F5);-webkit-background-clip:text;background-clip:text;color:transparent}
.lead{font-size:clamp(16px,2.2vw,20px);line-height:1.5;color:var(--t2);max-width:760px}.lead b{color:#fff}.cmp{font-size:12px;color:var(--t3);margin-top:10px}
.kps{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
.kp{position:relative;border:1px solid var(--ln);border-radius:var(--r);padding:14px 14px 13px;background:linear-gradient(180deg,var(--pn2),var(--pn));display:flex;flex-direction:column;gap:6px;min-width:0;overflow:hidden}
.kp:before{content:'';position:absolute;left:0;right:0;top:0;height:1px;background:linear-gradient(90deg,transparent,rgba(143,184,255,.5),transparent)}
.kp span{font-size:11.5px;color:var(--t3);font-weight:600}.kp>b{font-size:clamp(23px,6.4vw,32px);letter-spacing:-.04em;line-height:1.05;font-weight:700;white-space:nowrap}
.dl{font-style:normal;font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:99px;align-self:flex-start;white-space:nowrap}.dl.up{background:rgba(53,194,122,.15);color:#6EDDA2}.dl.dn{background:rgba(242,105,92,.15);color:#FF9D92}.dl.nt{background:rgba(255,255,255,.07);color:var(--t3)}
/* capítulos */
.sec{padding:46px 0 0;scroll-margin-top:92px}.capa{scroll-margin-top:92px}
.sec-h{display:flex;gap:14px;align-items:flex-start;margin-bottom:16px}
.num{flex:none;font:650 12px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--az2);border:1px solid rgba(143,184,255,.3);border-radius:8px;padding:8px 8px;margin-top:3px;background:rgba(76,141,255,.07)}
.sec-h small{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--t3);font-weight:650}
h2{font-size:clamp(23px,5.6vw,34px);line-height:1.14;letter-spacing:-.035em;font-weight:600;color:var(--t2);margin-top:3px}h2 b{color:#fff;font-weight:720}
.sec-h p{font-size:14px;color:var(--t2);margin-top:8px;max-width:760px}.sec-h p b{color:#fff}
.gr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.gr>*{grid-column:1/-1}.gr>.c3{grid-column:span 1}.gr>.ia{grid-column:1/-1}.pilha{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-content:start}.pilha>.cd:first-child:nth-last-child(odd){grid-column:1/-1}.pilha .st>b{font-size:clamp(24px,6.4vw,34px)}
.cd{border:1px solid var(--ln);border-radius:var(--r);background:linear-gradient(180deg,var(--pn2),var(--pn));padding:16px;min-width:0;display:flex;flex-direction:column;gap:14px}
.cd>header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 14px}h3{font-size:12.5px;font-weight:650;color:var(--t2);letter-spacing:-.005em}
.cd>footer{font-size:12.5px;line-height:1.55;color:var(--t3);border-top:1px solid var(--ln);padding-top:12px;margin-top:auto}.cd>footer b{color:var(--t2)}
.cd.dest{background:linear-gradient(140deg,rgba(42,98,201,.42),rgba(13,18,28,.9) 70%);border-color:rgba(143,184,255,.28)}.cd.alerta{border-color:rgba(242,105,92,.32);background:linear-gradient(160deg,rgba(242,105,92,.1),var(--pn) 60%)}
.pilha .cd{flex:1}.cd>.fns,.cd>.lns,.cd>.rsm,.cd>.ps{flex:1;justify-content:space-between}.cd>.rc-w{flex:1}.pilha .cd{justify-content:center}
.st{display:flex;flex-direction:column;gap:5px}.st span{font-size:11.5px;color:var(--t3);font-weight:600}.st>b{font-size:clamp(28px,7vw,38px);line-height:1.02;letter-spacing:-.045em;font-weight:700}.st>b.md{font-size:20px;letter-spacing:-.02em;line-height:1.3}.st small{font-size:12px;color:var(--t3);line-height:1.45}.st.ruim>b{color:#FF9D92}
.leg{display:flex;flex-wrap:wrap;gap:5px 13px;font-size:11.5px;color:var(--t2)}.leg i{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:6px}
/* colunas */
.bc{position:relative;height:var(--h);margin:18px 0 0 0}.bc-g{position:absolute;inset:0}.bc-g i{position:absolute;left:0;right:0;border-top:1px dashed rgba(255,255,255,.07);height:0}.bc-g i:last-child,.bc-g i:nth-child(3){border-top-style:solid;border-top-color:rgba(255,255,255,.12)}
.bc-g u{position:absolute;right:0;top:-15px;font-size:9.5px;color:var(--t3);font-style:normal}.bc-g i.md{border-top:1px dashed rgba(143,184,255,.65);z-index:2}.bc-g i.md u{left:0;right:auto;color:var(--az2);font-weight:650;background:var(--pn2);padding:0 5px 0 0}
.bc-c{position:absolute;inset:0;display:flex;align-items:flex-end;gap:clamp(2px,.7vw,7px);padding-right:0}.b{flex:1;min-width:0;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;position:relative;cursor:pointer}
.b em{position:absolute;bottom:calc(100% + 2px);font-style:normal;font-size:10px;font-weight:700;color:#fff;white-space:nowrap;display:none}
.b-p{width:100%;max-width:38px;height:100%;display:flex;flex-direction:column-reverse;gap:1.5px;transform-origin:bottom}.b-p i{display:block;border-radius:2.5px;background:linear-gradient(180deg,var(--az2),var(--az));min-height:1.5px;opacity:.82}.b-p i:last-child{border-radius:5px 5px 2.5px 2.5px}.b.mx .b-p i,.b:hover .b-p i,.b.tq .b-p i{opacity:1}
.bc-x{display:flex;gap:clamp(2px,.7vw,7px);margin-top:6px}.bc-x span{flex:1;min-width:0;text-align:center;font-size:9.5px;color:var(--t3);line-height:1.25;overflow:hidden}.bc-x small{display:block;font-size:8px;opacity:.75}
/* funil */
.fns{display:flex;flex-direction:column}.fn{cursor:pointer}.fn-h{display:flex;align-items:baseline;gap:10px}.fn-h span{flex:1;min-width:0;font-size:13.5px;color:var(--tx);font-weight:550}.fn-h span u{display:inline-block;font:600 10px ui-monospace,Menlo,monospace;color:var(--t3);margin-right:8px}
.fn-h b{font-size:17px;letter-spacing:-.03em}.fn-h em{font-style:normal;font-size:11px;color:var(--t3);width:38px;text-align:right}
.fn-b{height:12px;border-radius:7px;background:rgba(255,255,255,.055);overflow:hidden;margin-top:6px}.fn-b i{display:block;height:100%;width:var(--w);border-radius:7px;background:linear-gradient(90deg,var(--az3),var(--az) 55%,var(--az2));transform-origin:left;opacity:calc(1 - var(--i) * .055)}
.fn-q{font-size:11px;color:var(--t3);padding:6px 0 9px 14px;margin-left:5px;border-left:1px dashed rgba(255,255,255,.14)}.fn-q b{color:var(--t2)}.fn-q.pior{color:#FF9D92;border-left-color:rgba(242,105,92,.6)}.fn-q.pior b{color:#FFC2BB}
/* linhas */
.lns{display:flex;flex-direction:column;gap:13px}.ln{cursor:pointer}.ln-t{display:flex;align-items:baseline;gap:10px;font-size:13.5px}.ln-t span{flex:1;min-width:0;color:var(--tx)}.ln-t b{font-size:16px;letter-spacing:-.025em}.ln-t em{font-style:normal;font-size:11px;color:var(--t3);width:34px;text-align:right}
.ln-b{height:8px;border-radius:5px;background:rgba(255,255,255,.055);overflow:hidden;margin:6px 0 4px}.ln-b i{display:block;height:100%;width:var(--w);border-radius:5px;background:linear-gradient(90deg,var(--az3),var(--az));transform-origin:left}.ln small{font-size:11px;color:var(--t3)}
/* tabela de campanhas */
.tb{display:flex;flex-direction:column}.tb-h,.tb-l{display:grid;grid-template-columns:minmax(0,1.9fr) 1fr .8fr .9fr .8fr;gap:8px;align-items:center}
.tb-h{font-size:10.5px;color:var(--t3);font-weight:650;letter-spacing:.04em;text-transform:uppercase;padding-bottom:9px;border-bottom:1px solid var(--ln)}.tb-h span:not(:first-child),.tb-l>span:not(:first-child){text-align:right}
.tb-l{padding:11px 0 0;font-size:13px;color:var(--t2);cursor:pointer}.tb-l>span:first-child{display:flex;flex-wrap:wrap;align-items:center;gap:5px 8px;color:var(--tx);font-weight:550;min-width:0}.tb-l>span:first-child>i{width:9px;height:9px;border-radius:3px;flex:none}
.tb-l b{font-size:15px;color:#fff;letter-spacing:-.02em}.tb-l em{font-style:normal;font-size:10.5px;color:var(--t3);margin-left:5px}.tb-l .ln-b{grid-column:1/-1;margin:2px 0 10px;height:5px}.tb-l+.tb-l{border-top:1px solid var(--ln)}
/* rosca */
.rc-w{display:flex;align-items:center;gap:18px;flex-wrap:wrap}.rc{--t:rgba(255,255,255,.07);width:132px;height:132px;border-radius:50%;flex:none;background:conic-gradient(var(--c) calc(var(--p) * 1%),var(--t) 0);display:grid;place-items:center}.rc>div{width:98px;height:98px;border-radius:50%;background:var(--pn2);display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.15}.rc b{font-size:26px;letter-spacing:-.04em}.rc span{font-size:10.5px;color:var(--t3)}
.rc-l{flex:1;min-width:150px;display:grid;gap:14px}.rc-l .st>b{font-size:26px}
/* faixa */
.fx{display:flex;gap:3px;height:38px;border-radius:10px;overflow:hidden}.fx i{display:block;min-width:6px;cursor:pointer;transform-origin:left}.fx-l{display:grid;gap:9px}.fx-l div{display:flex;align-items:baseline;gap:9px;font-size:13.5px}.fx-l i{width:9px;height:9px;border-radius:3px;flex:none;align-self:center}.fx-l span{flex:1;color:var(--t2)}.fx-l b{font-size:16px;letter-spacing:-.02em}.fx-l em{font-style:normal;font-size:11px;color:var(--t3);width:34px;text-align:right}
/* mapa de calor */
.hm{display:flex;flex-direction:column;gap:3px}.hm-h,.hm-l{display:grid;grid-template-columns:30px repeat(24,minmax(0,1fr));gap:clamp(1.5px,.35vw,4px);align-items:center}.hm-h b{font-size:8.5px;color:var(--t3);font-weight:600;text-align:center}.hm-l span{font-size:10.5px;color:var(--t2);font-weight:600}
.hm-l i,.hm-e i{display:block;height:clamp(20px,3.2vw,30px);border-radius:4px;background:var(--az);opacity:var(--a);cursor:pointer}.hm-e{display:flex;align-items:center;justify-content:flex-end;gap:4px;margin-top:9px;font-size:10px;color:var(--t3)}.hm-e i{width:16px;height:9px;cursor:default}
/* resumo */
.rsm{list-style:none;display:grid;gap:13px}.rsm li{display:flex;gap:12px;align-items:flex-start}.rsm li>i{flex:none;width:24px;height:24px;border-radius:8px;display:grid;place-items:center;font-style:normal;font-weight:800;font-size:12.5px}.rsm.ok li>i{background:rgba(53,194,122,.16);color:#6EDDA2}.rsm.at li>i{background:rgba(242,105,92,.16);color:#FF9D92}
.rsm b{display:block;font-size:14.5px;letter-spacing:-.015em;line-height:1.3}.rsm span{display:block;font-size:12.5px;color:var(--t3);margin-top:2px}
/* IAs */
.ia{gap:11px}.ia-h{display:flex;align-items:center;gap:11px}.av{flex:none;width:36px;height:36px;border-radius:11px;display:grid;place-items:center;font-style:normal;font-weight:720;font-size:15px;color:#04112A;background:linear-gradient(135deg,var(--az2),var(--az))}
.ia-h b{display:block;font-size:18px;letter-spacing:-.03em;line-height:1.15}.ia-h em{display:inline-flex;align-items:center;gap:6px;font-style:normal;font-size:10.5px;font-weight:650;color:#6EDDA2}.ia-h em i{width:6px;height:6px;border-radius:50%;background:var(--vd);animation:pulso 2s infinite}.ia-h em.off{color:var(--t3)}.ia-h em.off i{background:var(--t3);animation:none}
.ia p{font-size:12.5px;color:var(--t2);line-height:1.45}.ia ul{list-style:none;display:grid;gap:6px;font-size:12.5px;color:var(--t2);border-top:1px solid var(--ln);padding-top:11px;margin-top:auto}.ia li{padding-left:13px;position:relative}.ia li:before{content:'';position:absolute;left:0;top:8px;width:5px;height:5px;border-radius:2px;background:var(--az)}.ia li b{color:#fff}
.ia.off{border-style:dashed;background:transparent}.ia.off .av{background:rgba(255,255,255,.1);color:var(--t2)}
/* equipe */
.eq{display:flex;flex-direction:column}.eq-h{display:none}.eq-l{display:grid;grid-template-columns:1fr 1fr;gap:9px 14px;padding:14px 0;border-top:1px solid var(--ln);font-size:13px;color:var(--t2);cursor:pointer}.eq-l:first-of-type,.eq-h+.eq-l{border-top:0;padding-top:2px}
.eq-n{grid-column:1/-1;display:flex;align-items:center;gap:10px}.eq-n u{font:600 11px ui-monospace,Menlo,monospace;color:var(--t3);width:14px}.eq-n .av{width:30px;height:30px;border-radius:9px;font-size:13px}.eq-n b{font-size:16px;color:#fff;letter-spacing:-.02em}.eq-l.um .eq-n b:after{content:'líder';margin-left:8px;font-size:9.5px;letter-spacing:.08em;text-transform:uppercase;color:var(--az2);border:1px solid rgba(143,184,255,.35);border-radius:99px;padding:2px 7px;vertical-align:2px}
.eq-f{grid-column:1/-1;display:flex;align-items:center;gap:12px}.eq-f b{font-size:26px;letter-spacing:-.04em;color:#fff;min-width:44px}.eq-f .ln-b{flex:1;margin:0;height:10px}
.eq-l span[data-r]:before{content:attr(data-r);display:block;font-size:10px;color:var(--t3);text-transform:uppercase;letter-spacing:.05em;font-weight:650}.eq-l span[data-r]{color:var(--tx);font-weight:550}.eq-l span.ruim{color:#FF9D92}.eq-l span.ok{color:#6EDDA2}
/* parados */
.ev{display:grid;gap:7px;cursor:pointer}.ev+.ev{margin-top:4px}.ev-b{height:14px;border-radius:8px;background:rgba(255,255,255,.055);overflow:hidden}.ev-b i{display:block;height:100%;width:var(--w);border-radius:8px;background:linear-gradient(90deg,#B8443A,var(--vm));transform-origin:left;opacity:calc(.55 + var(--i) * .22)}
.ev-t{display:flex;align-items:baseline;gap:9px}.ev-t b{font-size:28px;letter-spacing:-.04em;color:#FFB1A8}.ev-t span{font-size:12.5px;color:var(--t2)}
.ps{list-style:none;display:grid;gap:13px}.ps li{display:flex;gap:12px;align-items:flex-start;font-size:13.5px;color:var(--t2);line-height:1.5}.ps i{flex:none;width:24px;height:24px;border-radius:8px;background:rgba(76,141,255,.16);color:var(--az2);font-style:normal;font-weight:700;font-size:12px;display:grid;place-items:center}.ps b{color:#fff}
/* projeção */
.pj{display:flex;flex-direction:column;gap:6px}.pj span{font-size:11.5px;color:var(--t3);font-weight:600}.pj>b{font-size:clamp(26px,6.5vw,34px);letter-spacing:-.045em;line-height:1.05;font-weight:700;white-space:nowrap}.pj-b{height:8px;border-radius:5px;background:repeating-linear-gradient(135deg,rgba(143,184,255,.2) 0 5px,rgba(143,184,255,.08) 5px 10px);overflow:hidden;margin-top:6px}.pj-b i{display:block;height:100%;width:var(--w);background:linear-gradient(90deg,var(--az3),var(--az));border-radius:5px;transform-origin:left}.pj small{font-size:11.5px;color:var(--t3)}.pj small b{color:var(--t2)}
/* decisões */
.dc{display:flex;gap:14px}.dc>em{flex:none;font:700 13px/1 ui-monospace,Menlo,monospace;font-style:normal;color:#04112A;background:linear-gradient(135deg,var(--az2),var(--az));width:28px;height:28px;border-radius:9px;display:grid;place-items:center}
.dc b{display:block;font-size:16.5px;line-height:1.3;letter-spacing:-.02em}.dc p{font-size:13px;color:var(--t2);margin:6px 0 12px;line-height:1.5}.ac{font-size:13px;color:var(--tx);line-height:1.5;border-left:2px solid var(--az);padding:2px 0 2px 12px}.ac small{display:block;font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:var(--az2);font-weight:700;margin-bottom:2px}
.vz .ln-b{margin:0 0 7px}.vz small{font-size:12px;color:var(--t3)}.vz small b{color:var(--t2)}
.mt{list-style:none;display:grid;gap:9px;font-size:13.5px;color:var(--t2)}.mt li{padding-left:22px;position:relative}.mt li:before{content:'✓';position:absolute;left:0;color:var(--az2);font-weight:800}.mt b{color:#fff}
.fim{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-top:34px;padding-top:18px;border-top:1px solid var(--ln);font-size:11.5px;color:var(--t3)}.fim a{color:var(--az2);text-decoration:none;font-weight:600}
#dica{position:fixed;z-index:40;left:0;top:0;max-width:min(300px,86vw);padding:8px 11px;border-radius:10px;background:#F2F5FA;color:#0B1220;font-size:12px;font-weight:600;line-height:1.4;box-shadow:0 10px 30px rgba(0,0,0,.5);pointer-events:none;opacity:0;transform:translateY(4px);transition:opacity .15s,transform .15s}#dica.v{opacity:1;transform:none}
/* computador */
@media(min-width:700px){.kps{grid-template-columns:repeat(3,1fr)}.gr>.c6,.gr>.ia{grid-column:span 1}.b em{display:block}}
@media(min-width:980px){body{font-size:15px}.tp,#ind,main{padding-left:28px;padding-right:28px}.capa{padding-top:56px;gap:24px}.kps{grid-template-columns:repeat(6,1fr)}
 .gr{grid-template-columns:repeat(12,minmax(0,1fr));gap:14px}.gr>.c12{grid-column:span 12}.gr>.c8{grid-column:span 8}.gr>.c7{grid-column:span 7}.gr>.c6{grid-column:span 6}.gr>.c5{grid-column:span 5}.gr>.c4{grid-column:span 4}.gr>.c3,.gr>.ia{grid-column:span 3}.pilha{grid-template-columns:minmax(0,1fr);grid-auto-rows:1fr;align-content:stretch}.pilha>.cd{grid-column:1/-1}.rc{width:168px;height:168px}.rc>div{width:126px;height:126px}.rc b{font-size:34px}.cd{padding:20px}.sec{padding-top:64px}
 .eq-h{display:grid;font-size:10.5px;color:var(--t3);font-weight:650;letter-spacing:.05em;text-transform:uppercase;padding-bottom:10px;border-bottom:1px solid var(--ln)}.eq-h,.eq-l{grid-template-columns:1.5fr 2fr .8fr .8fr .8fr 1.5fr;gap:16px;align-items:center}.eq-l{padding:13px 0}.eq-h+.eq-l{padding-top:13px}.eq-n,.eq-f{grid-column:auto}.eq-l span[data-r]:before{display:none}}
@media(max-width:699px){.b.mx em{display:block}.tb-h span:nth-child(5),.tb-l>span:nth-child(5){display:none}.tb-h,.tb-l{grid-template-columns:minmax(0,1.7fr) 1fr .8fr .9fr}.bt.sec2{display:none}.tag{font-size:9.5px;letter-spacing:.07em;padding:6px 10px}}
/* animação: só com JavaScript (sem ele tudo já aparece) */
.js .rv{opacity:0;transform:translateY(16px);transition:opacity .65s cubic-bezier(.2,.7,.2,1),transform .65s cubic-bezier(.2,.7,.2,1);transition-delay:calc(var(--i,0) * 60ms)}.js .rv.on{opacity:1;transform:none}
.js .b-p{transform:scaleY(0);transition:transform .9s cubic-bezier(.2,.8,.2,1);transition-delay:calc(var(--i,0) * 26ms + 150ms)}.js .on .b-p{transform:none}.js .bc-g i.md{opacity:0;transition:opacity .6s 1s}.js .on .bc-g i.md{opacity:1}
.js .fn-b i,.js .ln-b i,.js .ev-b i,.js .pj-b i,.js .fx i{transform:scaleX(0);transition:transform 1s cubic-bezier(.2,.8,.2,1);transition-delay:calc(var(--i,0) * 90ms + 180ms)}.js .on .fn-b i,.js .on .ln-b i,.js .on .ev-b i,.js .on .pj-b i,.js .on .fx i,.js .on.kp .ln-b i{transform:none}
.js .fn-q,.js .rsm li,.js .ps li{opacity:0;transition:opacity .5s;transition-delay:calc(var(--i,0) * 90ms + 420ms)}.js .on .fn-q,.js .on .rsm li,.js .on .ps li{opacity:1}
.js .hm-l i{opacity:0;transform:scale(.4);transition:opacity .4s,transform .4s;transition-delay:calc(var(--i,0) * 8ms + 120ms)}.js .on .hm-l i{opacity:var(--a);transform:none}
.js .rc{transform:rotate(-90deg) scale(.86);opacity:0;transition:transform .9s cubic-bezier(.2,.8,.2,1) .15s,opacity .5s .15s}.js .on .rc{transform:none;opacity:1}
@media(prefers-reduced-motion:reduce){.js *{transition:none!important;animation:none!important}.js .rv,.js .fn-q,.js .rsm li,.js .ps li,.js .rc{opacity:1!important;transform:none!important}.js .b-p,.js .fn-b i,.js .ln-b i,.js .ev-b i,.js .pj-b i,.js .fx i{transform:none!important}.js .hm-l i{opacity:var(--a)!important;transform:none!important}}
@media print{#topo,#dica{display:none}body:before,body:after{display:none}}
`;

export const JS = `
(function(){var d=document,parado=/[?&]parado/.test(location.search),h=d.documentElement;h.classList.add('js');
var rv=[].slice.call(d.querySelectorAll('.rv')),ss=[].slice.call(d.querySelectorAll('.capa,.sec')),ind=d.getElementById('ind'),prog=d.getElementById('prog'),dica=d.getElementById('dica');
function fmt(v,c,rs){var s=v.toFixed(c).replace('.',','),p=s.split(',');p[0]=p[0].replace(/\\B(?=(\\d{3})+(?!\\d))/g,'.');return(rs?'R$ ':'')+p.join(',')}
function contar(el){if(el._ok)return;el._ok=1;var v=parseFloat(el.dataset.v)||0,c=+el.dataset.c||0,rs=el.dataset.rs==='1',t0=null,dur=1200,fim=el.textContent;
 function passo(t){if(!t0)t0=t;var k=Math.min((t-t0)/dur,1),e=1-Math.pow(1-k,4);if(k<1){el.textContent=fmt(v*e,c,rs)+(el.dataset.s||'');requestAnimationFrame(passo)}else el.textContent=fim}requestAnimationFrame(passo)}
function liga(t){t.classList.add('on');if(!parado)[].forEach.call(t.querySelectorAll('.ct'),contar)}
if(parado||!('IntersectionObserver' in window)){rv.forEach(liga)}else{var io=new IntersectionObserver(function(es){es.forEach(function(x){if(x.isIntersecting){liga(x.target);io.unobserve(x.target)}})},{threshold:.12,rootMargin:'0px 0px -6% 0px'});rv.forEach(function(t){io.observe(t)})}
var links=[].slice.call(ind.children),atual=-1;
function rola(){var y=h.scrollTop||d.body.scrollTop,m=h.scrollHeight-h.clientHeight;prog.style.width=(m>0?100*y/m:0)+'%';var at=0;ss.forEach(function(t,i){if(t.getBoundingClientRect().top<innerHeight*.4)at=i});
 if(at!==atual){atual=at;links.forEach(function(a,i){a.className=i===at?'at':''});var a=links[at];if(a&&ind.scrollWidth>ind.clientWidth)ind.scrollTo({left:a.offsetLeft-ind.clientWidth/2+a.clientWidth/2,behavior:'smooth'})}}
addEventListener('scroll',rola,{passive:true});rola();
/* valor ao toque */
var alvo=null;function mostra(el){if(alvo)alvo.classList.remove('tq');alvo=el;el.classList.add('tq');dica.textContent=el.getAttribute('data-t');dica.classList.add('v');var r=el.getBoundingClientRect(),w=dica.offsetWidth,a=dica.offsetHeight,x=Math.max(8,Math.min(innerWidth-w-8,r.left+r.width/2-w/2)),y=r.top-a-8;if(y<70)y=Math.min(innerHeight-a-8,r.bottom+8);dica.style.left=x+'px';dica.style.top=y+'px'}
function some(){if(alvo)alvo.classList.remove('tq');alvo=null;dica.classList.remove('v')}
d.addEventListener('click',function(ev){var el=ev.target.closest?ev.target.closest('[data-t]'):null;if(el&&el!==alvo)mostra(el);else some()});
d.addEventListener('mouseover',function(ev){var el=ev.target.closest?ev.target.closest('[data-t]'):null;if(el)mostra(el)});d.addEventListener('mouseout',function(ev){var el=ev.target.closest?ev.target.closest('[data-t]'):null;if(el&&!el.contains(ev.relatedTarget))some()});
addEventListener('scroll',some,{passive:true});
var cp=d.getElementById('comp');if(cp)cp.addEventListener('click',function(ev){ev.stopPropagation();var u=location.href.split('#')[0];if(navigator.share){navigator.share({title:d.title,url:u}).catch(function(){})}else if(navigator.clipboard){navigator.clipboard.writeText(u).then(function(){cp.textContent='Link copiado';setTimeout(function(){cp.textContent='Compartilhar'},1800)})}});
})();
`;
