import type { MetadataRoute } from "next";

/** Crawlers would walk thousands of workout pages and filter links, each one a database read. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: ["/$", "/about"], disallow: "/" } };
}
