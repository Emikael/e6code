import { createFileRoute } from "@tanstack/solid-router";
import { LegalPageUnavailable, legalPageUnavailableHead } from "../components/legal/LegalPageUnavailable";

export const Route = createFileRoute("/terms")({
  head: legalPageUnavailableHead,
  component: LegalPageUnavailable,
});
