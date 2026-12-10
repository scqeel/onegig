import { Link } from "react-router-dom";
import { ArrowRight, Gift } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ChristmasLights } from "@/components/festive/ChristmasLights";

const CHRISTMAS_DAY_MONTH_INDEX = 11;
const CHRISTMAS_DAY_OF_MONTH = 25;
const MILLISECONDS_PER_DAY = 86_400_000;

function describeTimeUntilChristmas(currentDate: Date): string {
  const startOfToday = new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate());
  const christmasThisYear = new Date(currentDate.getFullYear(), CHRISTMAS_DAY_MONTH_INDEX, CHRISTMAS_DAY_OF_MONTH);
  const daysUntilChristmas = Math.round((christmasThisYear.getTime() - startOfToday.getTime()) / MILLISECONDS_PER_DAY);

  if (daysUntilChristmas === 0) return "Merry Christmas! 🎄";
  if (daysUntilChristmas === 1) return "Christmas is tomorrow!";
  if (daysUntilChristmas > 1) return `${daysUntilChristmas} days to Christmas`;
  return "Happy New Year! ✨";
}

/** Seasonal hero card for the home page: greeting, countdown and a call to gift data. */
export function FestiveGreetingBanner() {
  const countdownLabel = describeTimeUntilChristmas(new Date());

  return (
    <section className="festive-hero relative overflow-hidden rounded-2xl border border-primary/20 p-5 pt-8 text-white shadow-float md:p-7 md:pt-10">
      <ChristmasLights className="absolute inset-x-0 top-0" bulbCount={36} />
      <span aria-hidden="true" className="festive-hero-tree absolute -bottom-3 right-3 hidden select-none text-[7rem] leading-none sm:block md:right-8 md:text-[9rem]">
        🎄
      </span>

      <div className="relative max-w-xl">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-200">
          <Gift className="h-3.5 w-3.5" /> {countdownLabel}
        </span>
        <h2 className="mt-3 text-2xl font-bold leading-tight md:text-3xl">
          Season's greetings from <span className="text-amber-300">OneGig</span>
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-white/80">
          Keep the whole family connected this festive season. Gift data or airtime to anyone in Ghana — delivered in seconds, wrapped with love.
        </p>
        <div className="mt-5 flex flex-wrap gap-2.5">
          <Button asChild className="h-11 rounded-xl bg-white px-5 font-semibold text-[hsl(var(--festive-red-deep))] hover:bg-white/90">
            <Link to="/buy?tab=data">
              Gift Data <ArrowRight className="ml-1.5 h-4 w-4" />
            </Link>
          </Button>
          <Button asChild variant="outline" className="h-11 rounded-xl border-white/30 bg-white/10 px-5 font-semibold text-white hover:bg-white/20 hover:text-white">
            <Link to="/buy?tab=airtime">Send Airtime</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}
