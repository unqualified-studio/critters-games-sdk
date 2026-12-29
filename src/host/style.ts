/** Окно игры и то, что платформа показывает поверх неё. */
export const CSS = `
.crt-match { position: relative; height: 100%; overflow: hidden; color: #fff; animation: crt-in .3s ease-out; }
.crt-match iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; color-scheme: dark; background: transparent; }
.crt-safe { position: absolute; visibility: hidden; pointer-events: none; padding: var(--crt-top, env(safe-area-inset-top, 0px)) var(--crt-right, env(safe-area-inset-right, 0px)) var(--crt-bottom, env(safe-area-inset-bottom, 0px)) var(--crt-left, env(safe-area-inset-left, 0px)); }
.crt-veil { position: absolute; left: 50%; top: 40%; translate: -50% -50%; width: max-content; max-width: 82%; padding: 12px 20px; border-radius: 18px; background: #191a1f; font-weight: 750; font-size: 1.05rem; line-height: 1.3; text-align: center; animation: crt-pop .25s ease-out; }
.crt-veil p { margin: 0; }
.crt-veil button { min-height: 44px; margin-top: 10px; padding: 0 24px; border: 0; border-radius: 99px; background: #c6f432; color: #191a1f; font: inherit; cursor: pointer; }
.crt-ask { position: absolute; left: 50%; top: 50%; translate: -50% -50%; box-sizing: border-box; width: min(320px, calc(100% - 32px)); padding: 22px 20px 14px; border-radius: 26px; background: #191a1f; box-shadow: 0 0 0 100vmax rgb(0 0 0 / .5); text-align: center; outline: 0; animation: crt-pop .25s ease-out; }
.crt-ask h2 { margin: 0; font-size: 1.2rem; font-weight: 750; line-height: 1.25; text-wrap: balance; }
.crt-ask p { margin: 8px 0 16px; color: #b4b8c2; font-size: .95rem; line-height: 1.35; text-wrap: balance; }
.crt-ask button { display: block; width: 100%; min-height: 48px; border: 0; border-radius: 99px; background: none; color: #fff; font: inherit; font-weight: 750; cursor: pointer; }
.crt-ask button.yes { background: #c6f432; color: #191a1f; }
.crt-ask button:disabled { opacity: .55; cursor: default; }
.crt-share { max-height: calc(100% - 32px); display: flex; flex-direction: column; }
.crt-share img, .crt-share video { display: block; min-height: 120px; flex: 0 1 auto; width: auto; max-width: 100%; height: min(52vh, 440px); margin: 12px auto 0; border-radius: 16px; background: #000; object-fit: contain; }
.crt-share p { min-height: 1.35em; margin: 8px 0; }
.crt-share button { flex: none; min-height: 44px; }
.crt-ask button:focus-visible { outline: 3px solid #c6f432; outline-offset: 2px; }
.crt-count { position: absolute; left: 50%; top: 32%; translate: -50% -50%; font-size: 7rem; font-weight: 750; line-height: 1; -webkit-text-stroke: 14px #191a1f; paint-order: stroke fill; pointer-events: none; animation: crt-slam .4s ease-out; }
.crt-count:empty, .crt-match [hidden] { display: none; }
@keyframes crt-in { from { opacity: 0; transform: translateY(10px); } }
@keyframes crt-pop { from { transform: scale(.6); opacity: 0; } 60% { transform: scale(1.12); } }
@keyframes crt-slam { from { transform: scale(2.4); opacity: 0; } 60% { transform: scale(.9); } }
@media (prefers-reduced-motion: reduce) { .crt-match, .crt-match * { animation: none !important; transition: none !important; } }
`;
