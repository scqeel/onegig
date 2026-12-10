/**
 * Controls the Christmas theme. By default it switches itself on from
 * 1 December and off after 6 January (Epiphany), so nothing needs to be
 * reverted by hand once the holidays are over.
 *
 * Set VITE_FESTIVE_THEME to "on" or "off" to force it either way.
 */
const FESTIVE_THEME_OVERRIDE = String(import.meta.env.VITE_FESTIVE_THEME ?? "").toLowerCase();

const DECEMBER_MONTH_INDEX = 11;
const JANUARY_MONTH_INDEX = 0;
const LAST_FESTIVE_DAY_OF_JANUARY = 6;

export function isChristmasSeason(currentDate: Date = new Date()): boolean {
  if (FESTIVE_THEME_OVERRIDE === "on") return true;
  if (FESTIVE_THEME_OVERRIDE === "off") return false;

  const monthIndex = currentDate.getMonth();
  const dayOfMonth = currentDate.getDate();
  return (
    monthIndex === DECEMBER_MONTH_INDEX ||
    (monthIndex === JANUARY_MONTH_INDEX && dayOfMonth <= LAST_FESTIVE_DAY_OF_JANUARY)
  );
}

export const FESTIVE_THEME_CLASS_NAME = "christmas";
export const SNOWFALL_PREFERENCE_STORAGE_KEY = "onegig:snowfall-enabled";
