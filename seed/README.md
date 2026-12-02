# Seed data

`outlets.json` is loaded into the `outlets/{domain}` collection by
`npm run seed` (see the root README).

Each outlet has:

- `domain` – registrable domain without `www.`; also the document id.
- `name` – display name.
- `bias` – `Left`, `Lean Left`, `Center`, `Lean Right` or `Right`.
- `paywall` – `none`, `metered` or `hard`. Hard-paywalled outlets are dropped by
  the ranker and never saved.
- `region` – home region: `US`, `India` or `World` (international outlets).
- `feeds` – RSS/Atom URLs. A feed `region` marks a section that is clearly about
  one region (e.g. a World section of a US paper). A `topic` marks a section feed; general feeds are
  tagged by keyword matching instead.

**Bias is rated on the outlet's home spectrum.** Indian outlets are rated on
India's political spectrum (roughly: closer to the BJP and Hindu nationalism is
Right, closer to the opposition and secular left is Left), not the US one. The
reader sets a separate leaning for Indian politics, and "Outside your bubble"
uses the leaning for the outlet's region.

**About the bias ratings.** These are a hand-assigned, outlet-level starting
point written for this project, not imported from AllSides, Ad Fontes or any
other ratings service. Review and adjust them to taste. Before importing any
third-party ratings table, confirm its licence allows it.

Hacker News has no feeds here; it is fetched through the HN API. GDELT results
are kept only when their domain is listed here, so every pick has a bias rating.
