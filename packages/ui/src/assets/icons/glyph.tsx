import type { ReactNode, SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number | string };

// Keep the SVG intrinsic size independent of the surrounding button's hit area.
export function glyph(name: string, viewBox: string, paths: ReactNode) {
  function Icon({ size = 16, ...props }: IconProps) {
    return (
      <svg
        aria-hidden={
          props["aria-label"] || props["aria-labelledby"] ? undefined : true
        }
        data-icon={name}
        width={size}
        height={size}
        viewBox={viewBox}
        fill="currentColor"
        {...props}
      >
        {paths}
      </svg>
    );
  }
  Icon.displayName = name;
  return Icon;
}
