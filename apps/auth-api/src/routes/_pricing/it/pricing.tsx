import { createFileRoute } from "@tanstack/solid-router";
import { pageUnavailableHead } from "../../../components/PageUnavailable";

export const Route = createFileRoute("/_pricing/it/pricing")({
  head: pageUnavailableHead,
});
