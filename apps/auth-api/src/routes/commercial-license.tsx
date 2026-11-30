import { createFileRoute } from "@tanstack/solid-router";
import { PageUnavailable, pageUnavailableHead } from "../components/PageUnavailable";

export const Route = createFileRoute("/commercial-license")({
  head: pageUnavailableHead,
  component: PageUnavailable,
});
