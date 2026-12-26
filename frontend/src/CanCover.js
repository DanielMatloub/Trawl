import { useEffect, useState } from "react";

// Sardine-can cover: six photographed frames hard-cut like stop motion, the
// lid peels back, the inside goes black and the headline appears over it.
// Plays once per page load (a module flag), is skipped for reduced motion,
// and the side content (.tl-side, a following sibling) fades in at the end.
const FRAMES = ["/cover/c1.jpg", "/cover/c2.jpg", "/cover/c3.jpg", "/cover/c4.jpg", "/cover/c5.jpg", "/cover/c6.jpg"];
let coverPlayed = false;

const CSS = `
.tcv{--u:calc(100cqw/800);position:relative;overflow:hidden;container-type:inline-size;flex-shrink:0;align-self:flex-start;width:min(calc(100% + 56px),560px);margin:0 -28px 6px;aspect-ratio:800/620}
.tcv img,.tcv .t{position:absolute;inset:0;width:100%;height:100%;display:block}
.tcv img{opacity:0}.tcv img.f1{opacity:1}
.tcv .t{opacity:0}
.tcv .t h1,.tcv .t .h{position:absolute;left:calc(307*var(--u));width:calc(380*var(--u));top:50.6%;transform:translateY(-50%);margin:0;font-family:"Fraunces",Georgia,"Times New Roman",serif;font-size:calc(48*var(--u));font-weight:600;line-height:1.12;letter-spacing:-.01em;color:#fff;text-wrap:balance;text-align:center}
.tcv .t4{clip-path:polygon(calc(468*var(--u)) calc(96*var(--u)),calc(660*var(--u)) calc(96*var(--u)),calc(705*var(--u)) calc(150*var(--u)),calc(732*var(--u)) calc(230*var(--u)),calc(738*var(--u)) calc(360*var(--u)),calc(720*var(--u)) calc(450*var(--u)),calc(690*var(--u)) calc(500*var(--u)),calc(640*var(--u)) calc(530*var(--u)),calc(570*var(--u)) calc(535*var(--u)),calc(472*var(--u)) calc(530*var(--u)))}
.tcv .t5{clip-path:polygon(calc(407*var(--u)) calc(92*var(--u)),calc(660*var(--u)) calc(96*var(--u)),calc(705*var(--u)) calc(150*var(--u)),calc(732*var(--u)) calc(230*var(--u)),calc(735*var(--u)) calc(360*var(--u)),calc(720*var(--u)) calc(450*var(--u)),calc(690*var(--u)) calc(500*var(--u)),calc(640*var(--u)) calc(530*var(--u)),calc(570*var(--u)) calc(535*var(--u)),calc(415*var(--u)) calc(530*var(--u)))}
.tcv-go .f2{animation:tcvpop 1ms linear .55s forwards}
.tcv-go .f3{animation:tcvpop 1ms linear .85s forwards}
.tcv-go .f4{animation:tcvpop 1ms linear 1.05s forwards}
.tcv-go .t4{animation:tcvpop4 1ms linear 1.05s forwards}
.tcv-go .f5{animation:tcvpop 1ms linear 1.25s forwards}
.tcv-go .t5{animation:tcvpop5 1ms linear 1.25s forwards}
.tcv-go .f6{animation:tcvpop 1ms linear 1.55s forwards}
.tcv-go .t6{animation:tcvpop 1ms linear 1.55s forwards}
.tcv-done .f6,.tcv-done .t6{opacity:1}
.tcv-wait ~ .tl-side{opacity:0}
.tcv-go ~ .tl-side{opacity:0;animation:tcvfade .4s ease 1.95s forwards}
@keyframes tcvpop{to{opacity:1}}
@keyframes tcvpop4{to{opacity:.35}}
@keyframes tcvpop5{to{opacity:.7}}
@keyframes tcvfade{to{opacity:1}}
.tl-land{flex-direction:column;align-items:center;padding:56px 28px 0}
.tl-main{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:safe center;width:100%}
.tl-side{display:flex;flex-direction:column;align-items:center;width:100%;min-width:0}
.tl-foot{width:100%;padding:28px 0 22px;text-align:center}
@media(min-width:861px){
.tl-land{flex-direction:row;justify-content:flex-start;align-items:center;padding:0}
.tl-main{display:contents}
.tl-foot{position:absolute;bottom:22px;left:0;right:0;width:auto;padding:0}
.tcv{width:min(62vw,960px);margin:0;align-self:center}
.tl-side{flex:1;width:auto;padding:0 clamp(24px,3vw,56px)}
.tl-side .tl-sub{font-size:clamp(18px,1.4vw,23px);max-width:20em}
.tl-side .tl-btn{max-width:clamp(300px,24vw,380px)}
}
`;

export default function CanCover() {
  const reduce = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [phase, setPhase] = useState(coverPlayed || reduce ? "done" : "wait");

  useEffect(() => {
    if (phase !== "wait") return undefined;
    let alive = true;
    const start = () => { if (alive) { coverPlayed = true; setPhase("go"); } };
    // wait until every frame is decoded so no cut ever shows a blank frame
    Promise.all(FRAMES.map((src) => new Promise((resolve) => {
      const img = new Image();
      img.onload = resolve;
      img.onerror = resolve;
      img.src = src;
      if (img.decode) img.decode().then(resolve, resolve);
    }))).then(start);
    const t = setTimeout(start, 3000); // never leave the page waiting
    return () => { alive = false; clearTimeout(t); };
  }, [phase]);

  const headline = "See what your seafood costs the ocean";
  return (
    <>
      <style>{CSS}</style>
      <div className={"tcv tcv-" + phase}>
        {FRAMES.slice(0, 4).map((src, i) => <img key={src} className={"f" + (i + 1)} src={src} alt="" aria-hidden="true" />)}
        <div className="t t4" aria-hidden="true"><div className="h">{headline}</div></div>
        <img className="f5" src={FRAMES[4]} alt="" aria-hidden="true" />
        <div className="t t5" aria-hidden="true"><div className="h">{headline}</div></div>
        <img className="f6" src={FRAMES[5]} alt="" aria-hidden="true" />
        <div className="t t6"><h1>{headline}</h1></div>
      </div>
    </>
  );
}
