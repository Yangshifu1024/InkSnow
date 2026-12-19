import { useEffect, type ReactNode } from 'react';
import type { SectId } from '@inksnow/shared';

export function CornerOrnaments({ tone = 'gold' }: { tone?: 'gold' | 'bronze' | 'jade' }) {
  const stroke =
    tone === 'jade'
      ? 'rgba(63, 124, 102, 0.72)'
      : tone === 'gold'
        ? 'rgba(202, 150, 56, 0.72)'
        : 'rgba(142, 102, 46, 0.62)';
  const corners = [
    'top-1.5 left-1.5',
    'top-1.5 right-1.5 -scale-x-100',
    'bottom-1.5 left-1.5 -scale-y-100',
    'bottom-1.5 right-1.5 -scale-x-100 -scale-y-100',
  ];

  return (
    <>
      {corners.map((cls, idx) => (
        <svg
          key={idx}
          aria-hidden="true"
          viewBox="0 0 18 18"
          className={`pointer-events-none absolute z-10 h-4 w-4 ${cls}`}
          fill="none"
        >
          <path
            d="M1 13V1H13M1 5.5H5.5V1"
            stroke={stroke}
            strokeWidth="1.4"
            strokeLinecap="square"
          />
          <rect x="4.5" y="4.5" width="2" height="2" fill={stroke} />
        </svg>
      ))}
    </>
  );
}

export function SealStamp({
  text,
  tone = 'vermilion',
  size = 'md',
}: {
  text: string;
  tone?: 'vermilion' | 'azure' | 'gold' | 'jade';
  size?: 'sm' | 'md';
}) {
  const toneCls =
    tone === 'azure'
      ? 'inksnow-seal-azure'
      : tone === 'gold'
        ? 'inksnow-seal-gold'
        : tone === 'jade'
          ? 'inksnow-seal-jade'
          : 'inksnow-seal-vermilion';

  const sizeCls =
    size === 'sm' ? 'px-1.5 py-0.5 text-[10px] leading-tight' : 'px-2 py-1 text-xs leading-tight';

  return <span className={`inksnow-seal ${toneCls} ${sizeCls}`}>{text}</span>;
}

export function SectEmblem({
  sect,
  className = 'h-5 w-5',
}: {
  sect: SectId;
  className?: string;
}) {
  switch (sect) {
    case 'blade':
      // 断雪重刀：厚背宽刃大刀
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path
            d="M19.5 3.5C15 5 11.5 8.2 9.2 12.2L11.8 14.8C16 12.5 18.8 8.8 19.5 3.5Z"
            fill="currentColor"
            fillOpacity="0.22"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M8.4 11.4L12.6 15.6M9.6 14.4L5.2 18.8M4.2 17.8L6.2 19.8"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'sword':
      // 青墨流云剑：双刃修长古剑
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path
            d="M19.8 4.2L16.2 4.8L8.4 12.6L11.4 15.6L19.2 7.8L19.8 4.2Z"
            fill="currentColor"
            fillOpacity="0.2"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path
            d="M7.5 11.5L12.5 16.5M9.5 14.5L5.2 18.8M4 18.5L5.5 20"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'spear':
      // 惊鸿裂空枪：长锋红缨枪
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path
            d="M20 4L15 5.4L16.8 7.2L18.6 9L20 4Z"
            fill="currentColor"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          <path
            d="M16.6 7.4L4.2 19.8M13.6 7.8C13.6 9.5 14.5 10.4 16.2 10.4"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'medic':
      // 悬壶玉扇：开合折扇
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path
            d="M4.2 12.5C6.5 7 17.5 7 19.8 12.5L12 18.8L4.2 12.5Z"
            fill="currentColor"
            fillOpacity="0.2"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M12 18.8V8.4M12 18.8L8.2 9.4M12 18.8L15.8 9.4"
            stroke="currentColor"
            strokeWidth="1.2"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'bow':
      // 追星落月弓：弯弓搭箭
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path
            d="M7 4.2C14.8 6.4 17.6 10.2 17.6 12C17.6 13.8 14.8 17.6 7 19.8"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
          <path
            d="M7 4.2V19.8M5 12H20.5M18 9.5L20.5 12L18 14.5"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'twinblade':
      // 千机双刃：交叉双匕
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
          <path
            d="M5 19L17.5 6.5M19 19L6.5 6.5M5 14.8L9.2 19M19 14.8L14.8 19"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
}

export function FloatingPetals() {
  const petals = [
    { left: '8%', duration: '14s', delay: '0s', size: 12 },
    { left: '19%', duration: '17s', delay: '-5s', size: 10 },
    { left: '31%', duration: '15s', delay: '-9s', size: 13 },
    { left: '44%', duration: '19s', delay: '-3s', size: 11 },
    { left: '56%', duration: '16s', delay: '-11s', size: 12 },
    { left: '68%', duration: '18s', delay: '-6s', size: 10 },
    { left: '79%', duration: '14s', delay: '-2s', size: 13 },
    { left: '90%', duration: '17s', delay: '-8s', size: 11 },
  ];

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {petals.map((p, idx) => (
        <svg
          key={idx}
          viewBox="0 0 20 20"
          className="inksnow-petal absolute -top-6 text-rose-200/75"
          style={{
            left: p.left,
            width: `${p.size}px`,
            height: `${p.size}px`,
            animationDuration: p.duration,
            animationDelay: p.delay,
          }}
        >
          <path
            d="M10 2C13.5 4.2 16 8.2 14.8 12.6C13.8 16 11.2 17.8 10 18.2C8.8 17.8 6.2 16 5.2 12.6C4 8.2 6.5 4.2 10 2Z"
            fill="currentColor"
          />
        </svg>
      ))}
    </div>
  );
}

interface ModalFrameProps {
  title: string;
  subtitle?: ReactNode;
  sealText: string;
  sealTone?: 'vermilion' | 'azure' | 'gold' | 'jade';
  headerActions?: ReactNode;
  onClose: () => void;
  closeLabel?: string;
  maxWidthClass?: string;
  heightClass?: string;
  placement?: 'center' | 'right-dock';
  children: ReactNode;
}

export function ModalFrame({
  title,
  subtitle,
  sealText,
  sealTone = 'vermilion',
  headerActions,
  onClose,
  closeLabel = '关闭',
  maxWidthClass = 'max-w-4xl',
  heightClass,
  placement = 'center',
  children,
}: ModalFrameProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const isRightDock = placement === 'right-dock';

  return (
    <div
      className={
        isRightDock
          ? 'pointer-events-none fixed inset-0 z-40 flex items-center justify-end px-3 pb-4 pt-56 sm:px-5 sm:pb-5'
          : 'inksnow-modal-backdrop pointer-events-auto fixed inset-0 z-40 flex items-center justify-center p-4'
      }
      onMouseDown={(e) => {
        if (!isRightDock && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`inksnow-theme-paper inksnow-fade-up pointer-events-auto relative flex w-full ${maxWidthClass} items-stretch ${heightClass ?? (isRightDock ? 'max-h-[calc(100vh-14.5rem)]' : 'max-h-[88vh]')}`}
      >
        {/* 左侧雕花木轴与青玉轴头 */}
        <div aria-hidden="true" className="inksnow-scroll-roller my-1 hidden sm:block" />

        {/* 中央暖宣纸古卷主体 */}
        <div
          style={{
            backgroundImage:
              "radial-gradient(circle at 18% 12%, rgba(255,252,244,0.72), transparent 56%), linear-gradient(180deg, rgba(248,241,224,0.92), rgba(235,221,191,0.94)), url('./assets/iso/ui/xuan_paper_map_bg.png')",
            backgroundSize: 'auto, auto, 380px 380px',
          }}
          className="inksnow-scroll-modal relative flex min-w-0 flex-1 flex-col overflow-hidden"
        >
          <CornerOrnaments tone="jade" />

          {/* 顶部青绿玉边匾额标题栏 */}
          <div className="relative flex flex-nowrap items-center justify-between gap-3 border-b border-[rgba(107,82,52,0.28)] bg-gradient-to-b from-[#efe3c6]/90 to-[#e7d6b1]/60 px-5 py-3">
            <div className="flex min-w-0 flex-1 items-center">
              <div className="inksnow-plaque-title flex min-w-0 max-w-full items-center gap-2.5 rounded-xl px-3.5 py-1.5">
                <SealStamp text={sealText} tone={sealTone} />
                <div className="min-w-0">
                  <h2 className="font-serif-wuxia truncate text-base font-bold tracking-wider text-[#261c12] sm:text-lg">
                    {title}
                  </h2>
                  {subtitle && (
                    <p className="mt-0.5 break-words text-[11px] leading-snug text-[#665540]">
                      {subtitle}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {headerActions}
              <button
                type="button"
                onClick={onClose}
                title={closeLabel}
                aria-label={closeLabel}
                className="inksnow-close-seal h-9 w-9 shrink-0 rounded-full text-sm font-bold leading-none"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        </div>

        {/* 右侧雕花木轴与青玉轴头 */}
        <div aria-hidden="true" className="inksnow-scroll-roller my-1 hidden sm:block" />
      </div>
    </div>
  );
}
