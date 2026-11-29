import Svg, { Circle, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg';

import type { HabitatDomainId } from '../insights/insightsModel';
import type { DietShares } from '../attributes/types';

type IconProps = {
  size?: number;
  color?: string;
};

export function LeafPairIcon({ size = 20, color = '#F2F6F3' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 20V11M12 13C12 8.2 15.6 5 20.5 5C20.5 9.8 17.2 13 12 13Z"
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M12 15C7.6 15 4.2 11.8 4 7.5C8.5 7.5 12 10.6 12 15Z"
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function SproutCrestIcon({ size = 22, color = '#5FA86B' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 21V10"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
      />
      <Path
        d="M12 12C12 7 16 4 20.5 4.5C20.2 9.2 16.8 12 12 12Z"
        fill={color}
        fillOpacity={0.25}
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Path
        d="M12 14C7.8 14 4.5 11.2 4 6.8C8.4 6.6 12 9.6 12 14Z"
        fill={color}
        fillOpacity={0.25}
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function FoodScanIcon({ size = 20, color = '#F2F6F3' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 8V6C4 4.9 4.9 4 6 4H8M16 4H18C19.1 4 20 4.9 20 6V8M20 16V18C20 19.1 19.1 20 18 20H16M8 20H6C4.9 20 4 19.1 4 18V16"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
      <Path
        d="M9.5 15.5C9.5 11.5 12.2 8.8 15.8 8.5C15.5 12.2 13 15.5 9.5 15.5Z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Path
        d="M14.5 7.2L16.8 6M12 13L8.5 16.5"
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function HeartLeafIcon({ size = 20, color = '#F2F6F3' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 20.4C12 20.4 4.5 15.4 4.5 9.6C4.5 6.9 6.6 4.8 9.2 4.8C10.7 4.8 12 5.6 12 5.6C12 5.6 13.3 4.8 14.8 4.8C17.4 4.8 19.5 6.9 19.5 9.6C19.5 15.4 12 20.4 12 20.4Z"
        stroke={color}
        strokeWidth={1.85}
        strokeLinejoin="round"
      />
      <Path
        d="M9.5 12.2H11.1L12.1 10.2L13.3 13.8L14.3 12.2H15.6"
        stroke={color}
        strokeWidth={1.65}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function ChartBarsIcon({ size = 20, color = '#F2F6F3' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={4.5} y={13} width={3.6} height={6.5} rx={1.2} stroke={color} strokeWidth={1.8} />
      <Rect x={10.2} y={9.5} width={3.6} height={10} rx={1.2} stroke={color} strokeWidth={1.8} />
      <Rect x={15.9} y={5.5} width={3.6} height={14} rx={1.2} stroke={color} strokeWidth={1.8} />
    </Svg>
  );
}

export function GearIcon({ size = 18, color = '#F2F6F3' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={3.4} stroke={color} strokeWidth={1.8} />
      <Path
        d="M12 3.5V5.6M12 18.4V20.5M3.5 12H5.6M18.4 12H20.5M6 6L7.5 7.5M16.5 16.5L18 18M18 6L16.5 7.5M7.5 16.5L6 18"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function PineTreeIcon({ size = 15, color = '#A8C96B' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Polygon
        points="12,3 5.5,12 9.2,12 4.5,18 19.5,18 14.8,12 18.5,12"
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Line x1={12} y1={18} x2={12} y2={21.5} stroke={color} strokeWidth={1.9} strokeLinecap="round" />
    </Svg>
  );
}

export function WaterDropIcon({ size = 15, color = '#3A8BB8' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3.5C12 3.5 6 10.4 6 14.6C6 17.9 8.7 20.5 12 20.5C15.3 20.5 18 17.9 18 14.6C18 10.4 12 3.5 12 3.5Z"
        stroke={color}
        strokeWidth={1.85}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function MountainIcon({ size = 15, color = '#D7E8F2' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Polygon
        points="3,19.5 10.2,6.5 15.2,15 17.5,11.2 21.5,19.5"
        stroke={color}
        strokeWidth={1.85}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function VolcanoIcon({ size = 15, color = '#E07A5F' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 20L9.2 9.5H14.8L20 20H4Z"
        stroke={color}
        strokeWidth={1.85}
        strokeLinejoin="round"
      />
      <Path
        d="M10.2 6.5C10.2 4.8 11.8 4 12 3M13.8 6.8C14.6 5.4 15.8 5 16.5 4.2"
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function PawIcon({ size = 15, color = '#A8C96B' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={7.2} cy={8.5} r={1.8} fill={color} />
      <Circle cx={12} cy={6.8} r={1.8} fill={color} />
      <Circle cx={16.8} cy={8.5} r={1.8} fill={color} />
      <Path
        d="M8 15.8C8 13.2 9.8 11.5 12 11.5C14.2 11.5 16 13.2 16 15.8C16 17.6 14.5 18.6 12 18.6C9.5 18.6 8 17.6 8 15.8Z"
        fill={color}
      />
    </Svg>
  );
}

export function SunCycleIcon({ size = 15, color = '#E8C547' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={4.2} stroke={color} strokeWidth={1.8} />
      <Path
        d="M12 3.5V5.5M12 18.5V20.5M3.5 12H5.5M18.5 12H20.5M6.2 6.2L7.6 7.6M16.4 16.4L17.8 17.8M17.8 6.2L16.4 7.6M7.6 16.4L6.2 17.8"
        stroke={color}
        strokeWidth={1.7}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function MoonCrescentIcon({ size = 15, color = '#A8D0E6' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"
        fill={color}
        fillOpacity={0.18}
        stroke={color}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CompassResetIcon({ size = 16, color = '#F2F6F3' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={8} stroke={color} strokeWidth={1.75} />
      <Polygon points="12,7.2 14.5,12.5 12,11.3 9.5,12.5" fill={color} />
      <Polygon points="12,16.8 9.5,11.5 12,12.7 14.5,11.5" fill={color} opacity={0.45} />
    </Svg>
  );
}

export function CameraShutterIcon({ size = 20, color = '#FFFFFF' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 8.5C4 7.4 4.9 6.5 6 6.5H8.2L9.6 4.5H14.4L15.8 6.5H18C19.1 6.5 20 7.4 20 8.5V17.5C20 18.6 19.1 19.5 18 19.5H6C4.9 19.5 4 18.6 4 17.5V8.5Z"
        stroke={color}
        strokeWidth={1.85}
        strokeLinejoin="round"
      />
      <Circle cx={12} cy={13} r={3.4} stroke={color} strokeWidth={1.85} />
    </Svg>
  );
}

export function LockLinkIcon({ size = 16, color = '#5C534C' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={5.5} y={11} width={13} height={9.5} rx={2.2} stroke={color} strokeWidth={1.8} />
      <Path
        d="M8.5 11V8C8.5 6.1 10.1 4.5 12 4.5C13.9 4.5 15.5 6.1 15.5 8V11"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function ArrowRightIcon({ size = 18, color = '#FFFFFF' }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5 12H19M13.5 6.5L19 12L13.5 17.5"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function DomainHabitatIcon({
  domain,
  size = 17,
  color = '#2F6B4F',
}: {
  domain: HabitatDomainId;
  size?: number;
  color?: string;
}) {
  if (domain === 'water') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path
          d="M3.5 12C6.5 8 11.5 7.5 16.5 12C11.5 16.5 6.5 16 3.5 12Z"
          stroke={color}
          strokeWidth={1.85}
          strokeLinejoin="round"
        />
        <Polygon points="16.5,12 20.5,8.8 20.5,15.2" stroke={color} strokeWidth={1.75} strokeLinejoin="round" />
      </Svg>
    );
  }
  if (domain === 'amphibious') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Circle cx={12} cy={12.5} r={5.2} stroke={color} strokeWidth={1.85} />
        <Path
          d="M12 7.3V4.5M7.2 10L4.8 8.5M16.8 10L19.2 8.5M7.2 15.2L4.8 16.8M16.8 15.2L19.2 16.8"
          stroke={color}
          strokeWidth={1.75}
          strokeLinecap="round"
        />
      </Svg>
    );
  }
  if (domain === 'sky') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path
          d="M3.5 14C6.5 9.5 10.2 9.5 12 12.2C13.8 9.5 17.5 9.5 20.5 14"
          stroke={color}
          strokeWidth={1.95}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  return <PawIcon size={size} color={color} />;
}

export function FoodGroupGlyph({
  group,
  size = 18,
  color = '#2F6B4F',
}: {
  group: keyof DietShares;
  size?: number;
  color?: string;
}) {
  if (group === 'plants') return <SproutCrestIcon size={size} color={color} />;
  if (group === 'seafood') return <DomainHabitatIcon domain="water" size={size} color={color} />;
  if (group === 'processed') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Polyline
          points="13,3.5 6.5,13 12,13 11,20.5 17.5,11 12,11 13,3.5"
          stroke={color}
          strokeWidth={1.85}
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  if (group === 'dairy') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <Path
          d="M12 4.5C8.5 4.5 6.5 9.2 6.5 13.5C6.5 17 8.9 19.5 12 19.5C15.1 19.5 17.5 17 17.5 13.5C17.5 9.2 15.5 4.5 12 4.5Z"
          stroke={color}
          strokeWidth={1.85}
        />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6.5 9.5C6.5 6.8 9 5 12.5 5C16.2 5 18.5 7.4 18.5 10.6C18.5 14.5 14.8 18.5 10.2 18.5C7.8 18.5 6.5 16.8 6.5 14.5V9.5Z"
        stroke={color}
        strokeWidth={1.85}
      />
      <Circle cx={13.5} cy={10.2} r={1.8} stroke={color} strokeWidth={1.6} />
    </Svg>
  );
}
