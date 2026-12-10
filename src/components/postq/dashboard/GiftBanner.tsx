import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { cn } from '@/lib/utils';
import { useSnowStore } from '@/store/snow';

type BulbTone = 'warm' | 'pink' | 'blue' | 'green';

interface FairyBulb {
  left: string;
  top: number;
  tone: BulbTone;
  delay: string;
  mobile?: boolean;
}

const TONE_CLASS: Record<BulbTone, string> = {
  warm: 'rd-fairy-bulb--warm',
  pink: 'rd-fairy-bulb--pink',
  blue: 'rd-fairy-bulb--blue',
  green: 'rd-fairy-bulb--green',
};

/**
 * Огоньки висят точно на двух дугах провода (viewBox 1000×22,
 * y(t) = 44 * t * (1 - t), центр огонька на +2px ниже нити).
 */
const FAIRY_BULBS: readonly FairyBulb[] = [
  { left: '8%', top: 8, tone: 'warm', delay: '0s', mobile: true },
  { left: '16%', top: 11, tone: 'pink', delay: '-1.1s' },
  { left: '25%', top: 13, tone: 'blue', delay: '-2.2s', mobile: true },
  { left: '34%', top: 11, tone: 'green', delay: '-0.6s' },
  { left: '42%', top: 8, tone: 'warm', delay: '-1.8s', mobile: true },
  { left: '58%', top: 8, tone: 'pink', delay: '-0.4s' },
  { left: '66%', top: 11, tone: 'green', delay: '-1.5s', mobile: true },
  { left: '75%', top: 13, tone: 'warm', delay: '-2.6s' },
  { left: '84%', top: 11, tone: 'blue', delay: '-0.9s', mobile: true },
  { left: '92%', top: 8, tone: 'pink', delay: '-2.0s' },
];

/**
 * Тёплая LED-гирлянда внутри GiftBanner от края до края:
 * провод уходит в левый/правый края и касается верхнего ребра по центру (y=0),
 * нигде не обрывается в воздухе.
 */
function FairyGarland() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 z-[1] h-[22px] select-none"
    >
      <svg viewBox="0 0 1000 22" preserveAspectRatio="none" fill="none" className="h-full w-full">
        <path
          d="M0 0 Q250 22 500 0 Q750 22 1000 0"
          stroke="currentColor"
          strokeWidth="1.25"
          vectorEffect="non-scaling-stroke"
          className="text-[var(--rd-heading)] opacity-25"
        />
      </svg>
      {FAIRY_BULBS.map((bulb) => (
        <span
          key={bulb.left}
          style={{ left: bulb.left, top: `${bulb.top}px`, animationDelay: bulb.delay }}
          className={cn('rd-fairy-bulb', TONE_CLASS[bulb.tone], !bulb.mobile && 'hidden sm:block')}
        />
      ))}
    </div>
  );
}

/**
 * "Дарите PostqVPN родным и близким" — Figma "devices amount" banner.
 * The 3D gift is a large tilted illustration cropped by the card edge, the bow
 * always in view: the right edge on phones, the bottom-left corner from `sm`
 * (the button sits on the right).
 */
export function GiftBanner() {
  const { t } = useTranslation();
  const snowEnabled = useSnowStore((state) => state.enabled);

  return (
    <section className="rd-card relative flex flex-col gap-6 overflow-hidden sm:flex-row sm:items-center sm:pl-32">
      {snowEnabled && <FairyGarland />}
      <img
        src="/redesign/cabinet/gift-3d.webp"
        alt=""
        aria-hidden
        width={128}
        height={128}
        draggable={false}
        decoding="async"
        className="pointer-events-none absolute top-3 -right-8 size-32 rotate-[16deg] select-none sm:top-auto sm:right-auto sm:-bottom-6 sm:-left-4 sm:size-28 sm:-rotate-[14deg]"
      />
      {/* Phones: tall enough that the button starts below the gift, however the text wraps. */}
      <div className="relative flex min-h-28 min-w-0 flex-1 flex-col gap-2 pr-24 sm:min-h-0 sm:pr-0">
        <h2 className="text-balance text-[20px] font-bold leading-6 text-[var(--rd-heading)]">
          {t('postq.dashboard.giftTitle')}
        </h2>
        <p className="rd-p-md text-balance text-[var(--rd-caption)]">
          {t('postq.dashboard.giftText')}
        </p>
      </div>
      <Link to="/gift" className="rd-btn-soft relative w-full shrink-0 sm:w-auto">
        {t('postq.dashboard.giftAction')}
      </Link>
    </section>
  );
}
