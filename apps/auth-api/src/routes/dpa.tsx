import { createFileRoute } from "@tanstack/solid-router";
import { LegalPageUnavailable, legalPageUnavailableHead } from "../components/legal/LegalPageUnavailable";

export const Route = createFileRoute("/dpa")({
  head: legalPageUnavailableHead,
  component: LegalPageUnavailable,
});
