import { cn } from "@/lib/utils";
import { getRankLabel, isRedSuit, SUIT_SYMBOLS, type PlayingCard } from "@/lib/spar/sparEngine";

type CardSize = "small" | "regular";

const CARD_SIZE_CLASSES: Record<CardSize, string> = {
  small: "h-16 w-11 rounded-md text-xs",
  regular: "h-24 w-16 rounded-lg text-sm sm:h-28 sm:w-20 sm:text-base",
};

export function SparCardBack({ size = "regular", className }: { size?: CardSize; className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        CARD_SIZE_CLASSES[size],
        "relative shrink-0 overflow-hidden border-2 border-white/80 shadow-md",
        "bg-[repeating-linear-gradient(45deg,#b91c1c_0_6px,#f59e0b_6px_12px,#15803d_12px_18px,#111827_18px_24px)]",
        className,
      )}
    >
      <div className="absolute inset-1.5 rounded-[inherit] border border-white/60 bg-black/20" />
    </div>
  );
}

export function SparPlayingCard({
  card,
  size = "regular",
  isPlayable = false,
  isDimmed = false,
  isHighlighted = false,
  onPlay,
  className,
}: {
  card: PlayingCard;
  size?: CardSize;
  isPlayable?: boolean;
  isDimmed?: boolean;
  isHighlighted?: boolean;
  onPlay?: (card: PlayingCard) => void;
  className?: string;
}) {
  const suitSymbol = SUIT_SYMBOLS[card.suit];
  const rankLabel = getRankLabel(card.rank);
  const isBonusCard = card.rank === 6 || card.rank === 7;

  return (
    <button
      type="button"
      disabled={!isPlayable}
      onClick={() => onPlay?.(card)}
      aria-label={`${rankLabel} of ${card.suit}${isPlayable ? ", playable" : ""}`}
      className={cn(
        CARD_SIZE_CLASSES[size],
        "relative flex shrink-0 select-none flex-col justify-between border bg-white p-1.5 font-bold shadow-md transition-all duration-200",
        isRedSuit(card.suit) ? "text-red-600" : "text-slate-900",
        isPlayable
          ? "cursor-pointer border-amber-400 ring-2 ring-amber-400/70 hover:-translate-y-3 hover:shadow-xl focus-visible:-translate-y-3 focus-visible:outline-none focus-visible:ring-4"
          : "cursor-default border-slate-300",
        isDimmed && "opacity-45 saturate-50",
        isHighlighted && "ring-4 ring-emerald-400",
        "disabled:cursor-default",
        className,
      )}
    >
      <span className="flex flex-col items-start leading-none">
        <span>{rankLabel}</span>
        <span>{suitSymbol}</span>
      </span>
      <span className={cn("self-center leading-none", size === "small" ? "text-lg" : "text-3xl sm:text-4xl")}>{suitSymbol}</span>
      <span className="flex rotate-180 flex-col items-start leading-none">
        <span>{rankLabel}</span>
        <span>{suitSymbol}</span>
      </span>
      {isBonusCard && size === "regular" && (
        <span className="absolute bottom-1 left-1 rounded-full bg-amber-400 px-1 text-[9px] font-black leading-4 text-slate-900 sm:px-1.5 sm:text-[10px]">
          +{card.rank === 6 ? 3 : 2}
        </span>
      )}
    </button>
  );
}
