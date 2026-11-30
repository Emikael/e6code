import { createFileRoute } from "@tanstack/solid-router";
import { PageUnavailable, pageUnavailableHead } from "../components/PageUnavailable";

export const Route = createFileRoute("/privacy-policy")({
  head: pageUnavailableHead,
  component: PageUnavailable,
});
