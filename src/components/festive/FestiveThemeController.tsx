import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { Snowflake } from "lucide-react";
import { Snowfall } from "@/components/festive/Snowfall";
import {
  FESTIVE_THEME_CLASS_NAME,
  SNOWFALL_PREFERENCE_STORAGE_KEY,
  isChristmasSeason,
} from "@/constants/festiveSeason";
import { cn } from "@/lib/utils";
import { safeLocalStorageGet, safeLocalStorageSet } from "@/lib/safeStorage";

function readSnowfallPreference(): boolean {
  return safeLocalStorageGet(SNOWFALL_PREFERENCE_STORAGE_KEY) !== "off";
}

/**
 * Turns the Christmas palette on for the whole app during the season and
 * renders the snowfall, with a small button so visitors can stop the snow.
 */
export function FestiveThemeController() {
  const festiveSeasonIsActive = isChristmasSeason();
  const [snowfallIsEnabled, setSnowfallIsEnabled] = useState(readSnowfallPreference);
  // The admin and agent consoles keep their sidebar footer bottom-left, so the toggle moves to the right there.
  const { pathname } = useLocation();
  const isConsoleRoute = pathname.startsWith("/admin") || pathname === "/agent" || pathname === "/sub-agent";

  useEffect(() => {
    const rootElement = document.documentElement;
    rootElement.classList.toggle(FESTIVE_THEME_CLASS_NAME, festiveSeasonIsActive);
    return () => rootElement.classList.remove(FESTIVE_THEME_CLASS_NAME);
  }, [festiveSeasonIsActive]);

  if (!festiveSeasonIsActive) return null;

  const toggleSnowfall = () => {
    const nextSnowfallState = !snowfallIsEnabled;
    safeLocalStorageSet(SNOWFALL_PREFERENCE_STORAGE_KEY, nextSnowfallState ? "on" : "off");
    setSnowfallIsEnabled(nextSnowfallState);
  };

  return (
    <>
      {snowfallIsEnabled && <Snowfall />}
      <button
        type="button"
        onClick={toggleSnowfall}
        aria-pressed={snowfallIsEnabled}
        aria-label={snowfallIsEnabled ? "Stop the snow" : "Let it snow"}
        title={snowfallIsEnabled ? "Stop the snow" : "Let it snow"}
        className={cn(
          "fixed bottom-[5.5rem] right-3 z-[61] flex h-9 w-9 items-center justify-center rounded-full border shadow-float backdrop-blur transition-all active:scale-95 lg:bottom-5 lg:h-10 lg:w-10",
          isConsoleRoute ? "lg:right-5" : "lg:left-5 lg:right-auto",
          snowfallIsEnabled
            ? "border-primary/30 bg-primary text-primary-foreground"
            : "border-border bg-card/90 text-muted-foreground hover:text-foreground",
        )}
      >
        <Snowflake className={cn("h-4 w-4", snowfallIsEnabled && "animate-[spin_6s_linear_infinite]")} />
      </button>
    </>
  );
}
