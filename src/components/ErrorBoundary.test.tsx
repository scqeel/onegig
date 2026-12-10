import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { formatGHS, timeAgo } from "@/lib/format";
import { safeLocalStorageGet, safeLocalStorageSet, safeSessionStorageGet } from "@/lib/safeStorage";

function Bomb({ explode }: { explode: boolean }) {
  if (explode) throw new Error("Simulated render crash");
  return <div>Recovered safely</div>;
}

describe("ErrorBoundary & runtime safety helpers", () => {
  it("catches render crashes and displays recovery UI instead of a blank screen", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(
      <ErrorBoundary resetKey="/track">
        <Bomb explode={true} />
      </ErrorBoundary>,
    );

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Reload Page/i })).toBeInTheDocument();

    // Resets cleanly when navigating to another route (resetKey changes)
    rerender(
      <ErrorBoundary resetKey="/buy">
        <Bomb explode={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByText("Recovered safely")).toBeInTheDocument();
    spy.mockRestore();
  });

  it("resets when clicking Try Again", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    let shouldExplode = true;
    function ToggleBomb() {
      if (shouldExplode) throw new Error("Boom");
      return <div>Back online</div>;
    }

    render(
      <ErrorBoundary>
        <ToggleBomb />
      </ErrorBoundary>,
    );
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();

    shouldExplode = false;
    fireEvent.click(screen.getByRole("button", { name: /Try Again/i }));
    expect(screen.getByText("Back online")).toBeInTheDocument();
    spy.mockRestore();
  });

  it("handles invalid numbers and dates without throwing or rendering NaN", () => {
    expect(formatGHS(undefined)).not.toContain("NaN");
    expect(formatGHS("not-a-number")).not.toContain("NaN");
    expect(timeAgo(null)).toBe("");
    expect(timeAgo("invalid-date")).toBe("");
  });

  it("does not throw when storage APIs throw SecurityError", () => {
    const getSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });

    expect(() => safeLocalStorageGet("any")).not.toThrow();
    expect(safeLocalStorageGet("any")).toBeNull();
    expect(() => safeLocalStorageSet("any", "1")).not.toThrow();
    expect(() => safeSessionStorageGet("any")).not.toThrow();

    getSpy.mockRestore();
    setSpy.mockRestore();
  });
});
