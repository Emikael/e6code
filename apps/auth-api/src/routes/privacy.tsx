import { createFileRoute } from "@tanstack/solid-router";
import { LegalPageUnavailable, legalPageUnavailableHead } from "../components/legal/LegalPageUnavailable";

export const Route = createFileRoute("/privacy")({
  head: legalPageUnavailableHead,
  component: LegalPageUnavailable,
});
