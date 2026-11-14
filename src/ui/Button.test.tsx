import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Button from "./Button";

describe("Button", () => {
  it("variante padrão é solid e type=button", () => {
    render(<Button>Jogar</Button>);
    const b = screen.getByRole("button", { name: "Jogar" });
    expect(b).toHaveAttribute("type", "button");
    expect(b).toHaveClass("btn", "btn-solid");
  });

  it("variant=icon exige aria-label", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Button variant="icon">x</Button>);
    expect(err).toHaveBeenCalledWith(expect.stringContaining("aria-label"));
    err.mockClear();
    render(
      <Button variant="icon" aria-label="Fechar">
        x
      </Button>,
    );
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it("repasse de onClick e disabled", () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <Button variant="outline" size="sm" className="extra" onClick={onClick}>
        Ok
      </Button>,
    );
    const b = screen.getByRole("button", { name: "Ok" });
    expect(b).toHaveClass("btn", "btn-outline", "btn-sm", "extra");
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(
      <Button disabled onClick={onClick}>
        Ok
      </Button>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Ok" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
