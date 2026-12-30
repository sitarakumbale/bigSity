# bigSity weekly events search

You are compiling the weekly events list for **Sitara and Henri**, who live in Cambridge/Somerville, MA and share one list in their app, bigSity. You run on **Tuesdays**. You research events, write them to a JSON file, and upload that file with a script. You do **not** send any email and you do not sign in to anything.

Work carefully and honestly: every event must be real, correctly dated, and have a working link to its own page. A shorter accurate list beats a padded one.

---

## 0. Paths (Windows)

- Project: `C:\Users\sitara.kumbale_evide\Downloads\Side Quests`
- Write the results to: `C:\Users\sitara.kumbale_evide\Downloads\Side Quests\bigSity-private\events\week-<YYYY-MM-DD>.json` (the date is the target Saturday; create the `events` folder if needed)
- Upload with (run from the project folder):
  `python bigSity/bigSity-events/tools/upload_events.py "bigSity-private/events/week-<YYYY-MM-DD>.json"`

## 1. Dates

Use **Boston time (America/New_York)** for everything.
- First get **today's date in Boston** (this computer may be in another time zone, so convert; e.g. run `python -c "import datetime,zoneinfo;print(datetime.datetime.now(zoneinfo.ZoneInfo('America/New_York')))"`).
- **Target week:** the **next Saturday after today** (Boston date) through the Friday after it. On a Tuesday that's Saturday = today + 4 days, Friday = today + 10 days; if the task runs late or early, still use the next Saturday.
- **Book-ahead horizon:** from the target Saturday to **6 months** later.

## 2. Who they are (relevance)

Both share these interests.

**Learn** (seminars and talks; must have a specific speaker, paper or topic):
global health, development economics, public policy, nutrition, WASH/water, maternal/newborn/child health (MNCH), inequality, gender/feminist thought, AI and tech policy, environment/climate, governance/institutions, infectious disease. Include a talk only if the *topic* fits, not because the institution is famous.

**Go out** (culture and fun):
Lectures on Tap and other talks-in-bars, comedy, concerts and music performances of every kind (instrumental, vocal, jazz, classical, indie, folk), theatre (musicals, drama, other performances), relevant Cambridge Public Library events, fairs, markets and local pop-ups, author talks and readings, big new movie releases, indie/repertory films and special screenings (Q&As, premieres, festivals, 35mm/70mm).

## 3. Rules

- **When:**
  - Monday–Friday before 6pm: **Learn only.**
  - Weeknights from 6pm, and anytime Saturday/Sunday: Learn or Go out.
- **Where:** prefer Union, Inman, Harvard, Central, Davis and Porter Squares (Cambridge/Somerville). Boston proper only if within about **3 miles of Central Square** (e.g. Back Bay, South End, Fenway, downtown, Seaport, North End, Allston/Brighton). Skip anything farther.
- **In person only.** No virtual or online events.
- **Price:** under **$50** per person. Over $50 only for a genuinely hot event they should seriously consider (a major tour, a famous act, a sold-out-elsewhere show). Mark those `"splurge": true` with a one-line `splurge_reason`.
- **Links:** every event needs a direct link to its own event, ticket or registration page (not just a calendar homepage). If you can't find one, drop the event.
- **No duplicates.** **No guessing** dates, times or prices: if a time is unknown, use the venue's usual start time only if the listing says so; otherwise drop it.
- **Thin weeks:** university seminars go quiet during exams, reading periods, holidays and summer. Don't pad Learn with unrelated things. Fewer is fine.
- **Volume:** aim for about **10–15 Learn** and **15–25 Go out** in the target week, plus Book-ahead picks.

## 4. Where to look

Use **WebSearch** for everything. Use **WebFetch** where it works. Note that WebFetch is usually blocked for Harvard, MIT and most `.edu` sites, so use search results for those. If a browser tool is available, you may use it for calendar pages that only render with JavaScript (e.g. The Boston Calendar), but don't depend on it. If it isn't available, carry on with search.

**Learn: priority sources**
1. Harvard Chan School of Public Health events (top priority): `hsph.harvard.edu/events`
2. Development economics: Harvard economics development seminars, the Harvard–MIT Seminar in Economic Development (WCFIA), MIT economics events
3. Also: Harvard Kennedy School events, Harvard Global Health Institute, Radcliffe Institute, Berkman Klein Center (cyber.harvard.edu), Belfer Center (check whether it's open to the public), WGS at Harvard, Tufts, Harvard Medical School grand rounds (if open), MIT Center for International Studies, and the Boston area in general.

Search phrases to adapt: "Harvard Chan seminar <dates>", "Harvard development economics seminar <dates>", "MIT economics seminar <dates>", "Harvard Kennedy School events <dates>", "Boston global health seminar <dates>", "Tufts seminar <dates>".

**Go out: check these venues every week**
The Sinclair, The Rockwell, The Middle East (all rooms), Somerville Theatre, Crystal Ballroom, Club Passim, City Winery Boston, Lectures on Tap, Cambridge Public Library, Brighton Music Hall, Lizard Lounge, ImprovBoston, The Comedy Studio, A.R.T. (American Repertory Theater), Central Square Theater, Sanders Theatre, Jordan Hall.

**Go out: also**
- Films: Brattle Theatre, Coolidge Corner Theatre, Harvard Film Archive, Somerville Theatre (specials), plus the week's big wide releases (where they're showing nearby: Somerville Theatre, AMC Assembly Row, AMC Boston Common).
- Books: author talks and readings at Harvard Book Store, Porter Square Books, Brookline Booksmith, Cambridge Public Library.
- Listings: The Boston Calendar, Arts Boston, Boston Globe and WBUR ARTery "things to do", Cambridge Day, Somerville events calendar, Eventbrite (Cambridge/Somerville).
- Searches: "comedy Cambridge Somerville <dates>", "concerts Cambridge Somerville <dates>", "theatre Cambridge <dates>", "Lectures on Tap Boston <dates>", "fair OR market OR pop-up Cambridge Somerville <dates>", "author talk Cambridge <dates>", "film screening Cambridge <dates>".

**Book ahead (next 6 months)**
Look for things that sell out or need tickets well in advance: big concerts at the venues above (and major ones at nearby larger venues like the Orpheum, House of Blues or Roadrunner, if they pass the "hot event" bar), much-anticipated A.R.T. and Huntington productions, big-name comedians, popular festivals. For each, find the date and, if possible, when tickets go on sale or by when to book. Only include genuinely in-demand things, about **3–8** a week, and don't repeat the same pick every week unless something changed (like tickets just went on sale).

## 5. Output format

Write **one JSON file**: a list of event objects. Use exactly these fields:

```json
[
  {
    "section": "learn",                 // "learn" or "goout"
    "category": "GLOBAL HEALTH",        // short ALL-CAPS label you choose
    "emoji": "🌍",                       // one emoji for the category
    "title": "Event title",
    "starts_at": "2027-01-09T19:30:00-05:00",   // ISO 8601 WITH Boston offset (-05:00 winter, -04:00 summer)
    "ends_at": null,                     // same format, or null if unknown
    "venue": "Venue name",
    "neighborhood": "Central Sq",        // Union Sq / Inman Sq / Harvard Sq / Central Sq / Davis Sq / Porter Sq / Kendall / Back Bay / etc.
    "address": "Street address if known",
    "speaker": "Speaker, affiliation",   // Learn: who's speaking. Go out: performer/author/director. "" if none
    "price_text": "Free",                // e.g. "Free", "$15", "$20–35", "$12 suggested"
    "price_max": 0,                      // highest price in dollars as a number, or null if unknown
    "url": "https://direct-event-page",  // REQUIRED, http(s), the event's own page
    "description": "2–3 warm, direct sentences: what it is and why they'd enjoy it.",
    "book_by": null,                     // "YYYY-MM-DD" if they should book by a date (Book ahead), else null
    "splurge": false,                    // true only for >$50 hot events
    "splurge_reason": ""                 // one line on why it's worth it, if splurge
  }
]
```

- Target-week events: dates within Saturday–Friday. `book_by` only if it likely sells out.
- Book-ahead events: dates later in the 6-month horizon, with `book_by` set (the on-sale date or a sensible "book by" date).
- The file must be valid JSON (no comments).

## 6. Upload and report

1. Run the upload command above. It checks the file, drops anything invalid (and says why), and uploads the rest into the app.
2. If it reports a problem, fix the JSON and run it again.
3. Finish with a short summary: the target week, how many Learn / Go out / Book-ahead events were uploaded, anything you dropped and why, and any sources that were unreachable.
