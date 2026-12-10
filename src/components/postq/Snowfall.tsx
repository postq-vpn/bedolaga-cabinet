import { type CSSProperties, useEffect } from 'react';
import { syncSnowClass, useSnowStore } from '@/store/snow';

interface CssFlake {
  id: number;
  left: number;
  size: number;
  duration: number;
  delay: number;
  drift: number;
  alpha: number;
  blur: boolean;
  mobile: boolean;
}

/**
 * Детерминированный набор снежинок (без Math.random в рендере):
 * разная глубина, скорость, прозрачность и лёгкий боковой снос.
 */
const FLAKES: readonly CssFlake[] = Array.from({ length: 44 }, (_, i) => {
  // Простой псевдослучайный генератор на основе индекса
  const r1 = ((i * 73 + 19) % 97) / 97;
  const r2 = ((i * 41 + 31) % 89) / 89;
  const r3 = ((i * 59 + 11) % 83) / 83;
  const depth = (i % 7) / 6; // 0 = далеко, 1 = близко
  return {
    id: i,
    left: Math.round(r1 * 98 + 1),
    size: Number((2 + depth * 3).toFixed(1)),
    duration: Number((10 + (1 - depth) * 12 + r2 * 4).toFixed(1)),
    delay: Number((-r3 * 22).toFixed(1)),
    drift: Math.round((r2 - 0.5) * 48),
    alpha: Number((0.28 + depth * 0.55).toFixed(2)),
    blur: depth > 0.7,
    mobile: i % 2 === 0,
  };
});

/**
 * Фоновый падающий снег на чистом CSS (`transform: translate3d`).
 * В отличие от `<canvas>`, не вызывает перекомпозицию `backdrop-filter`
 * у фиксированных стеклянных навбаров (CabinetHeader / MobileTabBar).
 */
export function Snowfall() {
  const enabled = useSnowStore((state) => state.enabled);

  useEffect(() => {
    syncSnowClass(enabled);
    return () => {
      syncSnowClass(false);
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden select-none"
    >
      {FLAKES.map((f) => (
        <span
          key={f.id}
          className={f.mobile ? 'rd-snowflake' : 'rd-snowflake hidden sm:block'}
          style={
            {
              left: `${f.left}%`,
              width: `${f.size}px`,
              height: `${f.size}px`,
              opacity: f.alpha,
              animationDuration: `${f.duration}s`,
              animationDelay: `${f.delay}s`,
              filter: f.blur ? 'blur(0.8px)' : undefined,
              '--rd-flake-drift': `${f.drift}px`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
