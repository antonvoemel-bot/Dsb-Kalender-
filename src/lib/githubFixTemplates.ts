export const FIXED_DSB_SYNC_PY = `import datetime
import os
import re
import sys
import pytz
import requests
from bs4 import BeautifulSoup
from icalendar import Calendar, Event
import dsbapi

# Zugangsdaten bevorzugt über GitHub Secrets (Settings -> Secrets -> Actions) setzen:
# DSB_USER und DSB_PASS
DSB_USER = os.environ.get("DSB_USER", "").strip()
DSB_PASS = os.environ.get("DSB_PASS", "").strip()
MEINE_KLASSE = os.environ.get("MEINE_KLASSE", "9C").strip()

STUNDENZEITEN = {
    1: ("08:00", "08:45"),
    2: ("08:50", "09:35"),
    3: ("09:55", "10:40"),
    4: ("10:45", "11:30"),
    5: ("11:50", "12:35"),
    6: ("12:40", "13:25"),
    7: ("13:30", "14:15"),
    8: ("14:20", "15:05"),
    9: ("15:10", "15:55"),
    10: ("16:00", "16:45"),
}


def clean_uid_part(value: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9._-]+", "-", value.lower()).strip("-")
    return cleaned or "x"


def extrahiere_plan_datum(soup: BeautifulSoup):
    # WICHTIG: Nicht im gesamten Seitentext suchen (dort steht oft "gültig ab 24.08.2026"),
    # sondern gezielt in der Untis-Tagesüberschrift div.mon_title.
    title_div = soup.find("div", class_="mon_title")
    if title_div:
        match = re.search(r"(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4})", title_div.get_text(" ", strip=True))
        if match:
            tag, monat, jahr = map(int, match.groups())
            return datetime.date(jahr, monat, tag)

    # Fallback: Zeilen ohne "gültig ab" oder "Stand:"
    for line in soup.get_text("\\n", strip=True).splitlines():
        if "gültig ab" in line.lower() or "stand:" in line.lower():
            continue
        match = re.search(r"(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4})", line)
        if match:
            tag, monat, jahr = map(int, match.groups())
            return datetime.date(jahr, monat, tag)
    return None


def erstelle_kalender():
    if not DSB_USER or not DSB_PASS:
        raise RuntimeError("DSB_USER oder DSB_PASS ist nicht gesetzt.")

    html_seiten = []
    orig_get = requests.get

    def abfang_get(url, *args, **kwargs):
        resp = orig_get(url, *args, **kwargs)
        if "mon_list" in resp.text or "subst_" in url.lower():
            resp.encoding = resp.apparent_encoding or "iso-8859-1"
            html_seiten.append((url, resp.text))
        return resp

    requests.get = abfang_get
    try:
        client = dsbapi.DSBApi(DSB_USER, DSB_PASS)
        client.fetch_entries(images=False)
    finally:
        requests.get = orig_get

    if not html_seiten:
        # Schutz: Bestehende entfaelle.ics nicht mit einer leeren Datei überschreiben
        print("Warnung: Keine HTML-Pläne von DSBmobile erhalten.", file=sys.stderr)
        sys.exit(1)

    cal = Calendar()
    cal.add("prodid", "-//DSBmobile Sync//DE")
    cal.add("version", "2.0")
    cal.add("calscale", "GREGORIAN")
    cal.add("method", "PUBLISH")
    cal.add("x-wr-calname", f"DSB Plan ({MEINE_KLASSE})")
    cal.add("x-wr-timezone", "Europe/Berlin")
    cal.add("x-published-ttl", "PT1H")
    cal.add("refresh-interval;value=duration", "PT1H")

    tz = pytz.timezone("Europe/Berlin")
    jetzt_utc = datetime.datetime.now(datetime.timezone.utc)
    gesehene_urls = set()
    gesehene_uids = set()
    gefundene_eintraege = 0

    for url, html in html_seiten:
        if url in gesehene_urls:
            continue
        gesehene_urls.add(url)

        soup = BeautifulSoup(html, "html.parser")
        datum = extrahiere_plan_datum(soup)
        if not datum:
            continue

        tabelle = soup.find("table", class_="mon_list")
        if tabelle:
            aktuelle_klasse = ""
            for zeile in tabelle.find_all("tr"):
                zellen = [
                    z.get_text(" ", strip=True).replace("\\xa0", " ").strip()
                    for z in zeile.find_all(["td", "th"])
                ]
                if not zellen or all(z == "" for z in zellen):
                    continue

                if len(zellen) == 1 or (zellen[0] and all(z == "" for z in zellen[1:])):
                    aktuelle_klasse = zellen[0].strip()
                    continue

                if MEINE_KLASSE.lower() not in aktuelle_klasse.lower():
                    continue

                stunde_str = zellen[0]
                stunden = [int(s) for s in re.findall(r"\\d+", stunde_str)]
                if not stunden:
                    continue

                start_stunde = min(stunden)
                end_stunde = max(stunden)
                if start_stunde not in STUNDENZEITEN or end_stunde not in STUNDENZEITEN:
                    continue

                vertreter = zellen[1] if len(zellen) > 1 else "---"
                alt_fach = zellen[2] if len(zellen) > 2 else "Unbekannt"
                neu_fach = zellen[3] if len(zellen) > 3 else ""
                alt_raum = zellen[4] if len(zellen) > 4 else ""
                neu_raum = zellen[5] if len(zellen) > 5 else ""
                hinweis = " | ".join([z for z in zellen[6:] if z])

                alles_text = f"{neu_fach} {hinweis}".lower()
                ist_entfall = (
                    "---" in vertreter
                    or "entfall" in alles_text
                    or "entfällt" in alles_text
                    or "frei" in alles_text
                )
                fach_anzeige = alt_fach if alt_fach and alt_fach != "---" else (neu_fach or "Unterricht")
                if ist_entfall:
                    prefix = "ENTFALL"
                else:
                    fach_wechsel = f" -> {neu_fach}" if neu_fach and neu_fach not in ("---", alt_fach) else ""
                    prefix = f"VERTRETUNG ({vertreter}){fach_wechsel}"

                s_zeit = datetime.datetime.strptime(STUNDENZEITEN[start_stunde][0], "%H:%M").time()
                e_zeit = datetime.datetime.strptime(STUNDENZEITEN[end_stunde][1], "%H:%M").time()

                # Konvertierung nach UTC (Z), damit alle Kalender-Apps die Zeit ohne VTIMEZONE akzeptieren
                start_dt = tz.localize(datetime.datetime.combine(datum, s_zeit)).astimezone(pytz.UTC)
                end_dt = tz.localize(datetime.datetime.combine(datum, e_zeit)).astimezone(pytz.UTC)

                uid_basis = "-".join([
                    "dsb",
                    datum.isoformat(),
                    clean_uid_part(aktuelle_klasse),
                    clean_uid_part(stunde_str),
                    clean_uid_part(fach_anzeige),
                    clean_uid_part(vertreter),
                ])
                uid = f"{uid_basis}@dsbsync"
                nr = 2
                while uid in gesehene_uids:
                    uid = f"{uid_basis}-{nr}@dsbsync"
                    nr += 1
                gesehene_uids.add(uid)

                event = Event()
                event.add("uid", uid)
                event.add("dtstamp", jetzt_utc)
                event.add("dtstart", start_dt)
                event.add("dtend", end_dt)
                event.add("summary", f"{prefix}: {fach_anzeige} ({stunde_str}. Std)")
                info = (
                    f"Klasse: {aktuelle_klasse}\\n"
                    f"Vertreter: {vertreter}\\n"
                    f"Fach: {alt_fach} -> {neu_fach}\\n"
                    f"Raum: {alt_raum} -> {neu_raum}\\n"
                    f"Hinweis: {hinweis}"
                )
                event.add("description", info)
                if neu_raum and neu_raum != "---":
                    event.add("location", neu_raum)
                event.add("status", "CONFIRMED")
                event.add("transp", "TRANSPARENT")
                cal.add_component(event)
                gefundene_eintraege += 1

        for info_zeile in soup.find_all("tr", class_="info"):
            zellen = [
                z.get_text(" ", strip=True).replace("\\xa0", " ").strip()
                for z in info_zeile.find_all(["td", "th"])
            ]
            if len(zellen) >= 2 and "abwesende klassen" in zellen[0].lower():
                abwesend_text = zellen[1]
                muster = r"\\b" + re.escape(MEINE_KLASSE) + r"\\b(?:\\s*\\(([\\d\\s\\-–,]+)\\))?"
                treffer = re.search(muster, abwesend_text, re.IGNORECASE)
                if treffer:
                    stunden_info = treffer.group(1)
                    stunden = [int(s) for s in re.findall(r"\\d+", stunden_info)] if stunden_info else [1, 6]
                    start_stunde = max(1, min(stunden))
                    end_stunde = min(10, max(stunden))
                    s_zeit = datetime.datetime.strptime(STUNDENZEITEN[start_stunde][0], "%H:%M").time()
                    e_zeit = datetime.datetime.strptime(STUNDENZEITEN[end_stunde][1], "%H:%M").time()
                    start_dt = tz.localize(datetime.datetime.combine(datum, s_zeit)).astimezone(pytz.UTC)
                    end_dt = tz.localize(datetime.datetime.combine(datum, e_zeit)).astimezone(pytz.UTC)

                    uid = f"dsb-abwesend-{datum.isoformat()}-{clean_uid_part(stunden_info or 'all')}@dsbsync"
                    if uid in gesehene_uids:
                        continue
                    gesehene_uids.add(uid)

                    event = Event()
                    label_std = f" ({stunden_info}. Std)" if stunden_info else ""
                    event.add("uid", uid)
                    event.add("dtstamp", jetzt_utc)
                    event.add("dtstart", start_dt)
                    event.add("dtend", end_dt)
                    event.add("summary", f"KLASSE ABWESEND / ENTFALL{label_std}")
                    event.add("description", f"Abwesende Klassen: {abwesend_text}")
                    event.add("status", "CONFIRMED")
                    event.add("transp", "TRANSPARENT")
                    cal.add_component(event)
                    gefundene_eintraege += 1

    with open("entfaelle.ics", "wb") as f:
        f.write(cal.to_ical())

    print(f"Fertig! {len(gesehene_urls)} Plaene, {gefundene_eintraege} Eintraege.")


if __name__ == "__main__":
    erstelle_kalender()
`;

export const FIXED_SYNC_YML = `name: DSB Kalender Sync

on:
  schedule:
    - cron: '0 * * * *'
  workflow_dispatch:

permissions:
  contents: write

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.11'
      - run: pip install dsbapipy icalendar pytz beautifulsoup4 requests
      - name: DSB Kalender aktualisieren
        env:
          DSB_USER: \${{ secrets.DSB_USER }}
          DSB_PASS: \${{ secrets.DSB_PASS }}
          MEINE_KLASSE: "9C"
        run: python dsb_sync.py
      - run: |
          git config user.name "GitHub Action"
          git config user.email "action@github.com"
          git add entfaelle.ics
          git commit -m "Kalender aktualisiert" || exit 0
          git push
`;
