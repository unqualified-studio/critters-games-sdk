export const CSS = `
.crt-match { display: flex; flex-direction: column; height: 100%; color: #fff; }
.crt-head { flex: none; display: flex; align-items: center; gap: 8px; min-height: 56px; padding: 6px 10px; }
.crt-exit { flex: none; width: 44px; height: 44px; border: 1px solid #363d4b; border-radius: 50%; background: #1f2633; color: #fff; font: 400 1.5rem/1 system-ui; cursor: pointer; }
.crt-players { flex: 1; min-width: 0; display: flex; justify-content: safe center; gap: 6px; margin: 0; padding: 2px; list-style: none; overflow-x: auto; scrollbar-width: none; }
.crt-players::-webkit-scrollbar { display: none; }
.crt-players li { border: 1px solid #363d4b; flex: 0 1 auto; min-width: 0; display: flex; align-items: center; gap: 6px; padding: 4px 10px 4px 4px; border-radius: 99px; background: #1f2633; font-size: .9rem; }
.crt-players li.turn { box-shadow: 0 0 0 2px #a77bf3; }
.crt-players li.away img { opacity: .45; }
.crt-players li.out { opacity: .45; }
.crt-players img { flex: none; width: 34px; height: 34px; border-radius: 50%; object-fit: cover; }
.crt-name { min-width: 0; max-width: 84px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.crt-players b { font-weight: 600; }
.crt-players li:nth-child(n + 4):nth-last-child(n) .crt-name, .crt-players:has(li:nth-child(4)) .crt-name { display: none; }
.crt-timer { flex: none; height: 4px; margin: 0 12px; border-radius: 4px; background: #1f2633; overflow: hidden; }
.crt-timer i { display: block; height: 100%; border-radius: 4px; background: #a77bf3; transform-origin: left; }
.crt-timer.low i { background: #ff4f4a; }
.crt-field { position: relative; flex: 1; min-height: 0; }
.crt-field iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; color-scheme: dark; background: transparent; }
.crt-veil { position: absolute; left: 50%; top: 14px; transform: translateX(-50%); margin: 0; padding: 10px 18px; border-radius: 99px; background: #2c3643; font-weight: 500; white-space: nowrap; }
.crt-veil[hidden] { display: none; }
`;
