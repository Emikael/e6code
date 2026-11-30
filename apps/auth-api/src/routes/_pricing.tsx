import { createFileRoute } from "@tanstack/solid-router";
import { PageUnavailable } from "../components/PageUnavailable";

export const Route = createFileRoute("/_pricing")({
  component: PageUnavailable,
});
