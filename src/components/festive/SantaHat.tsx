import { cn } from "@/lib/utils";

/** A small Santa hat that sits tilted on the corner of the logo badge. */
export function SantaHat({ className }: { className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 34 30" className={cn("pointer-events-none drop-shadow-sm", className)}>
      {/* Hat body: rises from the brim and droops over to the right. */}
      <path d="M4 23 C6 13 10 5 18 4 C24 3 29 8 29 15 C26 12 23 12 22 16 C21 19 22 21 23 23 Z" fill="#D42A3A" />
      <path d="M18 4 C24 3 29 8 29 15 C27 13 25 12.5 23.5 13.5 C23 9 21 6 18 4 Z" fill="#A81E2C" />
      <rect x="2" y="20" width="23" height="7" rx="3.5" fill="#FFFFFF" />
      <circle cx="29" cy="16" r="3.8" fill="#FFFFFF" />
    </svg>
  );
}
