# reel guesser

A Jackbox-style party game for up to 20 people. Everyone imports the Instagram reels
they liked, a TV plays them one at a time, and everyone votes on their phone for who liked each one.

## How a game goes

1. **TV.** Open `http://localhost:3000/tv` on the laptop that's plugged into the TV and click **host a game**.
   The TV shows a QR code, the address, and a 6-letter code.
2. **Phones.** Everyone scans the QR code, imports their Instagram export (the `.zip`, or
   `liked_posts.json` / `saved_posts.json` from inside it; saved posts play just like likes), picks a name and an emote (the top 100 trending on BetterTTV), and joins.
3. **Settings (on the TV).** Reels per player (10–50), reroll time (default 30s), how long each reel
   plays (default 10s), voting time (default 5s), a round cap, and an optional speed bonus
   (up to +100 for a right guess; it drops fastest in the first moments).
4. **Reroll.** Each phone deals a random hand of N thumbnails from that person's likes. Don't like the
   hand? **Reroll all** (as many times as you want) until the timer runs out.
5. **Rounds.** The TV plays a reel. Phones say "watch the TV". When the reel's time is up, phones
   show everyone's names. Vote. The TV reveals who liked it, and each phone flashes green (+100) or red.
   The host clicks **next reel** on the TV (or presses **N**) when everyone's ready.
   At the reveal, **W** watches the reel from the start and **C** continues from where voting stopped it. Press the same key again to pause and unpause.
   - If you liked the reel, you sit that round out (and the phone tells you to keep a straight face).
     You still score: the average of what the voters got (2 of 4 guessed you → +50, or more with the speed bonus).
     On a shared reel, a vote for any of its owners counts for all of them.
   - While phones vote, the TV shows every player as a tile that lights up once they've voted.
   - Reels are shuffled so nobody's show up more than 3 times in a row.
   - A reel that everyone in the game has is left out, since nobody could vote on it.
   - If several people liked the same reel, it plays once and any of their names counts as correct. That includes
     people who liked it but weren't dealt it, as long as it's in the export they
     imported. Turn on **shared likes from hands only** in the settings to count only players who were dealt it.
   - Once you've voted, your phone splits into **Yeah!** (top half) and **Nah!** (bottom half): do you like the
     reel? It stays up through the reveal and goes away when the next reel plays.
6. **Awards.** At the end the TV hands out **most voted for** (people guessed you on reels that
   weren't yours), **most based fyp** (most Yeah!s on your reels) and **most vile fyp** (most Nah!s).
   **Reel summary**, the small link under "back to lobby", lists every reel from the game: whose it was, who got points, and who gave it a Yeah! or a Nah!. Click one to watch it again and see everyone who had it.

## Screenshots

The TV (shared screen) next to what a phone shows at the same moment, through one round. More in [`screenshots/`](screenshots/). A full 20-player game with long names is in [`screenshots/large-lobby/`](screenshots/large-lobby/). To show friends how to play, use the numbered slides in [`screenshots/present/`](screenshots/present/). Reel thumbnails and videos are blurred on purpose.

| Moment | TV | Phone |
| --- | --- | --- |
| **Joining** | ![TV lobby with QR code and settings](screenshots/04-tv-lobby.png) | <img src="screenshots/03-phone-lobby.png" width="180" alt="Phone: joined the lobby"> |
| **Picking reels** | ![TV during the reroll](screenshots/05-tv-reroll.png) | <img src="screenshots/06-phone-reroll.png" width="180" alt="Phone: reroll your hand of reels"> |
| **Watching** | ![TV playing the reel](screenshots/07-tv-watch.png) | <img src="screenshots/08-phone-watch.png" width="180" alt="Phone: watch the TV"> |
| **Voting** | ![TV while phones vote](screenshots/10-tv-vote.png) | <img src="screenshots/09-phone-vote.png" width="180" alt="Phone: who liked this?"> <img src="screenshots/15-phone-react.png" width="180" alt="Phone after voting: Yeah! or Nah!"> <img src="screenshots/18-phone-yours-vote.png" width="180" alt="Phone when the reel is yours: sit tight"> |
| **Reveal** | ![TV reveal with owners, votes and leaderboard](screenshots/12-tv-reveal.png) | <img src="screenshots/11-phone-correct.png" width="180" alt="Phone: correct!"> <img src="screenshots/16-phone-yours.png" width="180" alt="Phone: that was yours"> |
| **Game over** | ![TV final results and awards](screenshots/13-tv-results.png) | <img src="screenshots/14-phone-results.png" width="180" alt="Phone: your place"> |
| **Reel summary** | ![TV list of the game's reels and whose they were](screenshots/19-tv-reel-summary.png) | |

Before joining, each phone imports its Instagram export. The guide on the phone shows how to get it:

<img src="screenshots/17-phone-upload-guide.png" width="180" alt="Phone: how to get your Instagram export"> <img src="screenshots/02-phone-home.png" width="180" alt="Phone: import, then pick a name and avatar">

## Running it

You only need **one computer** to run the game. It's the one that shows the TV screen. Everyone else
just uses their phone's browser and installs nothing.

The steps below are typed into a **terminal**, a window where you type commands. Copy one box at a
time, paste it in (right-click on Windows, Ctrl + Shift + V on Linux), press Enter, and wait for it to
finish. If Linux asks for your password, type it and press Enter. Nothing shows while you type, which is normal.

- On **Windows**, follow [Windows (untested)](#windows-untested).
- On **Linux or Ubuntu**, follow [Linux / Ubuntu](#linux--ubuntu).

### Windows (untested)

Nobody has tried these steps on a Windows computer yet. If they don't work, see
[the Ubuntu way](#windows-the-ubuntu-way) below.

#### Set it up (first time only)

1. Click Start, type `PowerShell` and open it.
2. Install what the game needs. Say yes if Windows asks for permission or to accept terms:
   ```powershell
   winget install OpenJS.NodeJS.LTS Git.Git Cloudflare.cloudflared yt-dlp.yt-dlp
   ```
   That's Node.js (runs the game), Git (downloads it), cloudflared (makes the link your friends join
   with, free, no account) and yt-dlp (lets reels play by themselves on the TV).
3. **Close PowerShell and open it again.**
4. Download the game:
   ```powershell
   git clone https://github.com/joshua-fonseca/reel-guesser.git
   cd reel-guesser
   npm.cmd install
   ```

#### Play

1. Open PowerShell and start the game:
   ```powershell
   cd reel-guesser
   npm.cmd run tunnel
   ```
   If Windows asks whether to let Node.js through the firewall, allow it.
2. Wait for the line `friends anywhere can join at: https://…`. It can take a minute or two.
3. Open `http://localhost:3000/tv` in your web browser and click **host a game on this screen**.
4. Everyone else scans the QR code on the screen with their phone.

Leave PowerShell open while you play. To stop, click on it and press **Ctrl + C**. Friends far away
can't see your screen, so share it on a call. The link is new every time.

#### If something goes wrong

- **"winget is not recognized"**: install **App Installer** from the Microsoft Store.
- **"address already in use"**: the game is still running. Close its window, or restart the computer.
- **Reels stopped playing by themselves**: run `winget upgrade yt-dlp.yt-dlp`.
- **Get the newest version of the game**: in the `reel-guesser` folder, run `git pull`, then `npm.cmd install`.

#### Windows, the Ubuntu way

Ubuntu is a free add-on from Microsoft for Windows 10 and 11.

1. Open PowerShell with right-click, **Run as administrator**, and run `wsl --install`.
2. Restart your computer.
3. Open **Ubuntu** from the Start menu and make up a username and password.
4. Follow the Linux / Ubuntu steps below in that window.

### Linux / Ubuntu

#### Set it up (first time only)

1. Get the basic tools:
   ```bash
   sudo apt update && sudo apt install -y git curl python3-venv
   ```
2. Install Node.js, which runs the game:
   ```bash
   curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.42.0/install.sh | bash
   ```
   **Close the terminal and open it again**, then:
   ```bash
   nvm install 24
   ```
3. Download the game:
   ```bash
   git clone https://github.com/joshua-fonseca/reel-guesser.git ~/reel-guesser
   cd ~/reel-guesser && npm install
   ```
4. Install Cloudflare's tunnel tool, which makes the link your friends join with (free, no account):
   ```bash
   mkdir -p ~/.local/bin && curl -fsSL -o ~/.local/bin/cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 && chmod +x ~/.local/bin/cloudflared
   ```
   This is for a regular Intel or AMD computer. On an ARM one (such as a Raspberry Pi), change `amd64` to `arm64`.
5. Recommended: let reels play by themselves on the TV.
   ```bash
   python3 -m venv ~/.venvs/yt-dlp && ~/.venvs/yt-dlp/bin/pip install -U yt-dlp
   ```
   Without this the game still works, but you click ▶ on every reel.

#### Play

1. Start the game:
   ```bash
   cd ~/reel-guesser && npm run tunnel
   ```
2. Wait for the line `friends anywhere can join at: https://…`. It can take a minute or two.
3. Open `http://localhost:3000/tv` in your web browser and click **host a game on this screen**.
4. Everyone else scans the QR code on the screen with their phone.

Leave the terminal open while you play. To stop, click on it and press **Ctrl + C**.

- It works the same whether your friends are in the same room or far away. Friends far away can't see
  your screen, so share it on a call (Discord, FaceTime…).
- The link is new every time, so send it again each game night.
- Anyone with the link can open the page, but they also need the game's 6-letter code to join.

#### If something goes wrong

- **"address already in use"**: the game is still running somewhere. Run `fuser -k 3000/tcp`, then start it again.
- **The link won't open on a phone**: wait for the `friends anywhere` line, or turn the phone's Wi-Fi off and on.
- **Reels stopped playing by themselves**: run `~/.venvs/yt-dlp/bin/pip install -U yt-dlp`.
- **Get the newest version of the game**: run `cd ~/reel-guesser && git pull && npm install`.

### What gets shared

Your export file stays on your phone. The computer running the game gets the reels you end up with
after rerolling (the reel's ID and who made it), plus the IDs of everything you liked or saved in the
export, so it can tell when a reel belongs to more than one of you. Other players never see that list,
and it's forgotten when the game is closed.

<details>
<summary><b>For technical users: playing over Wi-Fi without the tunnel</b></summary>

`npm start` alone also works when everyone's on the laptop's Wi-Fi, but only if phones can reach the laptop
directly. If they can't, just use `npm run tunnel` instead.

The game runs inside WSL, so for phones to reach the laptop directly they need its Wi-Fi address on port 3000.

- In WSL's default NAT mode the server detects (via `wslinfo`) that its address is unreachable from other devices, prints no Wi-Fi address, and the TV asks you to use `npm run tunnel`. The tunnel is the easiest option even for a same-room game.
- If the server prints a `192.168.x.x` address, WSL is in mirrored networking mode, so that part is already done.
  If phones still time out, allow the port through Windows Firewall (PowerShell as admin):
  ```powershell
  New-NetFirewallRule -DisplayName "reel guesser" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow
  ```
  With mirrored mode you may also need:
  `Set-NetFirewallHyperVVMSetting -Name '{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}' -DefaultInboundAction Allow`
- If it prints a `172.x` address, WSL is in NAT mode. Either add `networkingMode=mirrored` under `[wsl2]` in
  `%UserProfile%\.wslconfig` and run `wsl --shutdown`, or forward the port:
  `netsh interface portproxy add v4tov4 listenport=3000 connectaddress=<that 172.x ip> connectport=3000`.

Each reel's video is looked up with [yt-dlp](https://github.com/yt-dlp/yt-dlp) and passed through the laptop.
The server uses `~/.local/bin/yt-dlp`, `~/.venvs/yt-dlp/bin/yt-dlp` or the one on your PATH; set `YTDLP` to use another.

</details>

## Development

```bash
npm run dev        # server with reload + Vite on :5173 (proxies sockets to :3000)
npm test           # parser + game-logic unit tests
npm run typecheck
npm run serve      # in one terminal, then:
npm run bots -- http://localhost:3000 e2e              # 20 bots play a full game against the server
npm run bots -- http://localhost:3000 join CODE 3      # 3 bots join your lobby so you can test alone
```

- `server/lobby.ts`: the whole game as a pure state machine (phases, scoring, shared likes).
- `server/index.ts`: Express + Socket.IO. Owns the timers and sends each client its own view.
  The reel's owner is never sent before the reveal. Owners never vote, so on the "who voted" grid
  the server lights each owner up on its own at a random moment instead (never together with a
  real vote, and always before the last voter is left), and never sends the true vote count.
- `server/video.ts`: the yt-dlp lookup (cached, prefetched for the next few rounds). `/api/video/:code/stream`
  passes the video through the laptop, because Instagram's video links only work for the connection that looked them up.
- `src/lib/parseLikes.ts`: reads the new (`label_values`) and old (`likes_media_likes`)
  likes formats and saved posts (`saved_saved_media`), and fixes Instagram's garbled emoji.
- `src/tv/*`: TV screens. `src/screens/*`: phone screens.
- `test/fixtures/private/` is gitignored. Put real exports there for local testing.
