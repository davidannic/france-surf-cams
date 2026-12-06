// Per-subscriber marks, to tell whose account a copy of the site came from.
//
// - A reference code (8 hex characters) derived from the email: shown in the footer and in a <meta> tag.
// - The same code hidden in the town coordinates sent by /api/data: each latitude gets two extra digits
//   and a final 1 (43.489 → 43.48907 1), about one metre, invisible on the site. A copy that keeps the
//   data keeps the mark, even without the footer. Each town carries one character of the code,
//   chosen by a hash of its name so that the mark survives changes to the town list.

export async function refCode(email) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("fsc-ref:" + email));
  return [...new Uint8Array(buf).slice(0, 4)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

function position(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h % 8;
}

function base(lat) { return lat.toFixed(3); }

// Towns for the page: marked latitudes, without the beach orientations (only the server rates).
export function markTowns(towns, ref) {
  const out = {};
  for (const [name, town] of Object.entries(towns)) {
    const { face, ...t } = town;
    if (t.lat != null) {
      const digit = parseInt(ref[position(name)], 16);
      t.lat = +(base(t.lat) + String(digit).padStart(2, "0") + "1");
    }
    out[name] = t;
  }
  return out;
}

// Reads the code back from any text of a copy (its data file, its code, a page): marked latitudes vote
// for each character. Returns the code with "?" where no town was found, and how many towns were.
export function readMark(text, towns) {
  const votes = Array.from({ length: 8 }, () => ({}));
  let hits = 0;
  for (const [name, t] of Object.entries(towns)) {
    if (t.lat == null) continue;
    const re = new RegExp(base(t.lat).replace(/[.-]/g, "\\$&") + "(\\d\\d)1(?!\\d)", "g");
    let m;
    while ((m = re.exec(text))) {
      const d = +m[1];
      if (d > 15) continue;
      const v = votes[position(name)];
      v[d] = (v[d] || 0) + 1;
      hits++;
    }
  }
  const code = votes.map((v) => {
    const best = Object.entries(v).sort((a, b) => b[1] - a[1])[0];
    return best ? (+best[0]).toString(16).toUpperCase() : "?";
  }).join("");
  return { code, hits };
}
