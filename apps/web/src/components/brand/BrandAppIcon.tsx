import { BRAND_APP_ICON, BRAND_LOGO_ALT } from '@/lib/branding';

type Props = {
  className?: string;
  /** Intrinsic size hints for layout (CSS can still scale via className). */
  width?: number;
  height?: number;
};

/**
 * App mark from `public/icon.svg`.
 * Uses a plain &lt;img&gt; so SVG is not routed through next/image (avoids broken icons in production).
 */
export function BrandAppIcon({ className, width = 32, height = 32 }: Props) {
  return (
    <img
      src={BRAND_APP_ICON}
      alt={BRAND_LOGO_ALT}
      width={width}
      height={height}
      className={className}
      decoding="async"
    />
  );
}
