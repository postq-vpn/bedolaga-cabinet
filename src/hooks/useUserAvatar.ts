import { useCallback, useMemo, useState } from 'react';
import { initDataUser } from '@telegram-apps/sdk-react';

// Аватар — фото профиля Telegram из initData Mini App (photo_url). Других
// источников нет: если Telegram фото не прислал, вход с сайта или картинка не
// загрузилась — рисуется заглушка.

function readInitDataPhoto(): string | null {
  try {
    return initDataUser()?.photo_url ?? null;
  } catch {
    // Не в Telegram или initData недоступен.
    return null;
  }
}

/**
 * Вызывается при старте, до первой отрисовки: photo_url известен сразу, так что
 * картинка качается, пока грузятся словари и профиль, и к появлению шапки уже
 * лежит в кэше браузера.
 */
export function preloadTelegramAvatar() {
  const url = readInitDataPhoto();
  if (!url) return;
  const img = new Image();
  img.referrerPolicy = 'no-referrer';
  img.fetchPriority = 'high';
  img.src = url;
}

export interface UserAvatar {
  /** Что показывать сейчас; null — рисовать заглушку. */
  src: string | null;
  /** Повесить на <img onError>: картинка не загрузилась — заглушка. */
  onError: () => void;
}

export function useUserAvatar(): UserAvatar {
  const photo = useMemo(readInitDataPhoto, []);
  const [failed, setFailed] = useState(false);
  const onError = useCallback(() => setFailed(true), []);
  return { src: failed ? null : photo, onError };
}
