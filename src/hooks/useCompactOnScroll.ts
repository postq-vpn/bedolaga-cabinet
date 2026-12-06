import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';

/** Сколько пройти в одну сторону, чтобы панель сменила вид: мелкая дрожь пальца не в счёт. */
const DISTANCE = 12;
/** У самого верха страницы панель всегда полная. */
const TOP_ZONE = 24;

/**
 * Свёрнута ли нижняя панель телефона: при прокрутке вниз — да, вверх — нет,
 * как у таббара iOS. Считается по окну (на телефоне прокручивается оно).
 * Новый экран открывается с полной панелью.
 */
export function useCompactOnScroll(enabled = true): boolean {
  const { pathname } = useLocation();
  const [compact, setCompact] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: сброс именно при смене экрана
  useEffect(() => {
    setCompact(false);
  }, [pathname]);

  useEffect(() => {
    if (!enabled) {
      setCompact(false);
      return;
    }
    // Пружина iOS у краёв страницы даёт scrollY за пределами [0, max] —
    // зажимаем, иначе отскок внизу читался бы как прокрутка вверх.
    const clampedY = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      return Math.min(Math.max(window.scrollY, 0), Math.max(max, 0));
    };
    let lastY = clampedY();
    let run = 0; // путь в текущую сторону: > 0 — вниз, < 0 — вверх
    let frame = 0;

    const update = () => {
      frame = 0;
      const y = clampedY();
      const dy = y - lastY;
      lastY = y;
      if (y <= TOP_ZONE) {
        run = 0;
        setCompact(false);
        return;
      }
      if (dy === 0) return;
      run = Math.sign(dy) === Math.sign(run) ? run + dy : dy;
      if (run > DISTANCE) setCompact(true);
      else if (run < -DISTANCE) setCompact(false);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [enabled]);

  return compact;
}
