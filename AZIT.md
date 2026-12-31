# Azilist for LNReader

This fork of [LNReader](https://github.com/lnreader/lnreader) adds an **Azilist** tracker: the novels you read are
recorded in your own self-hosted Azilist, the same way LNReader already updates AniList or MyAnimeList. It also
brings over what the [Komikku fork](https://github.com/Azilist-Tracker/Azilist-Komikku) has for chapters, downloads
and trackers, adapted to novels.

Every change is listed in [Everything this fork adds](#everything-this-fork-adds) at the end. The sections before it
explain how the tracker works.

- Branch: `azilist`, the default one (remote `origin` = Azilist-Tracker/Azilist-LNReader). Upstream LNReader is
  the `upstream` remote: `git fetch upstream && git merge upstream/master`.
- Code: mostly `src/services/Trackers/` (see [Extending](#extending)). Many of the edits to LNReader's own files carry
  an `Azilist:` comment; `git diff upstream/master` shows them all.

## Build and install

You need Node 22.13 or newer, pnpm, JDK 17 and the Android SDK. The `android/` folder is not in git: Expo generates it
from `app.json` and `plugins/android/`.

```bash
pnpm install
pnpm run generate:env:release
pnpm exec expo prebuild --platform android --clean --no-install
```

Put the SDK path in `android/local.properties`, using forward slashes:

```properties
sdk.dir=C:/Users/<you>/AppData/Local/Android/Sdk
```

```bash
cd android
NODE_ENV=production ./gradlew :app:assembleRelease
```

The APK is `android/app/build/outputs/apk/release/app-release.apk`, one file for every phone. Install it with
`adb install -r <apk>`, or copy it to the phone.

- Its app id is `com.rajarsheechatterjee.LNReader.azit`, so it installs next to a normal LNReader, with its own library.
- `prebuild --clean` replaces the whole `android/` folder. Keep a copy of `android/app/debug.keystore`, which signs the
  APK, and of `local.properties`: an APK signed with another key does not install over the one on your phone.
- `prebuild` is only needed the first time, and after a change to the native side (often after merging upstream).

## Log in

1. In Azilist, open **Settings → Devices & scrobbler** and create a device token for **LNReader**. Copy it: it starts
   with `azd_` and is shown only once.
2. In LNReader, open **More → Settings → Tracking → Azilist** and enter:
   - **Server address**: the address the phone can reach, for example `http://192.168.1.10:8080` (`http://` is added
     if you leave it out). `localhost` won't work, because on the phone it means the phone itself.
   - **Device token**: the `azd_…` token.
3. LNReader checks both with `GET /api/v1/devices/me` before saving them. The library novels Azilist already has are then
   linked in the background.

The token is kept in the app's storage, like the logins of the other trackers. It does not expire: revoke it in Azilist
to log the phone out.

## Several Azilist sites

Once a site is linked, **Azilist** in Settings → Tracking opens the **Azilist sites** screen. **Link another Azilist
site** asks for the same two things, an address and a token of that site. There is no limit. Tap a site to:

- **test** it: the account its token belongs to, or why it does not work;
- **rename** it (its address is shown until then);
- **change its address or its token** (a new address can keep the token);
- **move** it up or down;
- **disconnect** it. Its novels keep their links, and find them again if the same site is linked back.

The switch turns a site off: nothing is sent to it nor read from it, and its login stays.

- **Chapters read go to every site that is on** and has the novel. Each one has its own link, its own title id and its
  own waiting updates: a site that is down or slow holds none of the others back, and errors say which site.
- **The main site** is the first one that is on. Opening a novel marks the chapters read on it, and **Add from reading
  list** shows its list. When it can't be reached, or does not have the novel, the next one is used.
- **Linking a novel**: the tracking sheet has a card for each site. Once a novel is linked on one, the others look for
  it by themselves if they have it in their library, by the AniList id one site knows first. That title also comes
  first in the search. **Create in Azilist** creates on the site of the card, after its own preview.
- **A change made by hand on a card** (status, score, dates...) stays on that card's site, like for any other tracker.
- **The same site can't be linked twice**, whatever its address (home IP, domain...): `GET /api/v1/devices/me` gives the
  site's own id (`instance_id`). An Azilist too old to give it is compared by address, and asked again when the app
  starts. If two linked addresses turn out to be one site, the second is turned off.

With one site, everything else looks as if there could only be one.

**Novels only.** Every request says it comes from LNReader (`X-Azit-App: lnreader`), and Azilist then keeps it to novels,
light novels and web novels. Komikku is kept to manga and comics, so the two apps never change each other's titles.

## Linking a novel

**Automatic linking only links.** It finds the title in your Azilist library, by AniList id, then page address, then
names, and reads its state into the app. A title that is not in your library there is skipped, never created or added.

- **After logging in**, and with **Link the library now** (Settings → Tracking): every library novel not linked yet,
  up to 200 in one request, in the background. **Last run** keeps the result: how many were linked, not found and failed, with the
  names of the last two. Novels already linked are skipped, so running it again goes on where it stopped.
- **When a library novel is opened, or a chapter is read**: the novel is linked first if it was not. The setting is
  **Link novels already in Azilist by themselves**, on by default.
- **Migrate from AniList** (Settings → Tracking, shown once a novel is linked to AniList): the same, for the novels
  linked to AniList only. You can choose to unlink AniList afterwards, for those that got linked. That only removes the
  link in this app: nothing changes on AniList.
- **By hand**: the novel's tracking button → **Add tracking**. The search looks through Azilist's novels and shows their
  covers, and says which ones are in your Azilist library and their status. Picking one links to it, and adds it to your Azilist
  library if it was not there.
- **To another title**: tap the title on the card and search again. What still waited to be sent for the old title is
  dropped.
- **Create in Azilist**: always the last search result, for a title Azilist doesn't have (next section).

Two screens in Settings → Tracking help with the rest, for every tracker:

- **Unlinked entries**: the library novels each tracker does not follow, one tab per tracker. Tap one to open it.
- **Add from reading list**: the other way round, what you are reading on Azilist, AniList or MyAnimeList that no library
  novel is linked to. Tap one to search it in your sources: the next novel you add to the library is linked to it. A
  list is kept for 6 hours (the refresh button asks again), and an older one still serves when the tracker can't be
  reached.

## Create in Azilist

This is the only way LNReader creates a title. The app reads the novel's own page, Azilist says what it would make of it,
and a full-screen form shows that before anything is saved. Everything in it can be edited:

- **Titles Azilist already has** come first: the one with the same page, AniList id or name ("Azilist seems to have it
  already"), then those with a very close name ("Is it one of these?"), each with its type and whether it is in your library. **Link this one** links the
  novel instead of creating. Nothing is linked on its own, and you can always create a new title. Changing the name
  looks again.
- **Title** and **cover**. The cover is the app's (yours if you replaced it) or the page's; you
  pick one or none, or type the address of another picture.
- **Type**: novel, light novel or web novel. You always pick it; the title can't be created without it.
- **Your entry**: status, chapters and volumes read, score (0-10), start and finish dates (`YYYY-MM-DD`; a date that
  can't be read blocks the creation). Each value comes from the first tracker that has it, AniList first; the chapters are
  the furthest of that tracker and this app. What no tracker has comes from LNReader: chapters read, start = the
  first day you read, finish = the last day when every chapter of a finished novel is read.
- **Details**: description, other titles, authors, genres, total chapters and publication (releasing, finished, hiatus,
  cancelled, not yet released). The app's details win, the page fills what it lacks. The total is only filled from the
  app's chapters when the source says the novel is finished.

**The cover is uploaded as a file.** The app downloads it with the site's own headers and sends it to Azilist, since sites
often refuse Azilist's own download. A file that is not a picture is never sent. If it can't be read, Azilist tries the
address itself, and a message says so when the title ends up without a cover.

**Linking to a title that has no cover gives it this one.** A cover Azilist already has is never replaced.

The new title also gets the novel's page (labelled with the source's name) and the AniList id, and is added to your
Azilist library with the entry shown in the form. "Link this one" sends that entry too, but never lowers the chapters
Azilist already has.

## What is synced

Every address starts with `/api/v1`.

| LNReader                                                         | Azilist                                                                                                                                                                                         |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Chapters read, chapters marked read, edits in the tracking sheet | `POST /entries` `{"changes": [...]}`: everything that waits, in one request (500 at most), each change answered on its own. See [The waiting list](#the-waiting-list)                           |
| Opening the app                                                  | `GET /entries?kinds=novel&changed_since=...`: every novel that changed since the last time, in one request. Once a day `with_ids` tells what was removed; once a week the library is read whole |
| Finding novels to link them                                      | `POST /media/lookup` `{"titles": [...]}` (200 at most, read only)                                                                                                                               |
| Refresh, linking by hand                                         | `GET /media/{media_id}/entry`                                                                                                                                                                   |
| Remove, with "Also remove it from your Azilist library"          | `DELETE /media/{media_id}/entry`: it leaves the library, the title stays in Azilist                                                                                                             |
| Add from reading list                                            | `GET /entries?kinds=novel&status=current`                                                                                                                                                       |
| Create in Azilist                                                | `POST /pages/check?kind=series` (nothing saved), `/images` (the cover), `/pages/apply?kind=series`                                                                                              |

- **Statuses**: reading → `current`, completed → `completed`, on hold → `paused`, dropped → `dropped`, plan to read →
  `planning`, re-reading → `repeating`.
- **Score**: shown 0.0-10.0, sent as 0-100. **Dates**: `YYYY-MM-DD`.
- **Paused**: when **Pause tracking from devices** is on in Azilist (Settings → Devices), every write is refused
  (HTTP 423). LNReader says so, and the chapters read wait until it is off.

### The waiting list

What changes here is shown at once, and kept on the device until Azilist took it: **one item per series**, with the
furthest chapter read and the last value of each field changed by hand, each with its own time.

- **It goes as one list**: when the reader or the app is left, 30 seconds after the last change, and when the app opens.
  A site that gave no answer is tried again every minute while the app is open.
- **An item leaves when its own result is good.** One that is refused stays in **Waiting to be sent** with the reason, and
  holds none of the others back. What changes while the list is on its way stays for the next one.
- **Chapters read never go back** (`only_forward`). **A change made by hand always counts**, going back too: it replaces
  the chapters read before it, and opening the novel does not send those again. Of two changes of one field, the newest
  wins (`made_at`), here or on another device. So an item goes as one change for each time in it.
- **What waits wins** over what is read from Azilist.
- **A title removed from your Azilist library** is unlinked here; one merged into another title is followed.

### When it happens (every tracker, not only Azilist)

- **A chapter read** goes to every linked tracker that is behind; one that is ahead is never lowered. The number is the
  chapter's edition, else the one in its name, else its source's. Nothing is sent in incognito mode.
- **Marking chapters read by hand** sends the furthest one, also for whole novels marked from the library. Setting:
  **Update progress when marked as read**.
- **Opening a library novel** marks the chapters you read elsewhere, and sends the chapters a tracker is missing. Its
  entries are read again first; for Azilist, only when the library was last read more than 10 minutes ago. Setting:
  **Auto sync progress from trackers**. An entry still in "plan to read" marks nothing, and while a tracker is at 0 a
  chapter 0 (a prologue) stays unread until chapter 1 is read.
- **A tracker that can't be reached** shows no error while you read. The update waits, one per novel and tracker, and
  goes out as soon as that tracker answers: it is tried when the app starts or comes back to the front, and every minute
  while it is open. A server that is down behind its proxy (HTTP 502 to 504) counts as one that can't be reached.
  **Waiting to be sent** lists them with the time of the last try and why it failed, and **Retry now** sends them at once. One tracker being down never holds back the others.
- **Reading the last chapter completes the entry** and sets its finish date. When the tracker doesn't know the number of
  chapters, the last chapter of a novel its source says is finished does it too.
- **Chapters set back by hand** on a completed entry make it "reading" again ("plan to read" at 0), so the tracker keeps
  the number you chose.

### The card in the tracking sheet

Every tracker's card has a refresh button and a remove button, which asks first; for Azilist it can also remove the entry
from your Azilist library. Azilist, AniList and MyAnimeList cards open the title's page (button or logo). Azilist's card also
shows the title's cover, and edits the volumes read and the start and finish dates.

## Settings

Each kind of setting has its own titled group, set apart by a line.

**Settings → Tracking**, once logged in to a tracker (groups: Progress, When a tracker can't be reached, Your library
and your trackers, Azilist: linking novels):

| Setting                                                | What it does                                                                            |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Update progress when marked as read                    | Chapters marked by hand update the trackers (on by default)                             |
| Auto sync progress from trackers                       | Opening a novel marks what you read elsewhere and sends what is missing (on by default) |
| Waiting to be sent                                     | The updates a tracker could not receive yet, and a button to retry                      |
| Unlinked entries                                       | The library novels each tracker does not follow                                         |
| Add from reading list                                  | What you are reading on a tracker and don't have in the library                         |
| Link novels already in Azilist by themselves           | Links when a library novel is opened or read (on by default, Azilist only)              |
| Link the library now / Migrate from AniList / Last run | Linking in one go, and its result (Azilist only)                                        |

**Settings → Library** (groups: Download while reading, Delete downloads):

| Setting                                   | What it does                                                       |
| ----------------------------------------- | ------------------------------------------------------------------ |
| Download ahead while reading              | Off, a preset up to 50, or any amount from 1 to 999                |
| Delete after reading                      | Never, the chapter just read, or the one 1 to 4 chapters before it |
| Delete after marked as read               | The downloads of chapters you mark by hand                         |
| Delete after automatically marked as read | Also those a tracker sync marks (shown when the one above is on)   |
| Allow deleting bookmarked chapters        | Bookmarked chapters are kept unless this is on                     |
| Default chapter sort                      | Now also **By chapter number**                                     |

## Extending

- **The Azilist sites**: `azitSites.ts`. Each one is a tracker of its own: the first one linked is named `Azit`, as before
  there could be several, and the next ones `Azit-<instance_id>`: the stored names keep the project's first name, so that
  nothing saved is lost, and only the shown texts say Azilist. So the links
  (`TRACKED_NOVEL_PREFIX_<novel>_<tracker>`), the waiting list and the reading lists are kept per site without any
  change to what was stored, and older backups still restore. The order of the keys in `TRACKERS` is the user's order.
  A name is never given to another site (`AZIT_PAST_SITES` remembers those disconnected). Use `isAzit(name)` instead
  of comparing with `'Azit'`, `getAzitNames()` for the sites that are on (main first), and `getTrackerLabel(name)` for
  what is shown.
- **Azilist's API**: `src/services/Trackers/azit.ts`; the creation: `azitCreate.ts`, and its cover: `azitCover.ts`. The server side is
  `crates/api/src/routes/entries.rs` in Azilist's backend.
- **Azilist's waiting list**: `azitWaiting.ts` holds the items and says what they become once sent; `azitSync.ts` sends them,
  reads what changed on each site, and decides when. A site does one thing at a time (`inTurn`), so that an answer never
  undoes a change sent after it was asked.
- **What is sent when**, for every tracker: `trackSync.ts` is the way in (a chapter read, chapters marked by hand, an edit
  on the card, a novel opened) and exports what the screens use. Behind it: `sendUpdates.ts` sends, `waitingUpdates.ts`
  keeps what the trackers other than Azilist could not receive, `novelLinks.ts` links, refreshes and unlinks a novel, `chapterProgress.ts` compares the
  chapters read here and there, `entryStatus.ts` picks the status, `novelPage.ts` finds the novel's page.
- **The links and the tracking settings**, kept in MMKV: `trackLinks.ts`. Linking the library: `linkLibrary.ts`
  (background task `LINK_AZIT`). Reading lists: `readingList.ts`. All in `src/services/Trackers/`. What starts with the
  app, and the retry every minute: `src/hooks/common/useTrackingCatchUp.ts`.
- **A new tracker feature** is an optional function of `Tracker` in `src/services/Trackers/index.ts` (`linkEntry`,
  `updateMany`, `removeEntry`, `getReadingList`, `getEntryUrl`): the screens show it for the trackers that have it.
- **After a chapter is read** (deletions, downloads ahead, chapters marked by hand): `src/services/readChapters.ts`,
  called by the reader in `src/screens/reader/hooks/useChapter.ts`.
- **Hidden chapters, duplicates, editions**: `src/database/queries/ChapterMarkQueries.ts` and
  `src/utils/chapterEdition.ts`. They are columns of the chapter and novel tables (migrations
  `drizzle/20261226224328_thick_nitro` and `drizzle/20261227005607_massive_warstar`), so every list, count and next / previous follows the same rule.
- **The rows of the chapter list** (missing chapters, editions, faded chapters): `modules/nitro-chapter-list/`, drawn in
  Kotlin on Android; what they show is worked out in `src/components/NativeChapterList/chapterListSync.ts`.
- **Migration**: `src/services/migrate/carryOver.ts` and `migrateNovel.ts`.
- **Screens**: `src/screens/novel/components/Tracker/` (the card; the creation form is `AzitCreateDialog.tsx` and `azitCreate/`), `src/screens/settings/tracking/`,
  `src/screens/settings/components/DownloadSettings.tsx`, `src/screens/novel/components/ChapterEditionDialog.tsx`,
  `src/screens/novel/components/ChapterFilterGroups.tsx`.
- **The fork's version**, shown in About: `src/utils/azilistVersion.ts`, and `versionNameSuffix` in
  `plugins/android/android-build-types.gradle`.
- **Texts**: `src/i18n/languages/en/strings.json`, then `pnpm run generate:string-types`.
- **Tests** are next to the code, in `__tests__`: `pnpm test`, or `pnpm test src/services/Trackers` for the trackers.
- **Expo's `fetch` refuses React Native's `{ uri, name, type }` files** in a form: give it `bytes`, as `uploadCover` does.

## Everything this fork adds

Every change compared with LNReader, by area.

### Azilist

- **The tracker**: log in with a device token, link a novel (after logging in, when it is opened or read, by hand, from
  a reading list), sync of chapters, status, score, volumes and dates, refresh, remove, open in Azilist.
- **Create in Azilist** with an editable form, the titles Azilist already has offered first, and the cover uploaded as a file.
- **Link the library now** and **Migrate from AniList**, in the background, with the result of the last run.
- **Several Azilist sites** at once, each with its own account, links and waiting updates.
- **Novels only**: LNReader and Komikku never touch each other's titles.

### Every tracker

- **One waiting list for Azilist**, sent and read in very few requests, that keeps the time of each change.
- **Offline queue**: what a tracker could not receive waits and goes out by itself, with the **Waiting to be sent**
  screen.
- **Progress both ways**: opening a novel marks the chapters read elsewhere and sends the missing ones.
- **Marking chapters read** updates the trackers, not only reading them.
- **Finished novels complete the entry**, and chapters set back by hand reopen it.
- **Unlinked entries** and **Add from reading list** (Azilist, AniList and MyAnimeList; novels only).
- **The card** has refresh, open and remove (which asks first).
- **A status or score changed alone keeps the rest of the entry**: LNReader sent chapter 0 with it.
- **Errors are shown**: a link or an update that a tracker refuses says why, where nothing happened before. The search
  also shows clearly which result is selected.

### Chapters

- **Hide chapters one by one**: select them → ⋮ → **Hide** / **Unhide**. In the filter, **Show hidden chapters (N)**
  lists them again, faded, and **Unhide all chapters** brings them all back.
- **Hide duplicate chapters** (filter): one copy per chapter number, **Keep the first uploaded** or **Keep the last
  uploaded**.
- **What the list leaves out is left out everywhere**: chapters hidden by hand, hidden copies and those of ignored
  translator groups are not in next / previous, Updates, the resume button, automatic downloads, nor the library's
  unread, downloaded and total counts.
- **The filter is in groups**: Show only, Duplicate chapters, Hidden by hand and Translator groups. The filter icon is
  coloured when any of them hides something.
- **Chapter edition**: select chapters → ⋮ → **Set chapter number or volumes**. Each one can count as another chapter number, or as a
  volume holding chapters (`2` or `2-4`); **All are volumes** ticks them all.
  - Typing a chapter number fills the chapters after it (3 → 4, 5, 6…). Volumes are skipped, a number typed by hand
    stops it, and extra chapters keep their decimal part (10, 10.5, 11 with 20 typed → 20, 20.5, 21).
  - The list shows the new number in grey after the name: `(Ch. 3)`, or `(Ch. 2-4)` for a volume. The chapter keeps its name.
  - The number boxes have their own keyboard: digits, erase (hold to keep erasing), Next / Done, "-" and ".", whatever
    keyboard the phone uses. Back or a tap outside closes it first.
  - Every other dialog with a text box (chapters read, score...) moves above the phone's keyboard, so Save stays visible.
  - Trackers get the last number given. **Remove chapter edition** goes back to the chapter's own number.
- **Sort by chapter number**, in the list and as the default sort. It follows Chapter edition (a volume sorts by its
  first number), and so do next / previous and downloads ahead.
- **Missing chapters**: the novel's header says how many numbers are missing ("3 missing"), and
  a line in the list says where ("Missing 3 chapters"). An edited volume covers its whole range, and chapters only
  filtered out are not counted. Novels whose source splits the list into several pages have the lines, not the total.
- **The selection's ⋮ menu** has icons and two groups: Show or hide, and Chapter edition.
- **The resume button opens the next chapter** once the last one opened is finished, instead of that one again.

### Downloads

- **Delete after reading**, after marking as read by hand, and after a tracker sync. The files go once you leave the
  reader, never the chapter on screen. The hidden copies of a chapter go with it. A file that could not be deleted is
  tried again the next time.
- **Download ahead while reading**, any amount up to 999. It works when the chapter being read and the next one are
  downloaded, so reading online never starts downloads.

### Migration

- **Migrating a novel to another source** also carries its tracker links, hidden chapters, chapter editions and the
  choice about duplicates.

### App

- **Its own app id** (`.azit`) and a **blue icon**, so it installs next to a normal LNReader and is told apart from it.
- Kept up to date with LNReader (`upstream/master` merged into `azilist`).

### Left out on purpose

Merged series, feeds and page settings of Komikku: they answer needs of a manga reader.
