"""Fetch what Sitara and Henri have liked lately (Interested marks + Add to calendar)
and summarize it for the weekly events search.

Usage (from the Side Quests folder):
    python bigSity/bigSity-events/tools/taste.py

Saves the raw list to bigSity-private/taste-signals.json and prints a short summary.
Uses the same secret upload key as upload_events.py. Standard library only.
"""
import collections
import json
import pathlib
import sys
import urllib.error
import urllib.request

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from upload_events import KEY_FILE, SIDE_QUESTS, read_config  # noqa: E402

OUT = SIDE_QUESTS / "bigSity-private" / "taste-signals.json"


def main():
    if not KEY_FILE.exists():
        sys.exit(f"Upload key not found at {KEY_FILE}.")
    base, public_key = read_config()
    req = urllib.request.Request(
        f"{base}/rest/v1/rpc/taste_signals", method="POST",
        data=json.dumps({"p_key": KEY_FILE.read_text(encoding="utf-8").strip()}).encode(),
        headers={"apikey": public_key, "Content-Type": "application/json", "User-Agent": "bigsity-weekly-events"})
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            liked = json.loads(res.read() or b"[]") or []
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")
        if "taste_signals" in detail or e.code == 404:
            print("Taste data isn't set up yet (events-taste.sql hasn't been run). Continue without it.")
            return
        sys.exit(f"Couldn't read likes ({e.code}): {detail}")
    except urllib.error.URLError as e:
        print(f"Couldn't reach Supabase ({e.reason}). Continue without taste data.")
        return

    OUT.write_text(json.dumps(liked, indent=1, ensure_ascii=False), encoding="utf-8")
    if not liked:
        print("No likes yet (nobody has starred an event or added one to a calendar). Use the default interests.")
        return

    def weight(e):  # a calendar add is a stronger signal than a star
        return int(e.get("interested") or 0) + 2 * int(e.get("calendar_adds") or 0)

    cats, venues, hoods = collections.Counter(), collections.Counter(), collections.Counter()
    prices = []
    for e in liked:
        w = weight(e)
        cats[(e.get("category") or e.get("section") or "?").upper()] += w
        if e.get("venue"):
            venues[e["venue"]] += w
        if e.get("neighborhood"):
            hoods[e["neighborhood"]] += w
        if e.get("price_max") is not None:
            prices.append(float(e["price_max"]))

    print(f"{len(liked)} liked events in the last 6 months (calendar adds count double).")
    print("Top kinds:  " + ", ".join(f"{k} ({v})" for k, v in cats.most_common(8)))
    print("Top venues: " + ", ".join(f"{k} ({v})" for k, v in venues.most_common(8)))
    print("Top areas:  " + ", ".join(f"{k} ({v})" for k, v in hoods.most_common(6)))
    if prices:
        prices.sort()
        print(f"Prices of liked events: median ${prices[len(prices) // 2]:.0f}, max ${prices[-1]:.0f}")
    print("Most recent likes:")
    for e in liked[:12]:
        print(f"  - {e.get('title')} | {e.get('category')} | {e.get('venue')} | "
              f"{'★' * int(e.get('interested') or 0)}{' +calendar' if e.get('calendar_adds') else ''}")
    print(f"Full list saved to {OUT}")


if __name__ == "__main__":
    main()
