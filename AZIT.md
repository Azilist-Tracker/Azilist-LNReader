# LNReader for Azit Tracker

This is a fork of [LNReader](https://github.com/lnreader/lnreader) for the owner of a self-hosted
**Azit Tracker**. It adds Azit as a tracker and brings over what the
[Komikku fork](https://github.com/AZIT-Tracker/Azit-Tracker-Komikku) has, adapted to novels. The work is on the
`azit-tracker` branch, kept up to date with LNReader (`upstream/master` merged into it).

## Setting it up

1. In Azit, open **Settings → Devices & scrobbler** and create a device token for LNReader.
2. In LNReader, open **More → Settings → Tracking → Azit** and enter the address of your Azit
   (`http://192.168.1.20:8080`) and the token. Both are checked before they are saved.

Every request says it is LNReader (`X-Azit-App: lnreader`): Azit then keeps it to novels (novel, light novel, web
novel), and Komikku to manga and comics. The two apps never change each other's titles.

## Linking a novel

- **After logging in**, and with **Link the library now**: library novels Azit already has are linked in the
  background, one at a time. They are found by AniList id, then page address, then names. A title Azit doesn't have
  is never created. The last run is kept in the settings (linked / not in Azit / failed, with the names).
- **When a library novel is opened, or a chapter read**, if it is not linked yet (setting **Link to Azit automatically**, on by default).
- **Migrate from AniList**: only the novels linked to AniList; you can have AniList unlinked in the app afterwards,
  for those that got linked. Nothing changes on AniList itself.
- **By hand**: the novel's tracking button → Add tracking. "Create in Azit" is always the last result.
- **Add from reading list** (Settings → Tracking): what you are reading on Azit, AniList or MyAnimeList that no
  library novel is linked to. Tap one to search it in your sources; the novel you add next is linked to it. A list
  is kept for 6 hours (refresh asks again), and an older one still serves when the tracker can't be reached.
- **Unlinked entries** (Settings → Tracking): the library novels each tracker does not follow; tap one to open it.

## Create in Azit

The only way a title gets created. The novel's own page is read the way its site gives it to the app, Azit says what
it would make of it, and a full-screen form shows that before anything is saved:

- **titles Azit already has** come first: the same page, AniList id or name, then very close names ("Is it one of
  these?"). "Link this one" links the novel instead. Nothing is ever linked on its own, and a new title can always
  be created. Changing the name looks again;
- the **type** (novel, light novel, web novel) is always picked by hand;
- the **cover** (the app's or the page's) is read with the site's own headers and uploaded to Azit as a file, so it
  never shows broken. A file that is not a picture is never sent;
- your **entry** (status, chapters, volumes, score, dates) comes from the other trackers, AniList first, else from
  the chapters read here;
- the details (description, other names, authors, genres, total, publication): the app's win, the page fills the rest.

## Keeping trackers in step

This works for every tracker, not only Azit.

- **A chapter read** goes to every linked tracker that is behind, and never lowers one that is ahead. Azit also gets
  the page of the chapter (the title's shortcut on the site).
- **Mark as read** sends the furthest chapter too (can be turned off).
- **Opening a library novel** marks the chapters you read elsewhere, and sends the ones the tracker is missing (can
  be turned off). A planned entry marks nothing. While a tracker is at 0, a chapter 0 stays unread until chapter 1.
- **Waiting to be sent**: what a tracker could not receive waits, per novel and tracker, and goes out as soon as it
  answers (several at once for Azit). The screen lists them, says why they wait and tries again. A tracker that can't
  be reached shows no error while you read.
- **A finished novel completes the entry**, even when the tracker doesn't know its number of chapters. Setting
  chapters back by hand on a completed entry makes it "reading" again ("planned" at 0).
- **The card** also edits volumes and dates where the tracker has them, opens the page, refreshes, and removes the
  link only or the entry on the tracker too.
- A status or score changed alone keeps the rest of the entry (LNReader used to send chapter 0 with it).

## Chapters

- **Hide chapters** (selection → ⋮ → Hide / Unhide) and **Hide duplicate chapters** (filter: keep the first or the
  last uploaded). Hidden ones are left out of the list, next / previous, Updates, the resume button and the counts.
- **Chapter edition** (selection → ⋮): the selected chapters count as another number, or as a volume holding chapters
  (`2` or `2-4`). Typing a number fills the chapters after it. Trackers, sorting and missing chapters follow it.
- **Missing chapters** are counted in the header and shown between the chapters around them.
- **Migrating a novel** carries all of this to the new source, with its tracker links.

## Downloads (Settings → Library)

- **Delete after reading**: the chapter just read, or one of the four before it; also after marking as read by hand,
  and after a tracker sync marked it. Bookmarked chapters are kept unless allowed.
- **Download ahead while reading**: off, a preset or any amount from 1 to 999.

## Left out on purpose

- Komikku's number keyboard, merged series, feeds and page settings: they answer things only a manga reader has.

## Where things are

- `src/services/Trackers/`: `azit.ts` (the API), `azitCreate.ts` (Create in Azit), `trackSync.ts` (what is sent when,
  the waiting list, sync), `trackLinks.ts` (the links and settings), `linkLibrary.ts`, `readingList.ts`.
- `src/services/readChapters.ts`: what follows a chapter read (deletions, downloads ahead, trackers).
- `src/screens/novel/components/Tracker/` and `src/screens/settings/tracking/`: the screens.
- `src/database/queries/ChapterMarkQueries.ts` and `src/utils/chapterEdition.ts`: hidden chapters, copies, editions.
- `src/services/migrate/carryOver.ts`: what follows a novel to another source.

Tests are next to each of them, in `__tests__`. Azit's side is `app/routers/tracking.py` in its backend.
