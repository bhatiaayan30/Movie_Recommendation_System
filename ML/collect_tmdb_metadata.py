"""Collect explicitly permitted TMDB movie features keyed by MovieLens ID."""

import argparse
import csv
import json
import os
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "Data" / "processed" / "tmdb_metadata.csv"
FIELDS = ["movieId", "tmdbId", "overview", "keywords", "directors"]


def fetch_movie(tmdb_id, token):
    url = f"https://api.themoviedb.org/3/movie/{tmdb_id}?append_to_response=keywords,credits"
    request = Request(url, headers={"Authorization": f"Bearer {token}", "Accept": "application/json"})
    for attempt in range(5):
        try:
            with urlopen(request, timeout=30) as response:
                return json.load(response)
        except HTTPError as exc:
            if exc.code == 404:
                return None
            if exc.code == 429 and attempt < 4:
                try:
                    delay = float(exc.headers.get("Retry-After", 2 ** (attempt + 1)))
                except (TypeError, ValueError):
                    delay = 2 ** (attempt + 1)
                time.sleep(max(delay, 1))
                continue
            raise RuntimeError(f"TMDB returned HTTP {exc.code}; collection stopped.") from None
        except URLError:
            raise RuntimeError("Could not reach TMDB; collection stopped.") from None


def make_row(movie_id, tmdb_id, data):
    keywords = (data.get("keywords") or {}).get("keywords", [])
    crew = (data.get("credits") or {}).get("crew", [])
    return {"movieId": movie_id, "tmdbId": tmdb_id,
            "overview": data.get("overview") or "",
            "keywords": "|".join(sorted({k["name"] for k in keywords if k.get("name")})),
            "directors": "|".join(sorted({p["name"] for p in crew
                                           if p.get("job") == "Director" and p.get("name")}))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--permission-confirmed", action="store_true",
                        help="Confirm written permission covers collection, storage and model training.")
    parser.add_argument("--limit", type=int, default=100, help="Maximum new requests (default 100).")
    args = parser.parse_args()
    if not args.permission_confirmed:
        parser.error("Written TMDB permission for this training use is required.")
    if args.limit < 1:
        parser.error("--limit must be positive.")
    load_dotenv(ROOT / "Backend" / ".env")
    token = os.environ.get("TMDB_ACCESS_TOKEN")
    if not token:
        parser.error("Set TMDB_ACCESS_TOKEN in Backend/.env or the environment.")
    links_path = ROOT / "Data" / "link.csv"
    with links_path.open(encoding="utf-8-sig", newline="") as source:
        links = [(row["movieId"], row["tmdbId"]) for row in csv.DictReader(source)
                 if row["movieId"].isdigit() and row["tmdbId"].isdigit()]
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    existing = set()
    if OUTPUT.exists() and OUTPUT.stat().st_size:
        with OUTPUT.open(encoding="utf-8", newline="") as source:
            existing.update(row["movieId"] for row in csv.DictReader(source))
    attempts = saved = 0
    with OUTPUT.open("a", encoding="utf-8", newline="") as destination:
        writer = csv.DictWriter(destination, fieldnames=FIELDS)
        if OUTPUT.stat().st_size == 0:
            writer.writeheader()
        for movie_id, tmdb_id in links:
            if movie_id in existing:
                continue
            if attempts >= args.limit:
                break
            attempts += 1
            data = fetch_movie(tmdb_id, token)
            if data is not None:
                writer.writerow(make_row(movie_id, tmdb_id, data))
                destination.flush()
                existing.add(movie_id)
                saved += 1
            time.sleep(0.3)
    print(f"Saved {saved} new rows from {attempts} requests to {OUTPUT}")


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as exc:
        raise SystemExit(str(exc)) from None
