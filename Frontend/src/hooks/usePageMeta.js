import { useEffect } from "react";
import {
  DEFAULT_DESCRIPTION,
  DEFAULT_TITLE,
  SITE_NAME,
  buildCanonicalUrl,
  truncateDescription,
} from "../utils/seo";

const CONFIGURED_SITE_URL = import.meta.env.VITE_SITE_URL || "";

function upsertMeta(attrName, attrValue, content) {
  const selector = `meta[${attrName}="${attrValue}"]`;
  const existing = Array.from(document.head.querySelectorAll(selector));
  let element = existing[0];
  for (let i = 1; i < existing.length; i += 1) {
    existing[i].remove();
  }
  if (!element) {
    element = document.createElement("meta");
    element.setAttribute(attrName, attrValue);
    document.head.appendChild(element);
  }
  element.setAttribute("content", content);
}

function removeMeta(attrName, attrValue) {
  document.head.querySelectorAll(`meta[${attrName}="${attrValue}"]`).forEach((node) => node.remove());
}

function upsertCanonical(href) {
  const existing = Array.from(document.head.querySelectorAll('link[rel="canonical"]'));
  if (!href) {
    existing.forEach((node) => node.remove());
    return;
  }
  let element = existing[0];
  for (let i = 1; i < existing.length; i += 1) {
    existing[i].remove();
  }
  if (!element) {
    element = document.createElement("link");
    element.setAttribute("rel", "canonical");
    document.head.appendChild(element);
  }
  element.setAttribute("href", href);
}

function upsertJsonLd(data) {
  const existing = document.getElementById("movzen-json-ld");
  if (!data || typeof data !== "object") {
    existing?.remove();
    return;
  }
  let script = existing;
  if (!script) {
    script = document.createElement("script");
    script.id = "movzen-json-ld";
    script.type = "application/ld+json";
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(data).replace(/</g, "\\u003c");
}

export default function usePageMeta({
  title = DEFAULT_TITLE,
  description = DEFAULT_DESCRIPTION,
  canonicalPath = "",
  type = "website",
  image = "",
  noIndex = false,
  jsonLd = null,
} = {}) {
  useEffect(() => {
    const resolvedTitle = title || DEFAULT_TITLE;
    const resolvedDescription = truncateDescription(description) || DEFAULT_DESCRIPTION;
    const resolvedImage = typeof image === "string" ? image.trim() : "";
    const canonicalUrl = noIndex ? "" : buildCanonicalUrl(canonicalPath, CONFIGURED_SITE_URL);

    document.title = resolvedTitle;
    upsertMeta("name", "description", resolvedDescription);
    upsertMeta("property", "og:site_name", SITE_NAME);
    upsertMeta("property", "og:title", resolvedTitle);
    upsertMeta("property", "og:description", resolvedDescription);
    upsertMeta("property", "og:type", type || "website");

    if (canonicalUrl) upsertMeta("property", "og:url", canonicalUrl);
    else removeMeta("property", "og:url");

    if (resolvedImage) {
      upsertMeta("property", "og:image", resolvedImage);
      upsertMeta("name", "twitter:card", "summary_large_image");
      upsertMeta("name", "twitter:image", resolvedImage);
    } else {
      removeMeta("property", "og:image");
      upsertMeta("name", "twitter:card", "summary");
      removeMeta("name", "twitter:image");
    }

    upsertMeta("name", "twitter:title", resolvedTitle);
    upsertMeta("name", "twitter:description", resolvedDescription);
    upsertMeta("name", "robots", noIndex ? "noindex, nofollow" : "index, follow");
    upsertCanonical(canonicalUrl);
    upsertJsonLd(noIndex ? null : jsonLd);
    return () => {
      document.getElementById("movzen-json-ld")?.remove();
    };
  }, [title, description, canonicalPath, type, image, noIndex, jsonLd]);
}
