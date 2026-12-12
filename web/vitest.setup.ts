import "@testing-library/jest-dom";

// A developer's local studio may be running on happy-dom's default origin.
// Individual component tests can install a response with vi.stubGlobal.
if (typeof window !== "undefined") {
  globalThis.fetch = async () => {
    throw new Error("Network disabled in component tests. Supply a fetch stub.");
  };
}
