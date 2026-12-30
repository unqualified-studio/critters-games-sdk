import type { Lang } from '../lang.ts';
import type { Access } from '../types.ts';

type HostText = {
  exit: string; slow: string; offline: string; waiting(names: string): string;
  allow: string; later: string; access: Record<Access, [asks: (title: string) => string, why: string]>;
  sent: string; saved: string; seek: string; play: string; pause: string;
  videoReady: string; pictureReady: string; failed: string; share: string; save: string; close: string;
};

/** Всё, что платформа пишет поверх игры. */
export const TEXT: Record<Lang, HostText> = {
  en: {
    exit: 'Leave', slow: 'The game is taking a while to open', offline: 'No connection. Reconnecting…', waiting: (names) => `Waiting for ${names}`,
    allow: 'Allow', later: 'Not now',
    access: {
      microphone: [(t) => `“${t}” wants to use the microphone`, 'The game hears sound only while it is open on the screen.'],
      camera: [(t) => `“${t}” wants to use the camera`, 'The game sees the picture only while it is open on the screen.'],
      motion: [(t) => `“${t}” wants to use motion sensors`, 'The game will know how you tilt and move your phone.'],
      location: [(t) => `“${t}” wants to know your location`, 'The game will learn where you are just once.'],
    },
    sent: 'Sent', saved: 'Saved to downloads', seek: 'Seek', play: 'Play', pause: 'Pause',
    videoReady: 'Your video is ready', pictureReady: 'Your picture is ready', failed: 'That didn’t work. Try again', share: 'Share', save: 'Save', close: 'Close',
  },
  ru: {
    exit: 'Выйти', slow: 'Игра долго не открывается', offline: 'Нет связи. Переподключаемся…', waiting: (names) => `Ждём: ${names}`,
    allow: 'Разрешить', later: 'Не сейчас',
    access: {
      microphone: [(t) => `«${t}» просит микрофон`, 'Игра слышит звук, только пока открыта на экране.'],
      camera: [(t) => `«${t}» просит камеру`, 'Игра видит изображение, только пока открыта на экране.'],
      motion: [(t) => `«${t}» просит датчики движения`, 'Игра узнает, как вы наклоняете и двигаете телефон.'],
      location: [(t) => `«${t}» просит геопозицию`, 'Игра один раз узнает, где вы сейчас.'],
    },
    sent: 'Отправлено', saved: 'Файл в загрузках', seek: 'Перемотка', play: 'Смотреть', pause: 'Пауза',
    videoReady: 'Видео готово', pictureReady: 'Картинка готова', failed: 'Не получилось. Попробуйте ещё раз', share: 'Поделиться', save: 'Сохранить', close: 'Закрыть',
  },
  uz: {
    exit: 'Chiqish', slow: 'Oʻyin uzoq ochilyapti', offline: 'Aloqa yoʻq. Qayta ulanyapmiz…', waiting: (names) => `Kutyapmiz: ${names}`,
    allow: 'Ruxsat berish', later: 'Hozir emas',
    access: {
      microphone: [(t) => `“${t}” mikrofonga ruxsat soʻrayapti`, 'Oʻyin faqat ekranda ochiq turganda ovozni eshitadi.'],
      camera: [(t) => `“${t}” kameraga ruxsat soʻrayapti`, 'Oʻyin faqat ekranda ochiq turganda tasvirni koʻradi.'],
      motion: [(t) => `“${t}” harakat sensorlariga ruxsat soʻrayapti`, 'Oʻyin telefonni qanday egib, qimirlatayotganingizni biladi.'],
      location: [(t) => `“${t}” joylashuvingizni soʻrayapti`, 'Oʻyin hozir qayerdaligingizni bir marta biladi.'],
    },
    sent: 'Yuborildi', saved: 'Fayl yuklanmalarda', seek: 'Oldinga yoki orqaga oʻtkazish', play: 'Koʻrish', pause: 'Pauza',
    videoReady: 'Video tayyor', pictureReady: 'Rasm tayyor', failed: 'Boʻlmadi. Yana urinib koʻring', share: 'Ulashish', save: 'Saqlash', close: 'Yopish',
  },
};
