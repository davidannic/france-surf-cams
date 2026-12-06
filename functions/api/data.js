// Spots and cameras for the page (behind Cloudflare Access, see ../_middleware.js), with the
// subscriber's mark in the coordinates and without the beach orientations used for the ratings.
import { ZONES, DEPTS, TOWNS, CAMS } from "../_lib/cams.js";
import { partCount } from "../_lib/conditions.js";
import { markTowns } from "../_lib/mark.js";

export function onRequestGet({ data }) {
  const ref = data.ref || "00000000";
  const body = { ref, zones: ZONES, depts: DEPTS, towns: markTowns(TOWNS, ref), cams: CAMS, parts: partCount(TOWNS) };
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json", "Cache-Control": "private, max-age=300" },
  });
}
