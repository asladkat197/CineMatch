
require('dotenv').config();
const mysql = require('mysql2/promise');

const TOKEN = process.env.TMDB_READ_ACCESS_TOKEN;

if (!TOKEN) {
  console.error('ERROR: TMDB_READ_ACCESS_TOKEN is missing in backend/.env');
  process.exit(1);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function fetchMovie(tmdbId) {
  const url = `https://api.themoviedb.org/3/movie/${tmdbId}?language=en-US`;

  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          accept: 'application/json'
        }
      });

      if (response.status === 404) {
        return null;
      }

      if (response.status === 429 || response.status >= 500) {
        await sleep(attempt * 2000);
        continue;
      }

      if (!response.ok) {
        const message = await response.text();
        throw new Error(`TMDB error ${response.status}: ${message}`);
      }

      return await response.json();
    } catch (error) {
      if (attempt === 4) throw error;
      await sleep(attempt * 1500);
    }
  }

  return null;
}

async function main() {
  let db;

  try {
    console.log('Connecting to CineMatch database...');

    db = await mysql.createConnection({
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT || 3306),
      user: process.env.DB_USER || 'root',
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'cinematch'
    });

    const [movies] = await db.execute(
      `SELECT movie_id, tmdb_id
       FROM movies
       WHERE tmdb_id IS NOT NULL
       ORDER BY movie_id`
    );

    console.log(`Found ${movies.length} movies with TMDB IDs.`);

    let updated = 0;
    let notFound = 0;
    let failed = 0;

    for (let i = 0; i < movies.length; i++) {
      const movie = movies[i];

      try {
        const details = await fetchMovie(movie.tmdb_id);

        if (!details) {
          notFound++;
        } else {
          await db.execute(
            `UPDATE movies
             SET poster_path = ?,
                 backdrop_path = ?,
                 runtime = ?
             WHERE movie_id = ?`,
            [
              details.poster_path || null,
              details.backdrop_path || null,
              details.runtime || null,
              movie.movie_id
            ]
          );

          updated++;
        }
      } catch (error) {
        failed++;
        console.log(
          `Could not update movie ${movie.movie_id}: ${error.message}`
        );
      }

      if ((i + 1) % 25 === 0 || i + 1 === movies.length) {
        console.log(
          `Processed ${i + 1}/${movies.length} | Updated: ${updated} | Not found: ${notFound} | Failed: ${failed}`
        );
      }

      // Keep requests at a moderate pace.
      await sleep(250);
    }

    console.log('\nTMDB enrichment completed.');
    console.log('Updated:', updated);
    console.log('Not found:', notFound);
    console.log('Failed:', failed);
  } catch (error) {
    console.error('\nTMDB enrichment failed:', error.message);
  } finally {
    if (db) await db.end();
  }
}

main();
