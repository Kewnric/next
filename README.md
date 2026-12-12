# Next

Your [StudySession Pro](https://kewnric.github.io/CS/) tasks on your phone: the one running now with its
countdown, what comes next and when, your deadlines, and the steps to tick. It reads what StudySession Pro
publishes and works offline; editing stays on StudySession Pro.

| Now | The list | Quest complete | A task | Sign in |
| --- | --- | --- | --- | --- |
| ![](docs/now.jpg) | ![](docs/lists.jpg) | ![](docs/complete.jpg) | ![](docs/task.jpg) | ![](docs/signin.jpg) |

## Get it

- **Android:** open the [latest release](https://github.com/Kewnric/next/releases/latest) on your phone, download
  `next.apk` and open it. Android asks once to allow installs from your browser. Updates show inside the app.
- **Web:** [kewnric.github.io/next](https://kewnric.github.io/next/). The countdowns work there too, but only the
  Android app can ring with the app closed and show the countdown in your notifications.

Sign in with the same account as StudySession Pro (Google, or your username and password).

## How it works

- **StudySession Pro publishes a small feed** (`users/{uid}/phone/feed` in Firestore) whenever the brain is saved:
  the task cards and timed notes, their timers, steps, deadlines and the links between them. It is written only when
  something changed (`js/phone-feed.js` there).
- **The phone works the chain out itself** (`src/sim.js`): which timer runs now, when each next one starts, carried
  leftover time, every end and deadline, and **time ranges**: a task linked to a range on the PC (3:00-3:20 PM) starts
  at the range's start, and its end starts the next one along the arrow. That is why countdowns keep going offline and
  with the PC off; when StudySession Pro opens again it plays back the same and shows what the phone showed.
  `npm test` checks it against StudySession Pro's own engine on hundreds of random chains.
- **What you tick goes back** to `users/{uid}/phone/inbox`. StudySession Pro applies it the next time it is open
  (a step ticked, a task marked done with its leftover carried, or undone), shows a note, and clears the inbox.
  The phone shows your tick at once and keeps it until the PC has caught up.
- **Android alerts are on the phone**: a notification when a time range starts a task, when a task ends (and what
  starts next), at a deadline, and before it; the countdown card in the notification shade is Android's own chronometer, re-armed by one exact alarm
  at each start or end (`android/.../NowCard.java`). No server and no Cloud Functions: it fits Firebase's free plan.

On Xiaomi / POCO phones (HyperOS), set **Battery saver → No restrictions** and turn **Autostart** on for Next, or the
system may hold its alarms back. Settings in the app has a button for that page.

## Build

```
npm install
npm test          # the chain agrees with StudySession Pro's engine
npm run build     # www/: the web app
npm run serve     # http://localhost:8790  (add ?demo for made-up tasks)
npx cap sync android
```

Every push to `main` builds and signs the APK in GitHub Actions, publishes it as a release and deploys the web app
to GitHub Pages (`.github/workflows/build.yml`). The signing key lives in the repo's secrets
(`NEXT_KEYSTORE_B64`, `NEXT_KEYSTORE_PASSWORD`, `NEXT_KEY_ALIAS`); keep your own copy, because an update must be signed
with the same key.

Google sign-in inside the app opens `link.html` in a browser tab (Google does not allow sign-in inside an app's web
view); that page hands the sign-in back to the app sealed with a key only the app holds (`src/handoff.js`).

The look comes from the "System" screens of the Ultima UI library; the animated backgrounds are StudySession Pro's
scenes (`src/vendor/ambient-scenes.js`, capped at 30 frames a second). Fonts: Chakra Petch and JetBrains Mono (SIL
Open Font License).
