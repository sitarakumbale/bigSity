# bigSity-events

A weekly list of local events (talks and seminars, plus music, comedy, theatre, films, author talks, fairs and pop-ups) in the bigSity app's **Events** tab, for Sitara and Henri.

## How it works

1. **Every Tuesday morning**, a scheduled task in the Claude desktop app on Sitara's computer follows [`prompt/weekly-events.md`](prompt/weekly-events.md). It researches the coming Saturday to Friday, plus "book ahead" picks up to 6 months out, and writes them to a JSON file.
2. It uploads that file with [`tools/upload_events.py`](tools/upload_events.py). The script checks every event and sends the valid ones to Supabase through a locked-down function (`ingest_events`). That needs a secret key kept in `../../bigSity-private/` on this computer, never on GitHub.
3. The app's **Events** tab shows them: Book ahead first, then day by day, with Learn / Go out / Interested filters. Each of you can star events, and **Add to calendar** puts an event on your Google or Outlook calendar with the other person invited.

The task only runs while the computer is on and the Claude app is open. If it's missed, it runs the next time the app opens.

## Files

- `prompt/weekly-events.md`: what to search for and the rules (areas, budget, timing, venues, output format). Edit this to change what shows up.
- `tools/upload_events.py`: validates and uploads a week's JSON. Add `--dry-run` to only check a file.
- `supabase/events.sql`: database tables and rules for events, Interested marks and calendar emails.

## Setup (one time)

Run `bigSity-private/run-once-events.sql` in Supabase → SQL Editor. It's `supabase/events.sql` plus this computer's upload key fingerprint.

## Running it by hand

From the Side Quests folder, open the scheduled task "bigSity: weekly events search" in the Claude app's sidebar and click **Run now**. To re-upload a saved week:

```powershell
python bigSity/bigSity-events/tools/upload_events.py "bigSity-private/events/week-2027-01-09.json"
```
