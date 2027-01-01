# Practice Buddy

Open it here: <https://bell-kevin.github.io/practice-buddy/>

Take a picture of printed sheet music and hear it played on a piano. It runs in the browser on a phone, tablet or computer. There's nothing to install, no sign-in, no ads and no tracking, and it's free and open source.

<p>
  <img src="docs/pictures/start.png" width="240" alt="The first screen: Take a picture, Choose a picture or PDF, and Hear a sample first">
  <img src="docs/pictures/reading.png" width="240" alt="A page being read, with a timer that shows how long it has taken so far">
  <img src="docs/pictures/playing.png" width="240" alt="The music from the picture, with the measure being played lit up">
  <img src="docs/pictures/playing-dark.png" width="240" alt="The same music in dark mode">
</p>

The music in these pictures is Old Hundredth, a hymn tune first printed in 1551.

## How to use it

1. **Take a picture** of a page of printed music, or choose a picture or a PDF you already have. MusicXML files work too, and open right away.
2. **Wait a minute or two for each page.** A timer shows how long it has been. The first time, your device also downloads the music reader, 100 to 200 MB, and keeps it, so use Wi-Fi. The screen stays on by itself, and if the phone pauses the page, it goes on when you come back.
3. **Listen.** The music starts by itself, and the measure being played lights up. If your browser holds the sound back, press **Play**.

No music at hand? **Hear a sample first** plays a short tune.

## What you can do with the music

- **Slow it down:** set the tempo from 30 to 220 beats a minute. The notes keep their pitch.
- **Loop the hard part:** pick the first and last measure, and it repeats them.
- **Turn on the metronome:** it clicks on every beat.
- **Jump around:** drag the slider to start anywhere.
- **Let the screen go dark:** the music goes on, and you can pause it from the lock screen.
- **Give it a name:** a scan starts out named by its date. Tap the title to change it.
- **Come back to it:** the pieces you opened last are on the first screen.
- **Light, dark or auto:** auto follows your phone or computer.
- **Take it with you:** on a wider screen, **Export XML** saves a MusicXML file that notation programs can open.

## What it reads well, and what it doesn't

Reading music from a picture is a good guess and not a copy, so compare what you hear with the page. This is how it did on four pages where the right notes are known:

| Page | Measures all right |
| --- | --- |
| A tune on one staff, as a PDF and as a photo | 16 of 16 |
| A hymn in four parts, as a clean picture and as a photo | 8 of 8 |
| The Minuet in G from Anna Magdalena Bach's notebook, as a PDF | 31 of 32 |
| The same minuet in a badly tilted, soft photo | 22 of 32 |

The photos in that test were made on a computer, so expect a little less from a real one. It has read real sheet music on an Android phone, in Chrome. iPhones haven't been tried yet.

- **Reads best:** clean printed pages, lying flat in good light, with the phone straight above and the page filling the picture.
- **Gets notes wrong:** tilted or blurry pictures, shadows, and old, faint prints.
- **Can't read:** handwriting.
- **Plays plainly:** every part sounds like a piano, at one loudness. Repeats, loudness marks and trills aren't played.

A PDF can have up to 12 pages.

## Your music stays on your device

Pictures, PDFs and music files are read, played and saved in your browser. Nothing you open is uploaded. Clearing the browser's data, or closing a private window, erases the pieces it kept.

Please only scan music you have the right to use.

## How it works

There's no server behind it. The site is a set of files, and your browser does the work:

- **Reading:** [homr-web](https://github.com/jymen/homr-web), a browser version of [homr](https://github.com/liebharc/homr), finds the staves and reads the notes. It uses the graphics chip if that reads a test line correctly, and the processor if not.
- **Drawing:** [OpenSheetMusicDisplay](https://github.com/opensheetmusicdisplay/opensheetmusicdisplay) draws the music.
- **Playing:** 19 recorded keys of Alexander Holm's Salamander Grand Piano, through [Tone.js](https://github.com/Tonejs/Tone.js).

## Run your own copy

With [Node.js](https://nodejs.org/) 22.13 or newer:

```sh
npm ci
npm run dev
```

The first start downloads about 200 MB for the music reader.

- [Building and publishing](docs/development.md) explains how the code is put together, its limits, and how to put it online.
- [Using your own recognition service](docs/recognition-service.md) is for people who would rather have Audiveris read the pages.
- [CONTRIBUTING.md](CONTRIBUTING.md) says how to send a change.

## License

Practice Buddy is free software under the [GNU AGPL, version 3 only](LICENSE). If you run a changed version as a website, section 13 asks you to offer its source to the people who use it.

It is built from other people's free work. The reading models are by the homr contributors, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), and the piano was recorded by Alexander Holm, under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists everything.
