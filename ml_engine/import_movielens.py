
"""Download MovieLens ml-latest-small and import it into MySQL.
Usage: python import_movielens.py
"""

import ssl
import certifi
import io
import os
import re
import zipfile
import urllib.request

import pandas as pd

from common import conn


# --------------------------------------------------
# 1. Download and extract MovieLens dataset
# --------------------------------------------------

URL = "https://files.grouplens.org/datasets/movielens/ml-latest-small.zip"

raw = os.path.join(os.path.dirname(__file__), "data", "raw")
os.makedirs(raw, exist_ok=True)

d = os.path.join(raw, "ml-latest-small")

if not os.path.isdir(d):
    print("Downloading MovieLens dataset...")

    # Use certifi certificates for SSL verification
    context = ssl.create_default_context(cafile=certifi.where())

    data = urllib.request.urlopen(
        URL,
        context=context,
        timeout=60
    ).read()

    print("Download complete. Extracting files...")

    with zipfile.ZipFile(io.BytesIO(data)) as zip_ref:
        zip_ref.extractall(raw)

    print("Dataset extracted successfully.")
else:
    print("MovieLens dataset already exists. Skipping download.")


# --------------------------------------------------
# 2. Read CSV files
# --------------------------------------------------

print("Reading MovieLens CSV files...")

mv = pd.read_csv(f"{d}/movies.csv").drop_duplicates("movieId")

rt = pd.read_csv(f"{d}/ratings.csv").drop_duplicates(
    ["userId", "movieId"]
)

tg = pd.read_csv(f"{d}/tags.csv").dropna(subset=["tag"])

lk = pd.read_csv(f"{d}/links.csv").set_index("movieId")


# --------------------------------------------------
# 3. Process movie tags
# --------------------------------------------------

tags = (
    tg.groupby("movieId")["tag"]
    .apply(lambda s: " ".join(sorted(set(s.str.lower()))))
    .to_dict()
)


# --------------------------------------------------
# 4. Connect to MySQL
# --------------------------------------------------

print("Connecting to MySQL...")

db = conn()
c = db.cursor()


# --------------------------------------------------
# 5. Insert genres
# --------------------------------------------------

print("Importing genres...")

genres = sorted({
    g
    for s in mv.genres
    for g in s.split("|")
    if g != "(no genres listed)"
})

c.executemany(
    "INSERT IGNORE INTO genres(genre_name) VALUES(%s)",
    [(g,) for g in genres]
)

c.execute("SELECT genre_id, genre_name FROM genres")

gid = {name: genre_id for genre_id, name in c.fetchall()}


# --------------------------------------------------
# 6. Prepare movie and movie-genre records
# --------------------------------------------------

print("Preparing movie records...")

rows = []
mg = []

for r in mv.itertuples():

    # Extract release year from movie title
    m = re.search(r"\((\d{4})\)\s*$", r.title)

    # Get movie genres
    gl = [
        g
        for g in r.genres.split("|")
        if g in gid
    ]

    # Get TMDB ID
    tm = lk["tmdbId"].get(r.movieId)
    tm = int(tm) if pd.notna(tm) else None

    # Offline overview uses genres and user tags
    overview = (
        " ".join(gl).lower()
        + " "
        + tags.get(r.movieId, "")
    )

    release_date = (
        f"{m.group(1)}-01-01"
        if m
        else None
    )

    rows.append((
        int(r.movieId),
        tm,
        r.title,
        overview,
        release_date
    ))

    mg.extend([
        (int(r.movieId), gid[g])
        for g in gl
    ])


# --------------------------------------------------
# 7. Insert movies
# --------------------------------------------------

print("Importing movies...")

c.executemany(
    """
    INSERT IGNORE INTO movies
    (movie_id, tmdb_id, title, overview, release_date)
    VALUES (%s, %s, %s, %s, %s)
    """,
    rows
)


# --------------------------------------------------
# 8. Insert movie genres
# --------------------------------------------------

print("Importing movie genres...")

c.executemany(
    """
    INSERT IGNORE INTO movie_genres
    VALUES (%s, %s)
    """,
    mg
)


# --------------------------------------------------
# 9. Create placeholder MovieLens users
# --------------------------------------------------

print("Importing MovieLens users...")

users = [
    (
        int(u),
        f"ML User {u}",
        f"ml{u}@movielens.local",
        "!"
    )
    for u in rt.userId.unique()
]

c.executemany(
    """
    INSERT IGNORE INTO users
    (user_id, name, email, password_hash)
    VALUES (%s, %s, %s, %s)
    """,
    users
)


# --------------------------------------------------
# 10. Import movie ratings
# --------------------------------------------------

print("Importing movie ratings...")

ratings = [
    (
        int(r.userId),
        int(r.movieId),
        float(r.rating),
        int(r.timestamp)
    )
    for r in rt.itertuples()
]

c.executemany(
    """
    INSERT IGNORE INTO ratings
    (user_id, movie_id, rating, created_at)
    VALUES (%s, %s, %s, FROM_UNIXTIME(%s))
    """,
    ratings
)


# --------------------------------------------------
# 11. Update average movie ratings
# --------------------------------------------------

print("Calculating average movie ratings...")

c.execute(
    """
    UPDATE movies m
    JOIN (
        SELECT movie_id, AVG(rating) AS a
        FROM ratings
        GROUP BY movie_id
    ) r USING(movie_id)
    SET m.average_rating = r.a
    """
)


# --------------------------------------------------
# 12. Commit and close database
# --------------------------------------------------

db.commit()

print("\n-----------------------------------")
print("MovieLens import completed!")
print("-----------------------------------")
print("Movies:", len(rows))
print("Ratings:", len(rt))
print("Users:", len(users))
print("Genres:", len(genres))
print("Movie-genre mappings:", len(mg))

c.close()
db.close()

print("\nDatabase connection closed.")
