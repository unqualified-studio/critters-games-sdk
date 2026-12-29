/** Лица бойцов для табличек. Те же, что в 3D: Усач, Бабуля, Панк, Рестлер. Глаза-крестики видны, пока боец лежит. */
const INK = '#191a1f', SKIN = '#f3b58d', DARK = '#d08a62', PALE = '#f8cfb0';
const line = (d: string, color: string, width: number) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const area = (d: string, color: string) => `<path d="${d}" fill="${color}"/>`;
const oval = (x: number, y: number, a: number, b: number, color: string) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${color}"/>`;
const eyes = (y: number, size = 9.5) => `<g class="up">${[-12, 12].map((x) => oval(x, y, size, size, '#fff') + oval(x + 2, y + 1, 4.6, 4.6, INK)).join('')}</g><g class="ko">${line(`M-18 ${y - 6}L-6 ${y + 6}M-6 ${y - 6}L-18 ${y + 6}M6 ${y - 6}L18 ${y + 6}M18 ${y - 6}L6 ${y + 6}`, INK, 5)}</g>`;
const skull = 'M-30-4C-30-28-16-38 0-38S30-28 30-4 24 38 0 38-30 20-30-4Z';

const FACES = [
  // Усач
  oval(-31, 0, 6, 10, DARK) + oval(31, 0, 6, 10, DARK) + area(skull, SKIN) + line('M0-38C2-52 14-50 10-42', '#38211a', 5) + eyes(-7)
  + line('M-22-21L-7-18M22-21L7-18', '#38211a', 6) + line('M0 13C-10 20-24 19-31 6M0 13C10 20 24 19 31 6', '#38211a', 8) + oval(0, 4, 8, 9, '#ee8f70'),
  // Бабуля
  oval(0, -48, 15, 13, '#eef0f8') + oval(0, -9, 34, 33, '#dfe2ee') + area('M-28 0C-28-22-14-26 0-26S28-22 28 0 16 37 0 37-28 22-28 0Z', PALE) + area('M-31-6C-26-28-10-31 0-23 10-31 26-28 31-6 20-16 10-18 0-18S-20-16-31-6Z', '#eef0f8')
  + line('M-14-37Q0-31 14-37', '#3f8cff', 5) + eyes(0, 11) + [-12, 12].map((x) => `<circle cx="${x}" cy="0" r="11.5" fill="none" stroke="#e8794a" stroke-width="3.5"/>`).join('')
  + oval(-20, 17, 5, 4, '#ff9d94') + oval(20, 17, 5, 4, '#ff9d94') + oval(0, 11, 4, 4, '#dba684') + line('M-9 23Q0 30 9 23', INK, 4),
  // Панк
  area('M-9-30L-15-56-5-46 0-66 6-46 16-56 9-30Z', '#1f9e4b') + area('M-6-30L-9-50-2-42 1-58 5-42 10-49 7-30Z', '#3ddc6f') + oval(-31, 0, 6, 10, DARK) + oval(31, 0, 6, 10, DARK) + area(skull, SKIN)
  + `<circle cx="32" cy="12" r="4.5" fill="none" stroke="#ffd93b" stroke-width="3"/>` + eyes(-5) + line('M-23-21L-5-13M23-21L5-13', INK, 6) + oval(0, 6, 5, 5, DARK) + line('M-10 21Q0 15 11 20', INK, 5),
  // Рестлер
  area('M-28-20L-38-46-12-34ZM28-20L38-46 12-34Z', '#ffd93b') + area(skull, '#9b5cff') + area('M0-37L4-28 14-27 6-20 9-11 0-16-9-11-6-20-14-27-4-28Z', '#ffd93b')
  + [-12, 12].map((x) => oval(x, -3, 13, 12, '#ffd93b')).join('') + eyes(-3, 9) + oval(0, 20, 14, 9, '#c98658') + line('M-7 20Q0 25 7 20', INK, 4),
];

export const face = (kind: number) => `<svg class="face" viewBox="-42 -68 84 110" aria-hidden="true">${FACES[kind % FACES.length]}</svg>`;
/** Перчатка, которая показывает жест. */
export const gloveIcon = '<svg viewBox="-34 -30 66 64" aria-hidden="true"><g stroke="#191a1f" stroke-width="5" stroke-linejoin="round"><path d="M-17 12h26v17h-26z" fill="#fff"/><path d="M-4-24C16-26 27-13 26 2S14 18-4 18-26 11-26-4-16-23-4-24Z" fill="#ff4f4a"/><path d="M-26-2C-32-13-20-20-13-13S-10 4-18 6-24 2-26-2Z" fill="#ff4f4a"/></g></svg>';
