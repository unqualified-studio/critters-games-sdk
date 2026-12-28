/** Шапка матча. Для двоих - счёт посередине, для компании - ряд игроков. */
export const CSS = `
.crt-match { display: flex; flex-direction: column; gap: 6px; height: 100%; padding: 8px 10px; color: #fff; animation: crt-in .3s ease-out; }
.crt-head { flex: none; display: flex; align-items: center; gap: 6px; min-height: 50px; }
.crt-exit { flex: none; width: 44px; height: 44px; border: 0; border-radius: 50%; background: #2a2f41; color: #fff; font: 400 1.4rem/1 system-ui; cursor: pointer; transition: transform .1s; }
.crt-exit:active { transform: scale(.9); }
.crt-match ul { margin: 0; padding: 0; list-style: none; }
.crt-match img { width: 44px; height: 44px; }
.crt-match img.photo { border-radius: 50%; object-fit: cover; box-shadow: 0 0 0 3px var(--c); }
.crt-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.crt-match .away img, .crt-match .out img { opacity: .5; filter: grayscale(1); }
.crt-match .turn img { animation: crt-hop .7s ease-in-out infinite; }
.crt-match b.new { animation: crt-pop .35s ease-out; }
.crt-versus { flex: 1; min-width: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 5px; margin-right: 6px !important; }
.crt-versus li { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) 44px 46px; align-items: center; gap: 5px; }
.crt-versus li:last-child { grid-template-columns: 46px 44px minmax(0, 1fr); }
.crt-versus .crt-name { font-weight: 700; font-size: .92rem; text-align: right; }
.crt-versus li > * { grid-row: 1; }
.crt-versus img { grid-column: 2; }
.crt-versus .crt-name { grid-column: 1; }
.crt-versus b { grid-column: 3; }
.crt-versus li:last-child .crt-name { grid-column: 3; text-align: left; }
.crt-versus li:last-child b { grid-column: 1; }
.crt-versus b { display: grid; place-items: center; height: 48px; border-radius: 14px; background: var(--c); font-size: 1.7rem; font-weight: 750; line-height: 1; }
.crt-heads { flex: none; display: flex; justify-content: safe center; gap: 6px; padding-top: 6px !important; overflow-x: auto; scrollbar-width: none; }
.crt-heads::-webkit-scrollbar { display: none; }
.crt-heads li { flex: 1 0 60px; max-width: 84px; display: grid; justify-items: center; padding: 5px 4px; border-radius: 16px; font-size: .82rem; line-height: 1.2; transition: background .2s; }
.crt-heads img { width: 38px; height: 38px; }
.crt-heads .crt-name { max-width: 100%; }
.crt-heads b { font-weight: 750; }
.crt-heads .turn { background: #fff; color: #191a1f; }
.crt-status { flex: none; display: flex; align-items: center; justify-content: center; gap: 12px; min-height: 50px; }
.crt-head .crt-status { flex: 1; padding-right: 50px; }
.crt-status.empty { display: none; }
.crt-status p { margin: 0; font-weight: 750; font-size: 1.1rem; line-height: 1.25; }
.crt-timer { flex: none; display: grid; place-items: center; width: 50px; height: 50px; box-sizing: border-box; border-radius: 50%; border: 3px solid #3c4258; background: #2a2f41; font-weight: 750; font-size: 1.05rem; line-height: 1; font-variant-numeric: tabular-nums; }
.crt-timer.low { border-color: #ff6b63; color: #ff8d87; animation: crt-pulse .5s ease-in-out infinite alternate; }
.crt-field { position: relative; flex: 1; min-height: 0; margin: 0 -10px -8px; }
.crt-field iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; color-scheme: dark; background: transparent; }
.crt-veil { position: absolute; left: 50%; top: 40%; translate: -50% -50%; width: max-content; max-width: 82%; margin: 0; padding: 12px 20px; border-radius: 18px; background: #191a1f; font-weight: 750; font-size: 1.05rem; line-height: 1.3; text-align: center; animation: crt-pop .25s ease-out; }
.crt-ask { position: absolute; left: 50%; top: 50%; translate: -50% -50%; box-sizing: border-box; width: min(320px, calc(100% - 32px)); padding: 22px 20px 14px; border-radius: 26px; background: #191a1f; box-shadow: 0 0 0 100vmax rgb(0 0 0 / .5); text-align: center; outline: 0; animation: crt-pop .25s ease-out; }
.crt-field:has(.crt-ask) { overflow: hidden; }
.crt-ask h2 { margin: 0; font-size: 1.2rem; font-weight: 750; line-height: 1.25; text-wrap: balance; }
.crt-ask p { margin: 8px 0 16px; color: #b4b8c2; font-size: .95rem; line-height: 1.35; text-wrap: balance; }
.crt-ask button { display: block; width: 100%; min-height: 48px; border: 0; border-radius: 99px; background: none; color: #fff; font: inherit; font-weight: 750; cursor: pointer; }
.crt-ask button.yes { background: #c6f432; color: #191a1f; }
.crt-ask button:focus-visible { outline: 3px solid #c6f432; outline-offset: 2px; }
.crt-count { position: absolute; left: 50%; top: 32%; translate: -50% -50%; font-size: 7rem; font-weight: 750; line-height: 1; -webkit-text-stroke: 14px #191a1f; paint-order: stroke fill; pointer-events: none; animation: crt-slam .4s ease-out; }
.crt-count:empty, .crt-match [hidden] { display: none; }
@keyframes crt-in { from { opacity: 0; transform: translateY(10px); } }
@keyframes crt-hop { 0%, 100% { transform: translateY(0) scale(1.05, .95); } 50% { transform: translateY(-6px) scale(.97, 1.03); } }
@keyframes crt-pop { from { transform: scale(.6); opacity: 0; } 60% { transform: scale(1.12); } }
@keyframes crt-slam { from { transform: scale(2.4); opacity: 0; } 60% { transform: scale(.9); } }
@keyframes crt-pulse { to { transform: scale(1.1); } }
@media (prefers-reduced-motion: reduce) { .crt-match, .crt-match * { animation: none !important; transition: none !important; } }
`;
