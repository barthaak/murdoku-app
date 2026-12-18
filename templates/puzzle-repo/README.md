# Mijn Murdoku-puzzels (privé)

Een puzzelrepo voor de app [Murdoku Scanner](https://github.com/barthaak/murdoku-app): een vaste verzameling
puzzels die de app laadt, op elke site en in elke app die vanuit deze repo gebouwd wordt.

| Wat | Waar |
|---|---|
| De lijst met puzzels, in de volgorde van de app | `puzzles/index.json` |
| De puzzels, één bestand per puzzel | `puzzles/<id>.json` |
| De website bouwen (Cloudflare Pages: build command `bash build.sh`, output `site`) | `build.sh` |
| De iOS-app bouwen, mét deze puzzels | `.github/workflows/ios-release.yml` |

Er staat één voorbeeldpuzzel in. Een eigen puzzel toevoegen: in de app **Bewerken → JSON → JSON downloaden**, het
bestand in `puzzles/` zetten, de bestandsnaam in `puzzles/index.json` zetten, en pushen.

De hele uitleg (wat dit is, online zetten, delen met anderen) staat in de code-repo:
[docs/eigen-puzzelrepo.md](https://github.com/barthaak/murdoku-app/blob/main/docs/eigen-puzzelrepo.md).

Houd deze repo **privé** als er puzzels in staan die je niet zelf gemaakt hebt, en zet een site met die puzzels
altijd achter een inlog.
