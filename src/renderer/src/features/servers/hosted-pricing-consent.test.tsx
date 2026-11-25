import { ConsentStatement } from "@openbot/ui/features/servers/HostedPricingConsent";
import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";

describe("the consent line of the hosted pricing page", () => {
  it("shows the policy and terms as plain words, with no button or link, when no page is given for them", () => {
    render(() => <ConsentStatement />);
    expect(screen.getByText(/policy/iu)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows two buttons that open the pages when they are given", () => {
    const privacy = vi.fn();
    const terms = vi.fn();
    render(() => <ConsentStatement onOpenPrivacy={privacy} onOpenTerms={terms} />);
    const [policy, conditions] = screen.getAllByRole("button");
    fireEvent.click(policy ?? document.body);
    fireEvent.click(conditions ?? document.body);
    expect(privacy).toHaveBeenCalledTimes(1);
    expect(terms).toHaveBeenCalledTimes(1);
  });
});
