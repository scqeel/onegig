import { useId } from "react";
import { cn } from "@/lib/utils";
import {
  getRankLabel,
  isRedSuit,
  type CardRank,
  type CardSuit,
  type PlayingCard,
} from "@/lib/spar/sparEngine";

type CardSize = "small" | "regular" | "large";

const CARD_SIZE_CLASSES: Record<CardSize, string> = {
  small: "w-[46px] h-[64px] sm:w-[54px] sm:h-[76px] rounded-[6px]",
  regular: "w-[58px] h-[82px] min-[390px]:w-[64px] min-[390px]:h-[90px] sm:w-[78px] sm:h-[110px] md:w-[86px] md:h-[120px] rounded-[7px]",
  large: "w-[74px] h-[104px] sm:w-[88px] sm:h-[124px] rounded-[8px]",
};

interface PipPos {
  x: number;
  y: number;
  flip?: boolean;
}

const PIP_LAYOUTS: Partial<Record<CardRank, PipPos[]>> = {
  6: [
    { x: 35, y: 30 }, { x: 65, y: 30 },
    { x: 35, y: 70 }, { x: 65, y: 70 },
    { x: 35, y: 110, flip: true }, { x: 65, y: 110, flip: true },
  ],
  7: [
    { x: 35, y: 30 }, { x: 65, y: 30 },
    { x: 50, y: 50 },
    { x: 35, y: 70 }, { x: 65, y: 70 },
    { x: 35, y: 110, flip: true }, { x: 65, y: 110, flip: true },
  ],
  8: [
    { x: 35, y: 30 }, { x: 65, y: 30 },
    { x: 50, y: 50 },
    { x: 35, y: 70 }, { x: 65, y: 70 },
    { x: 50, y: 90, flip: true },
    { x: 35, y: 110, flip: true }, { x: 65, y: 110, flip: true },
  ],
  9: [
    { x: 35, y: 27 }, { x: 65, y: 27 },
    { x: 35, y: 55 }, { x: 65, y: 55 },
    { x: 50, y: 70 },
    { x: 35, y: 85, flip: true }, { x: 65, y: 85, flip: true },
    { x: 35, y: 113, flip: true }, { x: 65, y: 113, flip: true },
  ],
  10: [
    { x: 35, y: 26 }, { x: 65, y: 26 },
    { x: 50, y: 41 },
    { x: 35, y: 55 }, { x: 65, y: 55 },
    { x: 35, y: 85, flip: true }, { x: 65, y: 85, flip: true },
    { x: 50, y: 99, flip: true },
    { x: 35, y: 114, flip: true }, { x: 65, y: 114, flip: true },
  ],
};

/** Crisp centered suit SVG shape anchored around (0, 0) in a ~20x20 box. */
function SuitGlyph({
  suit,
  x,
  y,
  scale = 1,
  flip = false,
  fill,
}: {
  suit: CardSuit;
  x: number;
  y: number;
  scale?: number;
  flip?: boolean;
  fill: string;
}) {
  const transform = `translate(${x} ${y}) scale(${scale})${flip ? " rotate(180)" : ""}`;
  switch (suit) {
    case "hearts":
      return (
        <path
          transform={transform}
          fill={fill}
          d="M0 9.5 C-1 8 -9 2.2 -9 -3.2 C-9 -7.2 -5.8 -9.5 -2.8 -9.5 C-0.9 -9.5 0 -8 0 -6.8 C0 -8 0.9 -9.5 2.8 -9.5 C5.8 -9.5 9 -7.2 9 -3.2 C9 2.2 1 8 0 9.5 Z"
        />
      );
    case "diamonds":
      return (
        <path
          transform={transform}
          fill={fill}
          d="M0 -10.5 L8.2 0 L0 10.5 L-8.2 0 Z"
        />
      );
    case "spades":
      return (
        <path
          transform={transform}
          fill={fill}
          d="M0 -10.5 C1.5 -8 9 -1.5 9 3.2 C9 6.6 6.2 8.2 3.6 8.2 C2 8.2 1 7.4 0.6 6.5 L2.6 10.5 L-2.6 10.5 L-0.6 6.5 C-1 7.4 -2 8.2 -3.6 8.2 C-6.2 8.2 -9 6.6 -9 3.2 C-9 -1.5 -1.5 -8 0 -10.5 Z"
        />
      );
    case "clubs":
      return (
        <g transform={transform} fill={fill}>
          <circle cx="0" cy="-5.2" r="4.4" />
          <circle cx="-4.8" cy="1.8" r="4.4" />
          <circle cx="4.8" cy="1.8" r="4.4" />
          <path d="M-1.2 2 L1.2 2 L2.8 10.2 L-2.8 10.2 Z" />
        </g>
      );
  }
}

/** Traditional double-headed royal court illustration for J, Q, K. */
function CourtArtwork({ rank, suit, color }: { rank: 11 | 12 | 13; suit: CardSuit; color: string }) {
  const redAccent = "#cc1f2f";
  const blueAccent = "#1d4ed8";
  const goldAccent = "#eab308";
  const skinTone = "#fde6c4";

  const renderHalfFigure = (flipped: boolean) => (
    <g transform={flipped ? "translate(100 140) rotate(180)" : undefined}>
      {/* Royal cloak / shoulders */}
      <path d="M24 70 L28 50 Q50 44 72 50 L76 70 Z" fill={redAccent} />
      <path d="M35 70 L39 50 Q50 47 61 50 L65 70 Z" fill={blueAccent} />
      {/* Gold sash & collar trim */}
      <path d="M33 52 L64 70 L57 70 L28 54 Z" fill={goldAccent} opacity="0.92" />
      <path d="M38 50 Q50 56 62 50" fill="none" stroke={goldAccent} strokeWidth="2" />
      {/* Collar ruffles */}
      <ellipse cx="50" cy="49" rx="10" ry="3.2" fill="#ffffff" stroke="#cbd5e1" strokeWidth="0.7" />
      {/* Face */}
      <ellipse cx="50" cy="39" rx="8.2" ry="9.5" fill={skinTone} stroke="#b45309" strokeWidth="0.7" />
      {/* Hair / beard details */}
      {rank === 13 && (
        <>
          <path d="M42 40 Q50 51 58 40 Q56 46 50 48 Q44 46 42 40 Z" fill="#d97706" />
          <path d="M41 35 Q40 42 43 44 M59 35 Q60 42 57 44" stroke="#d97706" strokeWidth="2.2" fill="none" />
        </>
      )}
      {rank === 12 && (
        <path d="M41 36 Q39 45 43 48 M59 36 Q61 45 57 48" stroke="#92400e" strokeWidth="2.4" fill="none" />
      )}
      {rank === 11 && (
        <path d="M41 36 Q40 42 42 45 M59 36 Q60 42 58 45" stroke="#78350f" strokeWidth="2" fill="none" />
      )}
      {/* Eyes & subtle smile */}
      <circle cx="47.2" cy="38.5" r="0.9" fill="#1e293b" />
      <circle cx="52.8" cy="38.5" r="0.9" fill="#1e293b" />
      <path d="M48 42.5 Q50 44 52 42.5" fill="none" stroke="#9a3412" strokeWidth="0.8" strokeLinecap="round" />

      {/* Headgear: Crown (K), Tiara (Q), Feathered Cap (J) */}
      {rank === 13 && (
        <g>
          <path d="M40 31 L42 22 L46.5 27 L50 20.5 L53.5 27 L58 22 L60 31 Z" fill={goldAccent} stroke="#92400e" strokeWidth="0.8" />
          <rect x="40" y="30" width="20" height="3" rx="1" fill={redAccent} />
          <circle cx="50" cy="20.5" r="1.2" fill={redAccent} />
        </g>
      )}
      {rank === 12 && (
        <g>
          <path d="M41 31 L44 23 L48 28 L50 22 L52 28 L56 23 L59 31 Z" fill={goldAccent} stroke="#92400e" strokeWidth="0.8" />
          <circle cx="50" cy="22" r="1.3" fill={blueAccent} />
          <circle cx="44" cy="23.5" r="1" fill={redAccent} />
          <circle cx="56" cy="23.5" r="1" fill={redAccent} />
        </g>
      )}
      {rank === 11 && (
        <g>
          <path d="M40 32 Q50 23 60 32 Z" fill={blueAccent} stroke={goldAccent} strokeWidth="1" />
          <path d="M55 26 Q64 21 63 29" fill="none" stroke={redAccent} strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}

      {/* Corner suit emblem & scepter/flower */}
      <SuitGlyph suit={suit} x={30} y={32} scale={0.62} fill={color} />
      {rank === 13 && <line x1="69" y1="24" x2="69" y2="56" stroke={goldAccent} strokeWidth="2" strokeLinecap="round" />}
      {rank === 12 && <circle cx="69" cy="36" r="4.2" fill={redAccent} stroke={goldAccent} strokeWidth="1.2" />}
      {rank === 11 && <path d="M68 24 L72 32 L68 35 L68 56" fill="none" stroke="#64748b" strokeWidth="1.8" strokeLinecap="round" />}
    </g>
  );

  return (
    <g>
      {/* Ornate inner court frame */}
      <rect x="21" y="17" width="58" height="106" rx="3" fill="#fffdf7" stroke="#d97706" strokeWidth="1.2" />
      <rect x="23" y="19" width="54" height="102" rx="2" fill="none" stroke={blueAccent} strokeWidth="0.6" opacity="0.5" />
      {renderHalfFigure(false)}
      {renderHalfFigure(true)}
      {/* Center divider ribbon */}
      <line x1="23" y1="70" x2="77" y2="70" stroke={goldAccent} strokeWidth="1.6" />
      <SuitGlyph suit={suit} x={50} y={70} scale={0.55} fill={color} />
    </g>
  );
}

/** Classic ornate blue Bicycle-style playing card back. */
export function SparCardBack({ size = "regular", className }: { size?: CardSize; className?: string }) {
  const patternId = useId();
  return (
    <div
      aria-hidden="true"
      className={cn(
        CARD_SIZE_CLASSES[size],
        "relative shrink-0 overflow-hidden bg-white shadow-[0_3px_10px_rgba(0,0,0,0.35)] ring-1 ring-black/15",
        className,
      )}
    >
      <svg viewBox="0 0 100 140" className="h-full w-full" aria-hidden="true">
        <defs>
          <pattern id={patternId} width="10" height="10" patternUnits="userSpaceOnUse">
            <path d="M5 0 L10 5 L5 10 L0 5 Z" fill="none" stroke="#93c5fd" strokeWidth="0.7" opacity="0.55" />
            <circle cx="5" cy="5" r="1" fill="#dbeafe" opacity="0.6" />
          </pattern>
        </defs>
        <rect x="0" y="0" width="100" height="140" rx="6" fill="#ffffff" />
        <rect x="6" y="6" width="88" height="128" rx="4" fill="#1e3a8a" />
        <rect x="10" y="10" width="80" height="120" rx="3" fill={`url(#${patternId})`} stroke="#bfdbfe" strokeWidth="1.2" />
        <rect x="14" y="14" width="72" height="112" rx="2" fill="none" stroke="#93c5fd" strokeWidth="0.8" strokeDasharray="3 2" />
        {/* Corner flourishes */}
        <circle cx="19" cy="19" r="3" fill="#eff6ff" opacity="0.85" />
        <circle cx="81" cy="19" r="3" fill="#eff6ff" opacity="0.85" />
        <circle cx="19" cy="121" r="3" fill="#eff6ff" opacity="0.85" />
        <circle cx="81" cy="121" r="3" fill="#eff6ff" opacity="0.85" />
        {/* Center ornate medallion */}
        <ellipse cx="50" cy="70" rx="22" ry="30" fill="#1d4ed8" stroke="#dbeafe" strokeWidth="1.6" />
        <ellipse cx="50" cy="70" rx="16" ry="23" fill="#1e3a8a" stroke="#93c5fd" strokeWidth="1" />
        <path d="M50 54 L60 70 L50 86 L40 70 Z" fill="#eff6ff" opacity="0.9" />
        <path d="M50 60 L56 70 L50 80 L44 70 Z" fill="#1d4ed8" />
        <circle cx="50" cy="70" r="2.8" fill="#fde047" />
      </svg>
    </div>
  );
}

export function SparPlayingCard({
  card,
  size = "regular",
  isPlayable = false,
  isHighlighted = false,
  onPlay,
  onBlockedClick,
  className,
}: {
  card: PlayingCard;
  size?: CardSize;
  isPlayable?: boolean;
  isHighlighted?: boolean;
  onPlay?: (card: PlayingCard) => void;
  onBlockedClick?: (card: PlayingCard) => void;
  className?: string;
}) {
  const rankLabel = getRankLabel(card.rank);
  const red = isRedSuit(card.suit);
  const inkColor = red ? "#d31926" : "#111827";
  const pipPositions = PIP_LAYOUTS[card.rank];
  const isCourt = card.rank === 11 || card.rank === 12 || card.rank === 13;
  const isAce = card.rank === 14;
  const interactive = Boolean(onPlay || onBlockedClick);

  const handleClick = () => {
    if (isPlayable) {
      onPlay?.(card);
    } else {
      onBlockedClick?.(card);
    }
  };

  return (
    <button
      type="button"
      disabled={!interactive}
      onClick={handleClick}
      aria-label={`${rankLabel} of ${card.suit}${isPlayable ? ", playable" : ""}`}
      className={cn(
        CARD_SIZE_CLASSES[size],
        "relative block shrink-0 select-none overflow-hidden bg-white p-0 shadow-[0_4px_12px_rgba(0,0,0,0.32)] ring-1 ring-black/15 transition-all duration-200",
        isPlayable &&
          "cursor-pointer hover:-translate-y-3 hover:shadow-[0_12px_24px_rgba(0,0,0,0.4)] focus-visible:-translate-y-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 active:scale-95",
        !isPlayable && interactive && "cursor-pointer",
        !interactive && "cursor-default",
        isHighlighted && "ring-4 ring-amber-300 shadow-[0_0_24px_rgba(252,211,77,0.65)]",
        className,
      )}
    >
      <svg viewBox="0 0 100 140" className="h-full w-full" aria-hidden="true">
        <rect x="0" y="0" width="100" height="140" rx="6" fill="#ffffff" />

        {/* Top-left corner rank & suit */}
        <g fill={inkColor}>
          <text
            x="11.5"
            y="20"
            textAnchor="middle"
            fontSize={rankLabel.length > 1 ? "14.5" : "16.5"}
            fontWeight="800"
            fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
            letterSpacing={rankLabel.length > 1 ? "-0.8" : "0"}
          >
            {rankLabel}
          </text>
          <SuitGlyph suit={card.suit} x={11.5} y={30.5} scale={0.56} fill={inkColor} />
        </g>

        {/* Bottom-right inverted corner rank & suit */}
        <g transform="translate(100 140) rotate(180)" fill={inkColor}>
          <text
            x="11.5"
            y="20"
            textAnchor="middle"
            fontSize={rankLabel.length > 1 ? "14.5" : "16.5"}
            fontWeight="800"
            fontFamily="ui-sans-serif, system-ui, -apple-system, sans-serif"
            letterSpacing={rankLabel.length > 1 ? "-0.8" : "0"}
          >
            {rankLabel}
          </text>
          <SuitGlyph suit={card.suit} x={11.5} y={30.5} scale={0.56} fill={inkColor} />
        </g>

        {/* Center face artwork */}
        {pipPositions &&
          pipPositions.map((pip, idx) => (
            <SuitGlyph
              key={idx}
              suit={card.suit}
              x={pip.x}
              y={pip.y}
              scale={card.rank >= 9 ? 0.92 : 1.02}
              flip={pip.flip}
              fill={inkColor}
            />
          ))}

        {isAce && (
          <g>
            <SuitGlyph suit={card.suit} x={50} y={70} scale={2.5} fill={inkColor} />
          </g>
        )}

        {isCourt && <CourtArtwork rank={card.rank as 11 | 12 | 13} suit={card.suit} color={inkColor} />}
      </svg>
    </button>
  );
}
