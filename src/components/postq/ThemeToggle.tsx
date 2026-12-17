import { useTheme } from '@/hooks/useTheme';
import { cn } from '@/lib/utils';

/** Moon in the light theme, sun in the dark one; shapes cross-fade (CSS in postq.css). */
export function ThemeIcon({ size = 20, strokeWidth = 2 }: { size?: number; strokeWidth?: number }) {
  return (
    <svg
      aria-hidden
      className="rd-theme-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g className="rd-theme-icon__moon">
        <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2Z" />
      </g>
      <g className="rd-theme-icon__sun">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
      </g>
    </svg>
  );
}

/** Instant theme toggle (no View Transition animation). */
export function useThemeSwitch() {
  const { isDark, toggleTheme, canToggle } = useTheme();
  return { isDark, canToggle, switchTheme: toggleTheme };
}

/** Round 43px button (site header). */
export function ThemeToggleButton({ className }: { className?: string }) {
  const { isDark, canToggle, switchTheme } = useThemeSwitch();
  if (!canToggle) return null;
  return (
    <button
      type="button"
      aria-label={isDark ? 'Включить светлую тему' : 'Включить тёмную тему'}
      aria-pressed={isDark}
      onClick={switchTheme}
      className={cn('rd-icon-btn size-[43px] p-[10px]', className)}
    >
      <ThemeIcon size={23} />
    </button>
  );
}
