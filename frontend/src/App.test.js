import { render, screen } from "@testing-library/react";
import App from "./App";

test("shows the landing page with a scan button", () => {
  render(<App />);
  expect(screen.getByRole("heading", { name: /what your seafood costs the ocean/i })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /scan a barcode/i })).toBeInTheDocument();
});
