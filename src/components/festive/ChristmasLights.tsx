import { cn } from "@/lib/utils";

const BULB_COLOR_CLASS_NAMES = ["festive-bulb-red", "festive-bulb-gold", "festive-bulb-green", "festive-bulb-blue"];

/** A string of twinkling fairy lights that hangs along the top of a section. */
export function ChristmasLights({ bulbCount = 28, className }: { bulbCount?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cn("festive-lights pointer-events-none", className)}>
      {Array.from({ length: bulbCount }, (_, bulbIndex) => (
        <span
          key={bulbIndex}
          className={cn("festive-bulb", BULB_COLOR_CLASS_NAMES[bulbIndex % BULB_COLOR_CLASS_NAMES.length])}
          style={{ animationDelay: `${(bulbIndex % 7) * 0.35}s` }}
        />
      ))}
    </div>
  );
}
