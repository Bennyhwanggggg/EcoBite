import Svg, { Circle, Line, Path, Polygon, Rect } from 'react-native-svg';

import type { HabitatDomainId } from '../insights/insightsModel';

type IconProps = {
  size?: number;
  /** A colour token from `theme`. Icons have no colour of their own. */
  color: string;
};

export function LeafPairIcon({ size = 20, color }: IconProps) {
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

export function SproutCrestIcon({ size = 22, color }: IconProps) {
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

export function FoodScanIcon({ size = 20, color }: IconProps) {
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

export function HeartLeafIcon({ size = 20, color }: IconProps) {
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

export function ChartBarsIcon({ size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={4.5} y={13} width={3.6} height={6.5} rx={1.2} stroke={color} strokeWidth={1.8} />
      <Rect x={10.2} y={9.5} width={3.6} height={10} rx={1.2} stroke={color} strokeWidth={1.8} />
      <Rect x={15.9} y={5.5} width={3.6} height={14} rx={1.2} stroke={color} strokeWidth={1.8} />
    </Svg>
  );
}

export function GearIcon({ size = 18, color }: IconProps) {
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

export function BellIcon({ size = 19, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6.5 16.5V11C6.5 7.96 8.96 5.5 12 5.5C15.04 5.5 17.5 7.96 17.5 11V16.5L19 18.2H5L6.5 16.5Z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Path
        d="M12 5.5V3.8M10.1 20.4C10.5 21 11.2 21.4 12 21.4C12.8 21.4 13.5 21 13.9 20.4"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function PineTreeIcon({ size = 15, color }: IconProps) {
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

export function WaterDropIcon({ size = 15, color }: IconProps) {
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

export function MountainIcon({ size = 15, color }: IconProps) {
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

export function VolcanoIcon({ size = 15, color }: IconProps) {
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

export function PawIcon({ size = 15, color }: IconProps) {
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

export function SunCycleIcon({ size = 15, color }: IconProps) {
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

export function MoonCrescentIcon({ size = 15, color }: IconProps) {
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

export function CompassResetIcon({ size = 16, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={8} stroke={color} strokeWidth={1.75} />
      <Polygon points="12,7.2 14.5,12.5 12,11.3 9.5,12.5" fill={color} />
      <Polygon points="12,16.8 9.5,11.5 12,12.7 14.5,11.5" fill={color} opacity={0.45} />
    </Svg>
  );
}

export function CameraShutterIcon({ size = 20, color }: IconProps) {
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

export function ArrowRightIcon({ size = 18, color }: IconProps) {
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
  color,
}: {
  domain: HabitatDomainId;
  size?: number;
  color: string;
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

export function PencilNoteIcon({ size = 18, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4.5 19.5L5.4 15.6L15.8 5.2C16.6 4.4 17.9 4.4 18.7 5.2C19.5 6 19.5 7.3 18.7 8.1L8.3 18.5L4.5 19.5Z"
        stroke={color}
        strokeWidth={1.85}
        strokeLinejoin="round"
      />
      <Path d="M14 7L17 10" stroke={color} strokeWidth={1.85} strokeLinecap="round" />
    </Svg>
  );
}

/** A filled triangle for "went up" or "went down". Pair it with a signed number. */
export function TrendArrowIcon({
  direction,
  size = 10,
  color,
}: IconProps & { direction: 'up' | 'down' }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 12 12">
      <Polygon
        points={direction === 'up' ? '6,1.5 11,10 1,10' : '1,2 11,2 6,10.5'}
        fill={color}
        stroke={color}
        strokeWidth={1}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CheckIcon({ size = 14, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5 12.5L10 17.5L19.5 7"
        stroke={color}
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CloseIcon({ size = 14, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 6L18 18M18 6L6 18"
        stroke={color}
        strokeWidth={3}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export function AlertIcon({ size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 5V14" stroke={color} strokeWidth={3.2} strokeLinecap="round" />
      <Circle cx={12} cy={19} r={1.9} fill={color} />
    </Svg>
  );
}

export function PlusIcon({ size = 18, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 5V19M5 12H19" stroke={color} strokeWidth={3} strokeLinecap="round" />
    </Svg>
  );
}

export function MinusIcon({ size = 18, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 12H19" stroke={color} strokeWidth={3} strokeLinecap="round" />
    </Svg>
  );
}

/** An open notebook with a sprig on the page: the Journal. */
export function JournalIcon({ size = 20, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 6.4C10.2 5.2 7.6 4.8 4 5.2V18.2C7.6 17.8 10.2 18.2 12 19.4C13.8 18.2 16.4 17.8 20 18.2V5.2C16.4 4.8 13.8 5.2 12 6.4Z"
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Path d="M12 6.4V19.4" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
      <Path
        d="M14.6 14.2C14.6 11.8 15.9 10.3 17.6 9.9C17.7 12.1 16.6 13.8 14.6 14.2Z"
        fill={color}
        fillOpacity={0.3}
        stroke={color}
        strokeWidth={1.3}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** Growth rings in a cut trunk: what the Journal counts progress in. */
export function RingsIcon({ size = 18, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={1.8} />
      <Circle cx={12} cy={12} r={5.4} stroke={color} strokeWidth={1.5} />
      <Circle cx={12} cy={12} r={1.9} fill={color} />
    </Svg>
  );
}

/** A padlock, for something not yet earned. */
export function LockIcon({ size = 16, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={5.5} y={10.5} width={13} height={9.5} rx={2.4} stroke={color} strokeWidth={1.8} />
      <Path
        d="M8.5 10.5V8C8.5 6.07 10.07 4.5 12 4.5C13.93 4.5 15.5 6.07 15.5 8V10.5"
        stroke={color}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}
