// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/app/actions/community", () => ({ voteAction: vi.fn() }));

import { EvidenceBadge, ScopeBadge } from "@/components/community/badges";
import { Highlighted, UserText } from "@/components/community/user-text";
import { VoteButtons } from "@/components/community/vote-buttons";

describe("community components", () => {
  it("UserText never interprets HTML and links only https URLs", () => {
    const { container } = render(<UserText text={'<img src=x onerror="alert(1)"> see https://example.invalid/a and javascript:alert(2)'} />);
    expect(container.querySelector("img")).toBeNull();
    const links = container.querySelectorAll("a");
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "https://example.invalid/a");
    expect(links[0]?.getAttribute("rel")).toContain("nofollow");
  });

  it("Highlighted renders markers as <mark> without HTML", () => {
    const { container } = render(<Highlighted text={"a ⟦garden⟧ <b>area</b>"} />);
    expect(container.querySelector("mark")?.textContent).toBe("garden");
    expect(container.querySelector("b")).toBeNull();
  });

  it("evidence badge explains it describes support, not correctness", () => {
    render(<EvidenceBadge value="unverified_report" />);
    const badge = screen.getByText(/unverified/i).closest("[title]");
    expect(badge?.getAttribute("title")).toMatch(/not whether the claim is correct/);
  });

  it("scope badge distinguishes statewide from council-specific", () => {
    const { rerender } = render(<ScopeBadge scope="statewide" />);
    expect(screen.getByText(/Statewide/)).toBeInTheDocument();
    rerender(<ScopeBadge scope="council" councils={[{ name: "Nillumbik Shire Council" }]} />);
    expect(screen.getByText(/Nillumbik/)).toBeInTheDocument();
    expect(screen.queryByText(/Statewide/)).toBeNull();
  });

  it("vote buttons are disabled on your own contribution and when signed out", () => {
    const { rerender } = render(<VoteButtons contributionId="c1" upvotes={2} downvotes={0} myVote={null} own signedIn />);
    for (const b of screen.getAllByRole("button")) expect(b).toBeDisabled();
    rerender(<VoteButtons contributionId="c1" upvotes={2} downvotes={0} myVote={null} signedIn={false} />);
    for (const b of screen.getAllByRole("button")) expect(b).toBeDisabled();
    rerender(<VoteButtons contributionId="c1" upvotes={2} downvotes={0} myVote={null} signedIn />);
    for (const b of screen.getAllByRole("button")) expect(b).toBeEnabled();
  });
});
