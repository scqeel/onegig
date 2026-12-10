import { useMemo } from "react";

const SNOWFLAKE_COUNT = 42;
const SNOWFLAKE_GLYPHS = ["❄", "❅", "❆", "•"];

interface SnowflakeStyle {
  horizontalPositionPercent: number;
  fallDurationSeconds: number;
  fallDelaySeconds: number;
  swayDurationSeconds: number;
  sizeInPixels: number;
  opacity: number;
  glyph: string;
}

function createSnowflakeStyles(): SnowflakeStyle[] {
  return Array.from({ length: SNOWFLAKE_COUNT }, () => ({
    horizontalPositionPercent: Math.random() * 100,
    fallDurationSeconds: 9 + Math.random() * 12,
    // Negative delays start each flake part-way through its fall, so the screen isn't empty on load.
    fallDelaySeconds: -Math.random() * 20,
    swayDurationSeconds: 3 + Math.random() * 4,
    sizeInPixels: 8 + Math.random() * 12,
    opacity: 0.35 + Math.random() * 0.55,
    glyph: SNOWFLAKE_GLYPHS[Math.floor(Math.random() * SNOWFLAKE_GLYPHS.length)],
  }));
}

/** Gentle falling snow drawn over the page. It never blocks clicks and hides for reduced-motion users. */
export function Snowfall() {
  const snowflakeStyles = useMemo(createSnowflakeStyles, []);

  return (
    <div aria-hidden="true" className="festive-snowfall pointer-events-none fixed inset-0 z-[60] overflow-hidden">
      {snowflakeStyles.map((snowflake, snowflakeIndex) => (
        <span
          key={snowflakeIndex}
          className="festive-snowflake"
          style={{
            left: `${snowflake.horizontalPositionPercent}%`,
            fontSize: `${snowflake.sizeInPixels}px`,
            opacity: snowflake.opacity,
            animationDuration: `${snowflake.fallDurationSeconds}s`,
            animationDelay: `${snowflake.fallDelaySeconds}s`,
          }}
        >
          <span className="festive-snowflake-sway" style={{ animationDuration: `${snowflake.swayDurationSeconds}s` }}>
            {snowflake.glyph}
          </span>
        </span>
      ))}
    </div>
  );
}
