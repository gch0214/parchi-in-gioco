import type { Attribute } from '../engine/index.ts';

const PATHS: Record<Attribute, string> = {
  // 伞 / 双松 / 水滴 / 花 / 新芽 / 鸟
  ombra: '<path d="M12 2a10 10 0 0 0-10 10q2.500-2 5 0 2.500-2 5 0 2.500-2 5 0 2.500-2 5 0A10 10 0 0 0 12 2z"/><path d="M11 11h2v8a3 3 0 0 1-6 0h2a1 1 0 0 0 2 0z"/>',
  bosco: '<path d="M8 2 2 11h3l-3 6h5v5h2v-5h5l-3-6h3z"/><path d="m17 6-3 4.500 3 5.500h-1.500V22h2v-4H22l-2.500-5H21z"/>',
  acqua: '<path d="M12 2C8 8 5 11 5 15a7 7 0 0 0 14 0c0-4-3-7-7-13zm-3 13a3 3 0 0 0 3 3v2a5 5 0 0 1-5-5z" fill-rule="evenodd"/>',
  ornamento: '<g><circle cx="12" cy="6" r="4"/><circle cx="18" cy="10.500" r="4"/><circle cx="15.700" cy="17.500" r="4"/><circle cx="8.300" cy="17.500" r="4"/><circle cx="6" cy="10.500" r="4"/></g><circle cx="12" cy="12.500" r="2.800" fill="#fff"/>',
  pioniere: '<path d="M11 22v-9C6 13 3 10 3 5c5 0 8 2 9 6 1-5 4-8 9-8 0 6-3 9-8 9.500V22z"/>',
  habitat: '<path d="M2 8c4 0 6 1 8 4 0-5 2-8 6-8 2 0 3 1 3.500 2.500L22 8l-2.500 1.500C19.500 16 16 20 9 20H4l4-3.500C4.500 15 2 12 2 8z"/>',
};

export function icon(a: Attribute): string {
  return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${PATHS[a]}</svg>`;
}

/** “浓荫庇护”生效时，标在公园上的小盾牌。 */
export const SHIELD = '<svg class="ico shield" viewBox="0 0 24 24" role="img" aria-label="浓荫庇护生效，植物不能被移栽"><path d="M12 2 3 5v7c0 5 4 8.500 9 10 5-1.500 9-5 9-10V5z"/></svg>';

/** 开始页的插图。 */
export const SCENE = `<svg class="scene" viewBox="0 0 800 220" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
<rect width="800" height="220" fill="#f4c430"/><circle cx="620" cy="70" r="38" fill="#fff3c4"/>
<g fill="#d99b1c"><path d="M60 150V90h50v60zM120 150V60h34v90zM164 150V104h60v46zM470 150V84h40v66zM520 150V50q17-22 34 0v100zM700 150V98h70v52z"/></g>
<path d="M0 150q120-50 260-14t260-6 280 6v84H0z" fill="#5e9c52"/>
<path d="M0 185q200-46 420-8t380-10v53H0z" fill="#2f7044"/>
<path d="M330 220q30-34 120-38t150 38z" fill="#4aa3c7"/>
<g fill="#174b34"><path d="M86 172h8v26h-8zM90 84l24 38h-11l19 28h-13l19 28H52l19-28H58l19-28H66zM167 184h6v20h-6zM170 112l19 30h-9l15 22h-10l15 22h-60l15-22h-10l15-22h-9z"/></g>
<g><path d="M266 130h8v66h-8zM676 120h10v80h-10z" fill="#6b4423"/><circle cx="270" cy="116" r="34" fill="#c2387a"/><circle cx="258" cy="106" r="14" fill="#de6a9f"/><circle cx="681" cy="104" r="44" fill="#1d6b3a"/><circle cx="665" cy="90" r="18" fill="#37905a"/></g>
</svg>`;
