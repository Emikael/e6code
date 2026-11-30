import { createFileRoute } from "@tanstack/solid-router";
import { LegalPageUnavailable, legalPageUnavailableHead } from "../components/legal/LegalPageUnavailable";

export const Route = createFileRoute("/commercial-license")({
  head: legalPageUnavailableHead,
  component: LegalPageUnavailable,
});
