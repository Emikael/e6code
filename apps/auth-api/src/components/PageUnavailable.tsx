import { LandingFooter } from "./landing/LandingFooter";
import { SiteHeader } from "./landing/SiteHeader";

const TITLE = "Page not available";

/** Shown at the old addresses of pages that are not published: the legal pages, and pricing, as nothing is sold. */
export function PageUnavailable() {
  return (
    <div class="landing-page post-article">
      <SiteHeader page="content" />

      <main class="post-main">
        <article class="post-container post-article-body">
          <header class="post-article-header">
            <h1 class="post-article-title">{TITLE}</h1>
          </header>
          <div class="post-prose">
            <p>This page is not available.</p>
          </div>
        </article>
      </main>

      <LandingFooter />
    </div>
  );
}

export const pageUnavailableHead = () => ({
  meta: [{ title: TITLE }, { name: "robots", content: "noindex" }],
});
