"""Upload a week's events (JSON file) into bigSity.

Usage (from the Side Quests folder):
    python bigSity/bigSity-events/tools/upload_events.py "bigSity-private/events/week-2027-01-09.json"
    python bigSity/bigSity-events/tools/upload_events.py FILE --dry-run     # check only, don't upload

Reads the Supabase URL + public key from the app's config.js and the secret upload key from
bigSity-private/events-upload-key.txt (never commit that file). Uses only the Python standard library.
"""
import datetime as dt
import json
import pathlib
import re
import sys
import urllib.error
import urllib.request

HERE = pathlib.Path(__file__).resolve()
SIDE_QUESTS = HERE.parents[3]
CONFIG_JS = SIDE_QUESTS / "bigSity" / "bigSity-food" / "app" / "js" / "config.js"
KEY_FILE = SIDE_QUESTS / "bigSity-private" / "events-upload-key.txt"

LIMITS = {"category": 60, "emoji": 16, "title": 200, "venue": 200, "neighborhood": 80, "address": 200,
          "speaker": 300, "price_text": 60, "url": 1000, "description": 1200, "splurge_reason": 300}


def read_config():
    text = CONFIG_JS.read_text(encoding="utf-8")
    url = re.search(r'SUPABASE_URL\s*=\s*"([^"]+)"', text)
    key = re.search(r'SUPABASE_ANON_KEY\s*=\s*"([^"]+)"', text)
    if not (url and key):
        sys.exit("Couldn't read the Supabase URL/key from config.js.")
    return url.group(1).rstrip("/"), key.group(1)


def parse_time(value, field):
    if value in (None, ""):
        return None
    t = dt.datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if t.tzinfo is None:
        raise ValueError(f"{field} has no timezone offset (use e.g. -05:00)")
    return t


def clean(ev):
    """Return (clean_event, None) or (None, reason)."""
    if not isinstance(ev, dict):
        return None, "not an object"
    out = {}
    section = str(ev.get("section", "")).strip().lower()
    if section not in ("learn", "goout"):
        return None, f"section must be learn or goout (got {section!r})"
    out["section"] = section
    title = str(ev.get("title") or "").strip()
    if not title:
        return None, "missing title"
    url = str(ev.get("url") or "").strip()
    if not re.match(r"^https?://", url):
        return None, "missing or invalid url"
    try:
        start = parse_time(ev.get("starts_at"), "starts_at")
        end = parse_time(ev.get("ends_at"), "ends_at")
    except ValueError as e:
        return None, str(e)
    if start is None:
        return None, "missing starts_at"
    book_by = ev.get("book_by")
    if book_by not in (None, ""):
        try:
            book_by = dt.date.fromisoformat(str(book_by)[:10]).isoformat()
        except ValueError:
            return None, f"book_by isn't a date: {book_by!r}"
    else:
        book_by = None
    price = ev.get("price_max")
    if price not in (None, ""):
        try:
            price = float(price)
            if price < 0:
                raise ValueError
        except (TypeError, ValueError):
            return None, f"price_max isn't a number: {price!r}"
    else:
        price = None
    for f, limit in LIMITS.items():
        out[f] = str(ev.get(f) or "").strip()[:limit]
    out.update(title=title[:200], url=url[:1000], starts_at=start.isoformat(),
               ends_at=end.isoformat() if end else None, book_by=book_by, price_max=price,
               splurge=bool(ev.get("splurge")))
    return out, None


def week_start(path, events):
    m = re.search(r"(\d{4}-\d{2}-\d{2})", path.name)
    if m:
        return m.group(1)
    first = min(dt.datetime.fromisoformat(e["starts_at"]).date() for e in events)
    return (first - dt.timedelta(days=(first.weekday() - 5) % 7)).isoformat()  # back to Saturday


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dry = "--dry-run" in sys.argv
    if len(args) != 1:
        sys.exit(__doc__)
    path = pathlib.Path(args[0])
    if not path.is_absolute():
        path = (pathlib.Path.cwd() / path).resolve()
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as e:
        sys.exit(f"Couldn't read {path}: {e}")
    if not isinstance(raw, list):
        sys.exit("The file should contain a JSON list of events.")

    good, seen = [], set()
    for i, ev in enumerate(raw, 1):
        c, why = clean(ev)
        name = (ev.get("title") if isinstance(ev, dict) else None) or f"#{i}"
        if why:
            print(f"  dropped {name!r}: {why}")
            continue
        k = (c["url"], c["starts_at"])
        if k in seen:
            print(f"  dropped {name!r}: duplicate")
            continue
        seen.add(k)
        good.append(c)
    if not good:
        sys.exit("No valid events to upload.")

    week = week_start(path, good)
    learn = sum(e["section"] == "learn" for e in good)
    ahead = sum(bool(e["book_by"]) for e in good)
    print(f"Week of {week}: {len(good)} valid events ({learn} Learn, {len(good) - learn} Go out, {ahead} with a book-by date).")
    if dry:
        print("Dry run: nothing uploaded.")
        return

    if not KEY_FILE.exists():
        sys.exit(f"Upload key not found at {KEY_FILE}.")
    base, public_key = read_config()
    body = json.dumps({"p_key": KEY_FILE.read_text(encoding="utf-8").strip(), "p_week": week, "p_events": good}).encode()
    req = urllib.request.Request(f"{base}/rest/v1/rpc/ingest_events", data=body, method="POST", headers={
        "apikey": public_key, "Content-Type": "application/json", "User-Agent": "bigsity-weekly-events"})
    try:
        with urllib.request.urlopen(req, timeout=60) as res:
            print(f"Uploaded: {json.loads(res.read() or b'0')} events saved to bigSity.")
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")
        try:
            detail = json.loads(detail).get("message", detail)
        except json.JSONDecodeError:
            pass
        sys.exit(f"Upload failed ({e.code}): {detail}")
    except urllib.error.URLError as e:
        sys.exit(f"Couldn't reach Supabase: {e.reason}")


if __name__ == "__main__":
    main()
